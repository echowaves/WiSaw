/* eslint-env jest */

// resetSecret's attestation-record cleanup (device-attestation plan, patch pass 1a):
// the record is bound to the old uuid, so the reset must delete it — otherwise the
// fresh identity is skipped forever by attestOnce's skip check. The App Attest key
// id deliberately survives: the enclave key outlives the identity.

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
jest.mock('../../../consts', () => ({
  UUID_KEY: 'uuid',
  NICK_NAME_KEY: 'nick',
  ATTESTATION_RECORD_KEY: 'attestation-record',
  ATTESTATION_KEY_ID_KEY: 'attestation-key-id'
}))

const SecureStore = require('expo-secure-store')
const CONST = require('../../../consts')
const { resetSecret } = require('../reducer')

describe('resetSecret — attestation cleanup', () => {
  beforeEach(() => {
    deleted.length = 0
    jest.clearAllMocks()
    SecureStore.deleteItemAsync.mockImplementation(async (key) => { deleted.push(key) })
    SecureStore.getItemAsync.mockResolvedValue(null)
  })

  it('deletes the uuid-bound attestation record but keeps the enclave key id', async () => {
    await resetSecret({ topOffset: 0 })

    expect(deleted).toContain(CONST.UUID_KEY)
    expect(deleted).toContain(CONST.NICK_NAME_KEY)
    expect(deleted).toContain(CONST.ATTESTATION_RECORD_KEY)
    // The Secure Enclave key outlives the identity and is reused by re-attestation.
    expect(deleted).not.toContain(CONST.ATTESTATION_KEY_ID_KEY)
  })

  it('mints a fresh uuid after the reset', async () => {
    await resetSecret({ topOffset: 0 })

    const uuidWrite = SecureStore.setItemAsync.mock.calls.find(([key]) => key === CONST.UUID_KEY)
    expect(uuidWrite).toBeDefined()
    expect(uuidWrite[1]).toMatch(/^[0-9a-f-]{36}$/)
  })
})