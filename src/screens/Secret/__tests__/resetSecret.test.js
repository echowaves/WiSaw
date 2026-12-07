/* eslint-env jest */

// resetSecret's attestation handling (attestation-reset-on-secret-change plan):
// the abandoned identity's attestation is revoked on the backend with the OLD
// uuid before the local keys go, and the local record is deleted. Correctness
// of re-attestation comes from attestOnce's uuid-bound skip check (a fresh uuid
// never matches the stored record); the local delete keeps SecureStore clean.
// The App Attest key id deliberately survives: the enclave key outlives the
// identity.

global.__DEV__ = false

const deleted = []
jest.mock('expo-secure-store', () => ({
  deleteItemAsync: jest.fn(async (key) => { deleted.push(key) }),
  getItemAsync: jest.fn(async () => null),
  setItemAsync: jest.fn(async () => {})
}))
jest.mock('../../../utils/showToast', () => ({
  showSuccessToast: jest.fn(),
  showErrorToast: jest.fn(),
  showInfoToast: jest.fn()
}))
jest.mock('@apollo/client', () => ({ gql: (strings) => strings }))
// The uuid package is ESM; jest here loads CommonJS. getUUID only needs a fresh id.
jest.mock('uuid', () => ({ v4: jest.fn(() => '9a8b7c6d-5e4f-4a3b-8c7d-6e5f4a3b2c1d') }))
// One shared, ordered log: revoke vs local-delete precedence is asserted from it.
const events = []
jest.mock('../../../consts', () => ({
  UUID_KEY: 'uuid',
  NICK_NAME_KEY: 'nick',
  ATTESTATION_RECORD_KEY: 'attestation-record',
  ATTESTATION_KEY_ID_KEY: 'attestation-key-id',
  gqlClient: {
    mutate: jest.fn(async () => {
      events.push('revoke')
      return { data: { revokeDeviceAttestation: true } }
    })
  }
}))

const SecureStore = require('expo-secure-store')
const CONST = require('../../../consts')
const { resetSecret } = require('../reducer')

const OLD_UUID = '8f2a1111-2222-4333-8444-555566667777'

// The uuid read returns OLD_UUID once (for the revocation) and null afterwards,
// so resetSecret's own getUUID() afterwards mints a fresh identity — mirroring
// a real store where the delete removed the old uuid.
let uuidReads = 0
const uuidStoreMock = async (key) => {
  if (key !== CONST.UUID_KEY) return null
  uuidReads += 1
  return uuidReads === 1 ? OLD_UUID : null
}

describe('resetSecret — attestation handling', () => {
  beforeEach(() => {
    deleted.length = 0
    events.length = 0
    uuidReads = 0
    jest.clearAllMocks()
    SecureStore.deleteItemAsync.mockImplementation(async (key) => { deleted.push(key); events.push(`delete:${key}`) })
    SecureStore.getItemAsync.mockImplementation(uuidStoreMock)
  })

  it('revokes the old identity on the backend, then deletes the uuid-bound record but keeps the enclave key id', async () => {
    await resetSecret({ topOffset: 0 })

    // The backend revoke happened, with the old uuid, BEFORE the local deletes —
    // asserted from the shared ordered log, not just co-presence.
    const revokeCall = CONST.gqlClient.mutate.mock.calls[0]
    expect(revokeCall[0].variables).toEqual({ uuid: OLD_UUID })
    expect(events[0]).toBe('revoke')
    expect(events.indexOf('revoke'))
      .toBeLessThan(events.indexOf(`delete:${CONST.UUID_KEY}`))
    expect(events.indexOf('revoke'))
      .toBeLessThan(events.indexOf(`delete:${CONST.ATTESTATION_RECORD_KEY}`))

    expect(deleted).toContain(CONST.UUID_KEY)
    expect(deleted).toContain(CONST.NICK_NAME_KEY)
    expect(deleted).toContain(CONST.ATTESTATION_RECORD_KEY)
    // The Secure Enclave key outlives the identity and is reused by re-attestation.
    expect(deleted).not.toContain(CONST.ATTESTATION_KEY_ID_KEY)
  })

  it('completes the local reset even when the backend revoke fails', async () => {
    CONST.gqlClient.mutate.mockRejectedValueOnce(new Error('network down'))

    await resetSecret({ topOffset: 0 })

    expect(deleted).toContain(CONST.UUID_KEY)
    expect(deleted).toContain(CONST.ATTESTATION_RECORD_KEY)
    const uuidWrite = SecureStore.setItemAsync.mock.calls.find(([key]) => key === CONST.UUID_KEY)
    expect(uuidWrite).toBeDefined()
  })

  it('skips the revocation call when no old uuid is stored', async () => {
    SecureStore.getItemAsync.mockResolvedValue(null)

    await resetSecret({ topOffset: 0 })

    expect(CONST.gqlClient.mutate).not.toHaveBeenCalled()
    expect(deleted).toContain(CONST.ATTESTATION_RECORD_KEY)
  })

  it('mints a fresh uuid after the reset', async () => {
    await resetSecret({ topOffset: 0 })

    const uuidWrite = SecureStore.setItemAsync.mock.calls.find(([key]) => key === CONST.UUID_KEY)
    expect(uuidWrite).toBeDefined()
    expect(uuidWrite[1]).toMatch(/^[0-9a-f-]{36}$/)
  })
})
