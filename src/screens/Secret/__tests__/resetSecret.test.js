/* eslint-env jest */

// Forgotten-secret reset (plan-reset-secret-with-secret-param, renegotiated by
// plan-immediate-reattestation-after-secret-ops): the server authorizes by the
// device's LIVE attestation — no old secret is required or accepted. On success the
// device KEEPS its identity (uuid + nick), the stored ATTESTATION_RECORD_KEY is
// cleared UNCONDITIONALLY, and the silent attestation flow re-runs immediately
// (IMM-2) with no revoke — the server row is kept by design. The detach path
// (local abandon + best-effort per-device revoke + immediate re-attestation, IMM-3)
// lives in detachIdentity below — its own describe block.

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
const { resetSecret, detachIdentity } = require('../reducer')

const UUID = '8f2a1111-2222-4333-8444-555566667777'
const NICK = 'hopper'
const NEW_SECRET = 'brand-new-forgotten-reset-secret'

// The setItem spy's recorded call for a given key, or undefined when the key
// was never written — the shape the "wrote" assertions read through.
const writeOf = (key) => SecureStore.setItemAsync.mock.calls.find(([written]) => written === key)

// The recorded variables of a resetSecret mutation call (the mock gql is
// (strings) => strings, so the doc's runtime form is checkable too).
const resetCallsOf = () =>
  CONST.gqlClient.mutate.mock.calls
    .map(([opts]) => opts)
    .filter((opts) => String(opts.mutation).includes('resetSecret'))

const defaultGetItem = async (key) => {
  if (key === CONST.UUID_KEY) return UUID
  if (key === CONST.NICK_NAME_KEY) return NICK
  return null
}

describe('resetSecret — forgotten-secret reset keeps the identity (RST-D)', () => {
  beforeEach(() => {
    deleted.length = 0
    jest.clearAllMocks()
    SecureStore.deleteItemAsync.mockImplementation(async (key) => { deleted.push(key) })
    SecureStore.getItemAsync.mockImplementation(defaultGetItem)
    deviceAttestation.getStoredDeviceUUID.mockImplementation(async () => 'device-uuid')
    deviceAttestation.getAttestationContext.mockResolvedValue({ platform: 'ios', deviceUUID: 'device-uuid' })
    // Boolean! contract (renegotiated 2026-12-10): the mutation's whole response.
    CONST.gqlClient.mutate.mockResolvedValue({ data: { resetSecret: true } })
  })

  const run = () =>
    resetSecret({ uuid: UUID, nickName: NICK, secret: NEW_SECRET, topOffset: 0 })

  it('mutates with the server-authorized args and keeps uuid + nick, persisting no secret', async () => {
    const result = await run()

    const [opts] = resetCallsOf()
    expect(opts.variables).toEqual({
      uuid: UUID,
      nickName: NICK,
      deviceUUID: 'device-uuid',
      platform: 'ios',
      newSecret: NEW_SECRET
    })
    // No old secret anywhere in the flow — the attestation IS the gate.
    expect(opts.variables.secret).toBeUndefined()
    expect(result).toEqual({ uuid: UUID, nickName: NICK })

    // Identity persists: uuid + nick are re-pinned; the new secret is NOT
    // persisted (decision 2026-12-10): nick+secret stay human-held.
    expect(SecureStore.setItemAsync.mock.calls).toContainEqual([CONST.UUID_KEY, UUID])
    expect(SecureStore.setItemAsync.mock.calls).toContainEqual([CONST.NICK_NAME_KEY, NICK])
    expect(SecureStore.setItemAsync).not.toHaveBeenCalledWith(CONST.SECRET_KEY, expect.anything())
    // The ONLY deletion is the unconditional record clear (IMM-2) — no revoke,
    // no identity keys touched.
    expect(deleted).toEqual([CONST.ATTESTATION_RECORD_KEY])
  })

  it('clears the record unconditionally and re-attests with the kept uuid, without revoking (IMM-2)', async () => {
    // The old decision-4 posture (keep the record when it matches the kept uuid)
    // is superseded: the surviving record pins the old proof, and the uuid-bound
    // skip check would suppress the fresh issuance — so the clear is unconditional.
    SecureStore.getItemAsync.mockImplementation(async (key) => {
      if (key === CONST.ATTESTATION_RECORD_KEY) {
        return JSON.stringify({ uuid: UUID, platform: 'ios', attestedAt: 'now' })
      }
      return defaultGetItem(key)
    })

    await run()

    expect(deleted).toContain(CONST.ATTESTATION_RECORD_KEY)
    // The plain 2-arg contract: no presented credentials (the reset's re-attestation
    // carries the stored nick automatically; the record's uuid already has a row).
    expect(deviceAttestation.attestAtLaunch).toHaveBeenCalledWith(UUID, null)
    // No revoke — the authorization row is kept by design (already spent).
    const calls = CONST.gqlClient.mutate.mock.calls.map(([opts]) => opts)
    expect(calls.some((opts) => String(opts.mutation).includes('revokeDeviceAttestation'))).toBe(false)
  })

  it('aborts with no local mutation when the server rejects the reset', async () => {
    const { showErrorToast } = require('../../../utils/showToast')
    CONST.gqlClient.mutate.mockRejectedValue(new Error('Secret reset requires an attested device'))

    let thrown
    try {
      await run()
    } catch (error) { thrown = error }

    expect(thrown).toBeDefined()
    expect(showErrorToast).toHaveBeenCalled()
    // No identity write, no delete: the device is untouched.
    expect(SecureStore.setItemAsync).not.toHaveBeenCalled()
    expect(deleted).toHaveLength(0)
    // IMM-4: a gate/server rejection triggers no attestation.
    expect(deviceAttestation.attestAtLaunch).not.toHaveBeenCalled()
  })

  it('throws without local mutation unless the payload is exactly true', async () => {
    // Boolean! contract: anything but literal true — null, false, or a row object
    // (an older/incorrect response shape) — is a reject, never a success.
    for (const payload of [null, false, { uuid: UUID, nickName: NICK }]) {
      jest.clearAllMocks()
      CONST.gqlClient.mutate.mockResolvedValue({ data: { resetSecret: payload } })

      await expect(run()).rejects.toThrow('Server did not authorize')
    }
    expect(SecureStore.setItemAsync).not.toHaveBeenCalled()
    expect(deleted).toHaveLength(0)
  })

  it('fails without contacting the server when the device cannot attest', async () => {
    deviceAttestation.getAttestationContext.mockResolvedValue(null)

    let thrown
    try {
      await run()
    } catch (error) { thrown = error }

    // The mutation requires deviceUUID + platform — the server gate would reject
    // anyway, so the flow aborts before any call.
    expect(thrown).toBeDefined()
    expect(CONST.gqlClient.mutate).not.toHaveBeenCalled()
    expect(SecureStore.setItemAsync).not.toHaveBeenCalled()
    expect(deleted).toHaveLength(0)
  })
})

describe('detachIdentity — local abandon unchanged (RST-E)', () => {
  beforeEach(() => {
    deleted.length = 0
    jest.clearAllMocks()
    SecureStore.deleteItemAsync.mockImplementation(async (key) => { deleted.push(key) })
    SecureStore.getItemAsync.mockResolvedValue(UUID)
    SecureStore.setItemAsync.mockResolvedValue(undefined)
    deviceAttestation.getStoredDeviceUUID.mockImplementation(async () => 'device-uuid')
    deviceAttestation.getAttestationContext.mockResolvedValue({ platform: 'ios', deviceUUID: 'device-uuid' })
    CONST.gqlClient.mutate.mockResolvedValue({ data: { revokeDeviceAttestation: true } })
  })

  it('revokes best-effort, deletes the identity keys, keeps the device-bound keys, and mints a fresh uuid', async () => {
    await detachIdentity({ topOffset: 0 })

    // The only server contact is the per-device revoke — no reset gate.
    const calls = CONST.gqlClient.mutate.mock.calls
    expect(calls).toHaveLength(1)
    expect(String(calls[0][0].mutation)).toContain('revokeDeviceAttestation')
    expect(calls[0][0].variables).toEqual({ uuid: UUID, platform: 'ios', deviceUUID: 'device-uuid' })

    expect(deleted).toContain(CONST.UUID_KEY)
    expect(deleted).toContain(CONST.NICK_NAME_KEY)
    expect(deleted).toContain(CONST.SECRET_KEY)
    expect(deleted).toContain(CONST.ATTESTATION_RECORD_KEY)
    expect(deleted).not.toContain(CONST.DEVICE_UUID_KEY)
    expect(deleted).not.toContain(CONST.ATTESTATION_KEY_ID_KEY)

    // A fresh uuid is stored for the new identity.
    const uuidWrite = writeOf(CONST.UUID_KEY)
    expect(uuidWrite).toBeDefined()
    expect(uuidWrite[1]).toMatch(/^[0-9a-f-]{36}$/)
  })

  it('re-attests immediately under the freshly minted uuid after the local deletes (IMM-3)', async () => {
    // Model the delete: once UUID_KEY is gone, getUUID mints a fresh one.
    SecureStore.getItemAsync.mockImplementation(async (key) => {
      if (key === CONST.UUID_KEY && deleted.includes(CONST.UUID_KEY)) return null
      return UUID
    })

    await detachIdentity({ topOffset: 0 })

    // The record was deleted above, so attestAtLaunch (whose skip guards live in
    // the real attestOnce) issues a fresh proof under the new identity now — the
    // detach path presents nothing: the fresh identity is anonymous (no stored nick).
    expect(deviceAttestation.attestAtLaunch).toHaveBeenCalledWith('9a8b7c6d-5e4f-4a3b-8c7d-6e5f4a3b2c1d', null)
    // Triggered after the deletes: the old record is already gone.
    expect(deleted).toContain(CONST.ATTESTATION_RECORD_KEY)
  })

  it('completes the local detach even when the backend revoke fails', async () => {
    CONST.gqlClient.mutate.mockRejectedValue(new Error('network down'))

    await detachIdentity({ topOffset: 0 })

    expect(deleted).toContain(CONST.UUID_KEY)
    expect(deleted).toContain(CONST.ATTESTATION_RECORD_KEY)
    expect(writeOf(CONST.UUID_KEY)).toBeDefined()
  })

  it('skips the revoke and detaches locally when no uuid is stored', async () => {
    SecureStore.getItemAsync.mockResolvedValue(null)

    await detachIdentity({ topOffset: 0 })

    expect(CONST.gqlClient.mutate).not.toHaveBeenCalled()
    expect(deleted).toContain(CONST.UUID_KEY)
  })

  it('skips the revoke when the device cannot attest', async () => {
    deviceAttestation.getStoredDeviceUUID.mockResolvedValue(null)
    deviceAttestation.getAttestationContext.mockResolvedValue(null)

    await detachIdentity({ topOffset: 0 })

    expect(CONST.gqlClient.mutate).not.toHaveBeenCalled()
    expect(deleted).toContain(CONST.UUID_KEY)
    expect(deleted).toContain(CONST.ATTESTATION_RECORD_KEY)
  })
})
