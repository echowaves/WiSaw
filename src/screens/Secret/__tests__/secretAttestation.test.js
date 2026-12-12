/* eslint-env jest */

// The secret set paths and device attestation (attestation-reset-on-secret-change plan,
// revised by the deviceUUID model and by decision 2026-12-10 — nick+secret are
// human-held and never persisted): registerSecret persists the identity only, clears the
// local record so the next launch re-attests under the new uuid, and per-device-revokes
// the abandoned old uuid. updateSecret persists the rotated identity but does NOT touch
// the attestation — it is keyed on the per-device deviceUUID, not on nick+secret.

global.__DEV__ = false

// The shared mock header (react-native, expo-secure-store, showToast, @apollo/client,
// uuid, utils/deviceAttestation) lives here; requiring it registers those mocks.
const { deleted } = require('../testUtils/secretMocks')
const { resetIdentityStoreMocks, expectPersistedIdentity } = require('../testUtils/secretAssertions')

jest.mock('../../../consts', () => ({
  UUID_KEY: 'uuid',
  NICK_NAME_KEY: 'nick',
  SECRET_KEY: 'secret',
  ATTESTATION_RECORD_KEY: 'attestation-record',
  ATTESTATION_KEY_ID_KEY: 'attestation-key-id',
  gqlClient: { mutate: jest.fn() }
}))

const SecureStore = require('expo-secure-store')
const CONST = require('../../../consts')
const deviceAttestation = require('../../../utils/deviceAttestation')
const { registerSecret, updateSecret } = require('../reducer')

const UUID = '8f2a1111-2222-4333-8444-555566667777'

// The shared register fixture: one successful attach of nick 'ada' to UUID.
const runRegister = () =>
  registerSecret({ secret: 's3cret', topOffset: 0, nickName: 'ada', uuid: UUID })

describe('secret set paths — attestation reset', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    // The shared reset re-arms the deleted log (the mock store pushes into it)
    // and the passive spies the individual tests below override.
    resetIdentityStoreMocks(deleted)
    SecureStore.deleteItemAsync.mockImplementation(async (key) => { deleted.push(key) })
  })

  // Detect the revoke mutation by its variables shape, not the tag's runtime
  // form (the real Apollo gql may return a DocumentNode, not a template array).
  const isRevoke = (vars) => vars && 'uuid' in vars && !('nickName' in vars)
  const revokeVariables = () =>
    CONST.gqlClient.mutate.mock.calls.map(([opts]) => opts.variables).filter(isRevoke)

  it('registerSecret clears the attestation record after storing the identity', async () => {
    CONST.gqlClient.mutate.mockResolvedValueOnce({
      data: { registerSecret: { uuid: UUID, nickName: 'ada' } }
    })

    await runRegister()

    // The clear must not have displaced the identity persistence itself, and the
    // record is cleared on register (an attach is an identity change).
    expectPersistedIdentity(deleted, { uuid: UUID, nickName: 'ada', clearsRecord: true })
    // The enclave key id is not identity-bound and must survive.
    expect(deleted).not.toContain(CONST.ATTESTATION_KEY_ID_KEY)
  })

  it('registerSecret re-attests immediately with the returned uuid AND the typed credentials (IMM-1)', async () => {
    CONST.gqlClient.mutate.mockResolvedValueOnce({
      data: { registerSecret: { uuid: UUID, nickName: 'ada' } }
    })

    await runRegister()

    // The silent flow re-runs in the same session — a joining device must not sit
    // on the 24h grant (or no row at all) until the next launch. The attach flow
    // presents the typed nick+secret (plan-attestation-nick-carrying: uuid +
    // nickName + secret + deviceUUID during attach) — in memory for this call only.
    expect(deviceAttestation.attestAtLaunch).toHaveBeenCalledWith(UUID, { nickName: 'ada', secret: 's3cret' })
  })

  it('updateSecret persists the rotated identity but does NOT persist the secret nor touch the attestation record', async () => {
    // Under the deviceUUID model a rotation is not an identity change: the
    // attestation row is keyed on the per-device deviceUUID, and the same-uuid
    // skip check stays valid — clearing here would force needless re-attestation.
    CONST.gqlClient.mutate.mockResolvedValueOnce({
      data: { updateSecret: { uuid: UUID, nickName: 'ada' } }
    })

    await updateSecret({ nickName: 'ada', oldSecret: 'old', secret: 'new', uuid: UUID, topOffset: 0 })

    // A rotation persists the identity but does NOT touch the attestation record.
    expectPersistedIdentity(deleted, { uuid: UUID, nickName: 'ada', clearsRecord: false })
    expect(deleted).not.toContain(CONST.ATTESTATION_KEY_ID_KEY)
    // Rotation intentionally keeps the attestation (frozen decision) — no
    // immediate re-attestation trigger either.
    expect(deviceAttestation.attestAtLaunch).not.toHaveBeenCalled()
  })

  const OLD_UUID = '11111111-2222-4333-8444-555566667777'

  it('registerSecret carries the device\'s deviceUUID so the server can write a join grant', async () => {
    // Join grant (plan-attestation-join-and-gated-reset): when this attach joins an
    // identity another device registered, the server binds this deviceUUID to the
    // returned uuid via a short-lived grant — the next silent launch attestation
    // (null credentials) then passes the joining gate. Optional server-side arg.
    CONST.gqlClient.mutate.mockResolvedValue({
      data: { registerSecret: { uuid: UUID, nickName: 'ada' } }
    })

    await runRegister()

    const registerCall = CONST.gqlClient.mutate.mock.calls
      .map(([opts]) => opts.variables)
      .find((vars) => vars && 'nickName' in vars)
    expect(registerCall.deviceUUID).toBe('device-uuid')
  })

  it('registerSecret revokes the abandoned old uuid on the backend when the identity changes', async () => {
    SecureStore.getItemAsync.mockResolvedValue(OLD_UUID)
    CONST.gqlClient.mutate.mockImplementation(async ({ variables }) => {
      if (isRevoke(variables)) return { data: { revokeDeviceAttestation: true } }
      return { data: { registerSecret: { uuid: UUID, nickName: 'ada' } } }
    })

    await runRegister()

    // Per-device: the abandoned old uuid plus this device's platform and deviceUUID —
    // the backend deletes only THIS device's row under that identity.
    expect(revokeVariables()).toEqual([{ uuid: OLD_UUID, platform: 'ios', deviceUUID: 'device-uuid' }])
  })

  it('registerSecret skips the revoke for a same-uuid echo', async () => {
    SecureStore.getItemAsync.mockResolvedValue(UUID)
    CONST.gqlClient.mutate.mockResolvedValue({
      data: { registerSecret: { uuid: UUID, nickName: 'ada' } }
    })

    await runRegister()

    expect(revokeVariables()).toHaveLength(0)
  })

  it('registerSecret still surfaces the failure and stores nothing when the mutation rejects', async () => {
    CONST.gqlClient.mutate.mockRejectedValueOnce(new Error('network down'))

    let thrown
    try {
      await runRegister()
    } catch (error) { thrown = error }

    expect(thrown).toBeDefined()
    // A failed attach must not touch the attestation record.
    expect(deleted).not.toContain(CONST.ATTESTATION_RECORD_KEY)
    // IMM-4: a failed secret op changes nothing — no attestation trigger.
    expect(deviceAttestation.attestAtLaunch).not.toHaveBeenCalled()
  })
})
