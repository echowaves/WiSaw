/* eslint-env jest */

// Pre-attestation identity re-verification (plan-verify-identity-migration,
// WiSaw.cdk incident 2026-12-11): the device proves it carries the identity with
// the registered nick+secret; the server vouches it with a short-lived join
// grant. On success the identity is unchanged locally, the stored
// ATTESTATION_RECORD_KEY is cleared, and the silent attestation flow re-runs
// immediately so the fresh grant is consumed in-session.

global.__DEV__ = false

// The shared mock header (react-native, expo-secure-store, showToast, @apollo/client,
// uuid, utils/deviceAttestation) lives here; requiring it registers those mocks.
const { deleted } = require('../testUtils/secretMocks')

// consts.js imports native ESM deps (expo-file-system) jest cannot load — the
// factory below replaces it wholesale, so it must never be required for real.
jest.mock('../../../consts', () => ({
  UUID_KEY: 'uuid',
  NICK_NAME_KEY: 'nick',
  SECRET_KEY: 'secret',
  DEVICE_UUID_KEY: 'device-uuid-key',
  ATTESTATION_RECORD_KEY: 'attestation-record',
  ATTESTATION_KEY_ID_KEY: 'attestation-key-id',
  gqlClient: { mutate: jest.fn() }
}))

const SecureStore = require('expo-secure-store')
const CONST = require('../../../consts')
const deviceAttestation = require('../../../utils/deviceAttestation')
const { verifyIdentity } = require('../reducer')

const UUID = '8f2a1111-2222-4333-8444-555566667777'
const NICK = 'hopper'
const SECRET = 'the-original-secret'

// The recorded variables of a verifyIdentity mutation call (the mock gql is
// (strings) => strings, so the doc's runtime form is checkable too).
const verifyCallsOf = () =>
  CONST.gqlClient.mutate.mock.calls
    .map(([opts]) => opts)
    .filter((opts) => String(opts.mutation).includes('verifyIdentity'))

const recordDeleted = () => deleted.includes(CONST.ATTESTATION_RECORD_KEY)

describe('verifyIdentity — pre-attestation identity migration (VID-C)', () => {
  beforeEach(() => {
    deleted.length = 0
    jest.clearAllMocks()
    SecureStore.deleteItemAsync.mockImplementation(async (key) => { deleted.push(key) })
    deviceAttestation.getAttestationContext.mockResolvedValue({ platform: 'ios', deviceUUID: 'device-uuid' })
    // Boolean! contract: the mutation's whole response.
    CONST.gqlClient.mutate.mockResolvedValue({ data: { verifyIdentity: true } })
  })

  const run = () =>
    verifyIdentity({ uuid: UUID, nickName: NICK, secret: SECRET, topOffset: 0 })

  it('mutates with the vouch args (no platform), clears the record, and re-attests now', async () => {
    const result = await run()

    const [opts] = verifyCallsOf()
    // The grant binds through the deviceUUID hash only — the mutation takes no
    // platform arg (server schema: uuid, nickName, secret, deviceUUID).
    expect(opts.variables).toEqual({
      uuid: UUID,
      nickName: NICK,
      secret: SECRET,
      deviceUUID: 'device-uuid'
    })
    expect(opts.variables).not.toHaveProperty('platform')

    // Deterministic re-attestation: the stale record is cleared and the silent
    // flow re-runs in-session (the fresh grant carries it through gate case 2).
    expect(recordDeleted()).toBe(true)
    // Plain 2-arg contract: the stored nick rides along automatically inside
    // attestOnce; verifyIdentity itself presents no credentials to the re-attestation.
    expect(deviceAttestation.attestAtLaunch).toHaveBeenCalledWith(UUID, null)

    // The identity is unchanged; nothing secret is persisted locally.
    expect(result).toEqual({ uuid: UUID, nickName: NICK })
    const secretWritten = SecureStore.setItemAsync.mock.calls.some(([key]) => key === CONST.SECRET_KEY)
    expect(secretWritten).toBe(false)
  })

  it('aborts before any local effect when the payload is not true (Boolean! contract)', async () => {
    CONST.gqlClient.mutate.mockResolvedValue({ data: { verifyIdentity: false } })

    await expect(run()).rejects.toThrow(/did not verify/)
    expect(recordDeleted()).toBe(false)
    expect(deviceAttestation.attestAtLaunch).not.toHaveBeenCalled()
    // No identity keys touched either.
    expect(SecureStore.deleteItemAsync.mock.calls.map(([key]) => key)).not.toContain(CONST.UUID_KEY)
    expect(SecureStore.deleteItemAsync.mock.calls.map(([key]) => key)).not.toContain(CONST.NICK_NAME_KEY)
  })

  it('throws before the mutation when this device cannot attest (no context)', async () => {
    deviceAttestation.getAttestationContext.mockResolvedValue(null)

    await expect(run()).rejects.toThrow(/cannot attest/)
    expect(verifyCallsOf()).toHaveLength(0)
    expect(recordDeleted()).toBe(false)
    expect(deviceAttestation.attestAtLaunch).not.toHaveBeenCalled()
  })

  it('propagates a mutation failure with no local mutation', async () => {
    CONST.gqlClient.mutate.mockRejectedValue(new Error('Network error'))

    await expect(run()).rejects.toThrow(/Network error/)
    expect(recordDeleted()).toBe(false)
    expect(deviceAttestation.attestAtLaunch).not.toHaveBeenCalled()
    expect(SecureStore.deleteItemAsync.mock.calls).toHaveLength(0)
  })
})
