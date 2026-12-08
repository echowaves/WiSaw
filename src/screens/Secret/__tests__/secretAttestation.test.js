/* eslint-env jest */

// The other half of the "attestation resets on every secret set/reset" directive
// (attestation-reset-on-secret-change plan): registerSecret and updateSecret —
// the SET paths — must clear the local attestation record after persisting the
// identity, so a same-uuid secret rotation (or a same-uuid register echo) cannot
// keep an attestation minted under the previous secret. The skip check in
// attestOnce is uuid-bound, so without this clear a rotated secret under the
// same uuid would silently skip re-attestation forever.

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
jest.mock('uuid', () => ({ v4: jest.fn(() => '9a8b7c6d-5e4f-4a3b-8c7d-6e5f4a3b2c1d') }))
jest.mock('../../../consts', () => ({
  UUID_KEY: 'uuid',
  NICK_NAME_KEY: 'nick',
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
  })

  it('updateSecret clears the attestation record after storing the identity', async () => {
    CONST.gqlClient.mutate.mockResolvedValueOnce({
      data: { updateSecret: { uuid: UUID, nickName: 'ada' } }
    })

    await updateSecret({ nickName: 'ada', oldSecret: 'old', secret: 'new', uuid: UUID, topOffset: 0 })

    expect(deleted).toContain(CONST.ATTESTATION_RECORD_KEY)
    expect(deleted).not.toContain(CONST.ATTESTATION_KEY_ID_KEY)
    expect(SecureStore.setItemAsync).toHaveBeenCalledWith(CONST.UUID_KEY, UUID)
    expect(SecureStore.setItemAsync).toHaveBeenCalledWith(CONST.NICK_NAME_KEY, 'ada')
  })

  // Detect the revoke mutation by its variables shape, not the tag's runtime
  // form (the real Apollo gql may return a DocumentNode, not a template array).
  const isRevoke = (vars) => vars && 'uuid' in vars && !('nickName' in vars)
  const OLD_UUID = '11111111-2222-4333-8444-555566667777'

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
    expect(revoked).toEqual([{ uuid: OLD_UUID }])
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
