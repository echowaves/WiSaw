/* eslint-env jest */

// resetSecret's attestation handling (attestation-reset-on-secret-change plan, revised by
// the deviceUUID model): the abandoned identity's attestation is per-device-revoked on
// the backend (old uuid + platform + this device's deviceUUID) before the local keys
// go, and the local record plus any leftover stored credentials are deleted. Correctness of
// re-attestation comes from attestOnce's uuid-bound skip check (a fresh uuid never matches
// the stored record); the local delete keeps SecureStore clean. The deviceUUID and the
// App Attest key id deliberately survive: both identify the DEVICE, not the identity.

global.__DEV__ = false

// The shared mock header (react-native, expo-secure-store, showToast, @apollo/client,
// uuid, utils/deviceAttestation) lives here; requiring it registers those mocks.
const { deleted } = require('../testUtils/secretMocks')

// One shared, ordered log: gate vs revoke vs local-delete precedence is asserted from it.
const events = []
jest.mock('../../../consts', () => ({
  UUID_KEY: 'uuid',
  NICK_NAME_KEY: 'nick',
  SECRET_KEY: 'secret',
  DEVICE_UUID_KEY: 'device-uuid-key',
  ATTESTATION_RECORD_KEY: 'attestation-record',
  ATTESTATION_KEY_ID_KEY: 'attestation-key-id',
  gqlClient: {
    // Dispatch on the mutation document (the test gql is (strings) => strings): the
    // gated resetSecret and revokeDeviceAttestation carry the same variable shape.
    mutate: jest.fn(async (opts) => {
      const doc = String(opts.mutation)
      if (doc.includes('revokeDeviceAttestation')) {
        events.push('revoke')
        return { data: { revokeDeviceAttestation: true } }
      }
      events.push('gate')
      return { data: { resetSecret: true } }
    })
  }
}))

const SecureStore = require('expo-secure-store')
const CONST = require('../../../consts')
const deviceAttestation = require('../../../utils/deviceAttestation')
const { resetSecret } = require('../reducer')

// Pin the can-attest precondition the way a real device would: the reducer asks
// getAttestationContext, whose default mirrors the pinned deviceUUID above. A test
// that nulls getStoredDeviceUUID must null this too.
const contextFromDeviceUUID = () =>
  deviceAttestation.getStoredDeviceUUID().then((deviceUUID) =>
    deviceUUID ? { platform: 'ios', deviceUUID } : null
  )

// The default dispatch installed by the jest.mock factory above; re-applied in
// beforeEach so a test that overrides it cannot leak into the next one.
const defaultMutate = CONST.gqlClient.mutate.getMockImplementation()

const OLD_UUID = '8f2a1111-2222-4333-8444-555566667777'

// The setItem spy's recorded call for a given key, or undefined when the key
// was never written — the shape both the "wrote" and "did not write" assertions
// below read through.
const writeOf = (key) => SecureStore.setItemAsync.mock.calls.find(([written]) => written === key)

// The "no server contact, local reset ran" pair: several tests reach the local
// reset without a server round-trip (no stored uuid, or an unattestable device),
// and each asserts the same two outcomes.
const expectLocalResetWithoutServer = () => {
  expect(CONST.gqlClient.mutate).not.toHaveBeenCalled()
  expect(deleted).toContain(CONST.UUID_KEY)
  expect(deleted).toContain(CONST.ATTESTATION_RECORD_KEY)
}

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
    deviceAttestation.getStoredDeviceUUID.mockImplementation(async () => 'device-uuid')
    deviceAttestation.getAttestationContext.mockImplementation(contextFromDeviceUUID)
    CONST.gqlClient.mutate.mockImplementation(defaultMutate)
  })

  it('gates on the server, per-device-revokes the old identity, deletes the record and stored credentials, but keeps the device-bound keys', async () => {
    await resetSecret({ topOffset: 0 })

    // Server attestation gate FIRST (old uuid + platform + this device's deviceUUID),
    // then the per-device revoke, then the local deletes — asserted from the ordered log.
    const gateCall = CONST.gqlClient.mutate.mock.calls[0]
    expect(String(gateCall[0].mutation)).toContain('resetSecret')
    expect(gateCall[0].variables).toEqual({
      uuid: OLD_UUID, platform: 'ios', deviceUUID: 'device-uuid'
    })
    const revokeCall = CONST.gqlClient.mutate.mock.calls[1]
    expect(revokeCall[0].variables).toEqual({
      uuid: OLD_UUID, platform: 'ios', deviceUUID: 'device-uuid'
    })
    expect(events.indexOf('gate'))
      .toBeLessThan(events.indexOf('revoke'))
    expect(events.indexOf('revoke'))
      .toBeLessThan(events.indexOf(`delete:${CONST.UUID_KEY}`))
    expect(events.indexOf('revoke'))
      .toBeLessThan(events.indexOf(`delete:${CONST.ATTESTATION_RECORD_KEY}`))

    expect(deleted).toContain(CONST.UUID_KEY)
    expect(deleted).toContain(CONST.NICK_NAME_KEY)
    // The stored-credential cleanup stays: a pre-2026-12-10 device may still hold a
    // secret beside the abandoned identity, and the reset must erase it with it.
    expect(deleted).toContain(CONST.SECRET_KEY)
    expect(deleted).toContain(CONST.ATTESTATION_RECORD_KEY)
    // The device-bound keys outlive the identity and are reused by re-attestation:
    // the deviceUUID is the server row's unique key, the enclave key its anchor.
    expect(deleted).not.toContain(CONST.DEVICE_UUID_KEY)
    expect(deleted).not.toContain(CONST.ATTESTATION_KEY_ID_KEY)
  })

  it('completes the local reset even when the backend revoke fails', async () => {
    // The gate succeeds; only the (best-effort) revoke rejects — the local reset proceeds.
    CONST.gqlClient.mutate.mockImplementation(async (opts) => {
      if (String(opts.mutation).includes('revokeDeviceAttestation')) throw new Error('network down')
      return { data: { resetSecret: true } }
    })

    await resetSecret({ topOffset: 0 })

    expect(deleted).toContain(CONST.UUID_KEY)
    expect(deleted).toContain(CONST.ATTESTATION_RECORD_KEY)
    expect(writeOf(CONST.UUID_KEY)).toBeDefined()
  })

  it('skips the revocation call when no old uuid is stored', async () => {
    SecureStore.getItemAsync.mockResolvedValue(null)

    await resetSecret({ topOffset: 0 })

    expectLocalResetWithoutServer()
  })

  it('aborts with no local mutation when the server rejects the gated reset', async () => {
    const { showErrorToast } = require('../../../utils/showToast')
    CONST.gqlClient.mutate.mockImplementation(async (opts) => {
      if (String(opts.mutation).includes('resetSecret')) throw new Error('requires an attested device')
      return { data: { revokeDeviceAttestation: true } }
    })

    let thrown
    try {
      await resetSecret({ topOffset: 0 })
    } catch (error) { thrown = error }

    expect(thrown).toBeDefined()
    expect(showErrorToast).toHaveBeenCalled()
    // The gate aborted BEFORE the revoke and every local delete: identity intact.
    expect(events).not.toContain('revoke')
    expect(deleted).toHaveLength(0)
    expect(writeOf(CONST.UUID_KEY)).toBeUndefined()
  })

  it('skips the gate and resets locally when the device cannot attest (no stored deviceUUID)', async () => {
    deviceAttestation.getStoredDeviceUUID.mockImplementation(async () => null)

    await resetSecret({ topOffset: 0 })

    // No gate, no revoke (the revoke has the same prerequisite) — but the local reset ran.
    expectLocalResetWithoutServer()
  })

  it('mints a fresh uuid after the reset', async () => {
    await resetSecret({ topOffset: 0 })

    const uuidWrite = writeOf(CONST.UUID_KEY)
    expect(uuidWrite).toBeDefined()
    expect(uuidWrite[1]).toMatch(/^[0-9a-f-]{36}$/)
  })
})
