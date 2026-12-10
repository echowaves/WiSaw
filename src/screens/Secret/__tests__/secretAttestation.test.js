/* eslint-env jest */

// The secret set paths and device attestation (attestation-reset-on-secret-change plan,
// revised by the deviceUUID model and by decision 2026-12-10 — nick+secret are
// human-held and never persisted): registerSecret persists the identity only, clears the
// local record so the next launch re-attests under the new uuid, and per-device-revokes
// the abandoned old uuid. updateSecret persists the rotated identity but does NOT touch
// the attestation — it is keyed on the per-device deviceUUID, not on nick+secret.

global.__DEV__ = false

const deleted = []
jest.mock('react-native', () => ({ Platform: { OS: 'ios' } }))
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
jest.mock('uuid', () => ({ v4: jest.fn(() => '9a8b7c6d-5e4f-4a3b-8c7d-6e5f4a3b2c1d') }))
// The reducer reads the device's own deviceUUID for the per-device revoke; pin it.
jest.mock('../../../utils/deviceAttestation', () => ({
  getStoredDeviceUUID: jest.fn(async () => 'device-uuid')
}))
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
const { registerSecret, updateSecret } = require('../reducer')

const UUID = '8f2a1111-2222-4333-8444-555566667777'

describe('secret set paths — attestation reset', () => {
  beforeEach(() => {
    deleted.length = 0
    jest.clearAllMocks()
    SecureStore.deleteItemAsync.mockImplementation(async (key) => { deleted.push(key) })
    SecureStore.getItemAsync.mockResolvedValue(null)
    SecureStore.setItemAsync.mockResolvedValue(undefined)
  })

  it('registerSecret clears the attestation record after storing the identity', async () => {
    CONST.gqlClient.mutate.mockResolvedValueOnce({
      data: { registerSecret: { uuid: UUID, nickName: 'ada' } }
    })

    await registerSecret({ secret: 's3cret', topOffset: 0, nickName: 'ada', uuid: UUID })

    expect(deleted).toContain(CONST.ATTESTATION_RECORD_KEY)
    // The enclave key id is not identity-bound and must survive.
    expect(deleted).not.toContain(CONST.ATTESTATION_KEY_ID_KEY)
    // The clear must not have displaced the identity persistence itself.
    expect(SecureStore.setItemAsync).toHaveBeenCalledWith(CONST.UUID_KEY, UUID)
    expect(SecureStore.setItemAsync).toHaveBeenCalledWith(CONST.NICK_NAME_KEY, 'ada')
    // The secret is NOT persisted (decision 2026-12-10): it remains human-held and
    // user-typed when the identity moves to a new device.
    expect(SecureStore.setItemAsync).not.toHaveBeenCalledWith(CONST.SECRET_KEY, expect.anything())
  })

  it('updateSecret persists the rotated identity but does NOT persist the secret nor touch the attestation record', async () => {
    // Under the deviceUUID model a rotation is not an identity change: the
    // attestation row is keyed on the per-device deviceUUID, and the same-uuid
    // skip check stays valid — clearing here would force needless re-attestation.
    CONST.gqlClient.mutate.mockResolvedValueOnce({
      data: { updateSecret: { uuid: UUID, nickName: 'ada' } }
    })

    await updateSecret({ nickName: 'ada', oldSecret: 'old', secret: 'new', uuid: UUID, topOffset: 0 })

    expect(deleted).not.toContain(CONST.ATTESTATION_RECORD_KEY)
    expect(deleted).not.toContain(CONST.ATTESTATION_KEY_ID_KEY)
    expect(SecureStore.setItemAsync).toHaveBeenCalledWith(CONST.UUID_KEY, UUID)
    expect(SecureStore.setItemAsync).toHaveBeenCalledWith(CONST.NICK_NAME_KEY, 'ada')
    // The rotated secret is NOT persisted (decision 2026-12-10): nick+secret remain
    // human-held and user-typed when moving the identity to a new device.
    expect(SecureStore.setItemAsync).not.toHaveBeenCalledWith(CONST.SECRET_KEY, expect.anything())
  })

  // Detect the revoke mutation by its variables shape, not the tag's runtime
  // form (the real Apollo gql may return a DocumentNode, not a template array).
  const isRevoke = (vars) => vars && 'uuid' in vars && !('nickName' in vars)
  const OLD_UUID = '11111111-2222-4333-8444-555566667777'

  it('registerSecret carries the device\'s deviceUUID so the server can write a join grant', async () => {
    // Join grant (plan-attestation-join-and-gated-reset): when this attach joins an
    // identity another device registered, the server binds this deviceUUID to the
    // returned uuid via a short-lived grant — the next silent launch attestation
    // (null credentials) then passes the joining gate. Optional server-side arg.
    CONST.gqlClient.mutate.mockResolvedValue({
      data: { registerSecret: { uuid: UUID, nickName: 'ada' } }
    })

    await registerSecret({ secret: 's3cret', topOffset: 0, nickName: 'ada', uuid: UUID })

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

    await registerSecret({ secret: 's3cret', topOffset: 0, nickName: 'ada', uuid: UUID })

    const revoked = CONST.gqlClient.mutate.mock.calls
      .map(([opts]) => opts.variables)
      .filter(isRevoke)
    // Per-device: the abandoned old uuid plus this device's platform and deviceUUID —
    // the backend deletes only THIS device's row under that identity.
    expect(revoked).toEqual([{ uuid: OLD_UUID, platform: 'ios', deviceUUID: 'device-uuid' }])
  })

  it('registerSecret skips the revoke for a same-uuid echo', async () => {
    SecureStore.getItemAsync.mockResolvedValue(UUID)
    CONST.gqlClient.mutate.mockResolvedValue({
      data: { registerSecret: { uuid: UUID, nickName: 'ada' } }
    })

    await registerSecret({ secret: 's3cret', topOffset: 0, nickName: 'ada', uuid: UUID })

    const revokes = CONST.gqlClient.mutate.mock.calls
      .map(([opts]) => opts.variables)
      .filter(isRevoke)
    expect(revokes).toHaveLength(0)
  })

  it('registerSecret still surfaces the failure and stores nothing when the mutation rejects', async () => {
    CONST.gqlClient.mutate.mockRejectedValueOnce(new Error('network down'))

    let thrown
    try {
      await registerSecret({ secret: 's3cret', topOffset: 0, nickName: 'ada', uuid: UUID })
    } catch (error) { thrown = error }

    expect(thrown).toBeDefined()
    // A failed attach must not touch the attestation record.
    expect(deleted).not.toContain(CONST.ATTESTATION_RECORD_KEY)
  })
})
