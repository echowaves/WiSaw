/* eslint-env jest */

// Launch device attestation (B-1…B-5 of the device-attestation plan). The behaviour
// pinned here: skip when a record already exists (B-2), bypass silently on unsupported
// devices/platforms (B-3), the iOS challenge-attest-record flow with a persisted
// record (B-1), and key-loss/verification-failure recovery (B-5 + silent retry).
// The native failure rule follows Expo's attestKeyAsync contract: only
// serverUnavailable keeps the key; every other native code (invalidInput included —
// 2026-12-14 prod diagnosis) discards it and re-mints once, and the deferred log
// line carries the code for prod diagnostics.

global.__DEV__ = false

jest.mock('react-native', () => ({ Platform: { OS: 'ios' } }))
jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(),
  setItemAsync: jest.fn(),
  deleteItemAsync: jest.fn()
}))
// The digest mock is REAL, not a constant: the Android tests below assert the exact
// value handed to requestIntegrityCheckAsync, so a wrong algorithm, encoding, or
// input fails the suite instead of dying invisibly in prod.
jest.mock('expo-crypto', () => {
  const nodeCrypto = require('crypto')
  return {
    CryptoDigestAlgorithm: { SHA256: 'SHA256' },
    CryptoEncoding: { BASE64: 'BASE64' },
    digestStringAsync: jest.fn(async (algorithm, data, options) => {
      if (algorithm !== 'SHA256') throw new Error(`unexpected algorithm: ${algorithm}`)
      const digest = nodeCrypto.createHash('sha256').update(String(data), 'utf8')
      return options?.encoding === 'BASE64' ? digest.digest('base64') : digest.digest('hex')
    }),
    getRandomBytesAsync: jest.fn(async (n) => nodeCrypto.randomBytes(n))
  }
})
// Getters backed by globals: babel's namespace interop copies plain properties, so
// tests flip support/configuration through the global holder instead of assignment.
jest.mock('@expo/app-integrity', () => ({
  get isSupported () {
    return global.__ATTEST_SUPPORT !== false
  },
  generateKeyAsync: jest.fn(),
  attestKeyAsync: jest.fn(),
  prepareIntegrityTokenProviderAsync: jest.fn(),
  requestIntegrityCheckAsync: jest.fn()
}))
jest.mock('@apollo/client', () => ({ gql: (strings) => strings }))
jest.mock('uuid', () => {
  const nodeCrypto = require('crypto')
  // uuidv4 shape (version 4, RFC-4122 variant); the sequence is deterministic so
  // tests can pin "the second mint is a different value" without guessing bytes.
  let calls = 0
  return {
    v4: jest.fn(() => {
      calls += 1
      const h = nodeCrypto.createHash('sha256').update(`device-uuid-v4-${calls}`).digest('hex')
      return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-${(8 + (parseInt(h[16], 16) % 4)).toString(16)}${h.slice(17, 20)}-${h.slice(20, 32)}`
    })
  }
})
jest.mock('../../consts', () => ({
  ATTESTATION_RECORD_KEY: 'ATTESTATION_RECORD',
  ATTESTATION_KEY_ID_KEY: 'ATTESTATION_KEY_ID',
  DEVICE_UUID_KEY: 'DEVICE_UUID',
  LEGACY_DEVICE_ID_STRING_KEY: 'LEGACY_DEVICE_ID_STRING',
  NICK_NAME_KEY: 'NICK_NAME',
  SECRET_KEY: 'SECRET',
  get PLAY_CLOUD_PROJECT_NUMBER () {
    return global.__ATTEST_CPNO
  },
  gqlClient: { mutate: jest.fn() }
}))

const { Platform } = require('react-native')
const SecureStore = require('expo-secure-store')
const AppIntegrity = require('@expo/app-integrity')

const CONST = require('../../consts')
const { attestAtLaunch, triggerLaunchAttestation } = require('../deviceAttestation')

const UUID = '8f2a1111-2222-4333-8444-555566667777'
const NONCE = 'b1e0c9d4a5f64b7c8d9e0f1a2b3c4d5e6f7a8b9c0d'
// The server validates deviceUUID as a real UUID (assertValidUuid) — the client
// mints it with uuidv4. Fixtures below match that shape.
const UUID_V4_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const LEGACY_64_HEX = 'ab'.repeat(32)

let challengeCalls = []

// A SecureStore read fixture: the given key map answers those keys, everything
// else reads null. The launch flow keys its skip/migrate/mint decisions on these
// reads, so most tests only vary one or two entries.
const storeReads = (entries) => async (key) => {
  if (key in entries) return entries[key]
  return null
}

// The keys read from SecureStore during the run — the "never reads X" pins use it.
const readKeysOf = () => SecureStore.getItemAsync.mock.calls.map(([key]) => key)

// The RN-1 legacy-carry-over fixture: the pre-rename key holds a valid
// UUID-format value and the enclave key is present. Both RN-1 tests vary only
// the write behaviour, so the read fixture is shared verbatim.
const CARRIED_LEGACY_UUID = '1f2e3d4c-5b6a-4978-8a91-2b3c4d5e6f70'
const carryOverReads = () => storeReads({
  [CONST.LEGACY_DEVICE_ID_STRING_KEY]: CARRIED_LEGACY_UUID,
  [CONST.ATTESTATION_KEY_ID_KEY]: 'stored-key-id'
})

beforeEach(() => {
  global.__ATTEST_SUPPORT = true
  global.__ATTEST_CPNO = '123456789'
  jest.clearAllMocks()
  challengeCalls = []
  SecureStore.getItemAsync.mockImplementation(storeReads({
    [CONST.ATTESTATION_RECORD_KEY]: null,
    [CONST.ATTESTATION_KEY_ID_KEY]: 'stored-key-id'
  }))
  AppIntegrity.attestKeyAsync.mockResolvedValue('fake-attestation')
  AppIntegrity.requestIntegrityCheckAsync.mockResolvedValue('fake-jwt')
  CONST.gqlClient.mutate.mockImplementation(async ({ variables }) => {
    challengeCalls.push(variables)
    if ('attestation' in variables) {
      return { data: { recordDeviceAttestation: true } }
    }
    return { data: { getAttestationChallenge: NONCE } }
  })
})

describe('attestAtLaunch — iOS', () => {
  it('fetches a challenge, attests with the stored key, records, and stores the record (B-1)', async () => {
    await attestAtLaunch(UUID)

    const [challengeVars, recordVars] = challengeCalls
    expect(challengeVars).toMatchObject({ uuid: UUID, platform: 'ios' })
    // deviceUUID is sent on BOTH mutations — it is the only identifier bound
    // to the native proof (the server keys its rows on the hash of this value).
    expect(challengeVars.deviceUUID).toMatch(UUID_V4_RE)
    expect(recordVars.deviceUUID).toBe(challengeVars.deviceUUID)
    expect(recordVars).toMatchObject({
      uuid: UUID,
      platform: 'ios',
      nonce: NONCE,
      attestation: 'fake-attestation',
      keyId: 'stored-key-id'
    })
    expect(AppIntegrity.attestKeyAsync).toHaveBeenCalledWith('stored-key-id', NONCE)
    expect(SecureStore.setItemAsync).toHaveBeenCalledWith(
      CONST.ATTESTATION_RECORD_KEY,
      expect.stringContaining('"platform":"ios"')
    )
  })

  it('mints the deviceUUID once on first launch and reuses it forever (CLIENT-1)', async () => {
    // First launch: nothing stored — a fresh uuidv4 is minted and persisted.
    await attestAtLaunch(UUID)
    const [firstChallenge] = challengeCalls
    expect(firstChallenge.deviceUUID).toMatch(UUID_V4_RE)
    expect(SecureStore.setItemAsync).toHaveBeenCalledWith(
      CONST.DEVICE_UUID_KEY, firstChallenge.deviceUUID
    )

    // Second "launch" (record cleared): the stored value is reused verbatim —
    // never re-minted, so the server row stays stable across relaunches.
    jest.clearAllMocks()
    challengeCalls = []
    SecureStore.getItemAsync.mockImplementation(storeReads({
      [CONST.DEVICE_UUID_KEY]: firstChallenge.deviceUUID,
      [CONST.ATTESTATION_KEY_ID_KEY]: 'stored-key-id'
    }))
    await attestAtLaunch(UUID)
    expect(challengeCalls[0].deviceUUID).toBe(firstChallenge.deviceUUID)
  })

  it('carries a UUID-format value over from the legacy key and deletes the old key (RN-1)', async () => {
    // A device upgraded from the pre-rename build: the old key holds a valid
    // UUID-format value. Mint-once must carry it over untouched, write it under
    // the new key, and delete the old key.
    SecureStore.getItemAsync.mockImplementation(carryOverReads())

    await attestAtLaunch(UUID)

    const [firstChallenge] = challengeCalls
    expect(firstChallenge.deviceUUID).toBe(CARRIED_LEGACY_UUID)
    expect(SecureStore.setItemAsync).toHaveBeenCalledWith(CONST.DEVICE_UUID_KEY, CARRIED_LEGACY_UUID)
    expect(SecureStore.deleteItemAsync).toHaveBeenCalledWith(CONST.LEGACY_DEVICE_ID_STRING_KEY)
    // What this pins: the carried value is written under the new key, the old
    // key is deleted, migrate-once reads the legacy key exactly once, and the
    // wire carries the carried value.
    const legacyReads = SecureStore.getItemAsync.mock.calls.filter(([key]) => key === CONST.LEGACY_DEVICE_ID_STRING_KEY)
    expect(legacyReads).toHaveLength(1)
    expect(challengeCalls.every((vars) => vars.deviceUUID === CARRIED_LEGACY_UUID)).toBe(true)
  })

  it('attests with the carried legacy value when the new-key write fails and completes the migration next launch (RN-1 write-failure ordering)', async () => {
    // The legacy key holds a valid UUID-format value, but the carry-over write
    // under the new key rejects once. The launch must still attest with the
    // CARRIED value — a failed write must not destroy it with a fresh mint —
    // leave the legacy key in place, and the next launch (writes succeeding)
    // completes the migration.
    SecureStore.getItemAsync.mockImplementation(carryOverReads())
    let failCarryOverWrite = true
    const originalSetItem = SecureStore.setItemAsync.getMockImplementation()
    SecureStore.setItemAsync.mockImplementation(async (key, value) => {
      if (key === CONST.DEVICE_UUID_KEY && value === CARRIED_LEGACY_UUID && failCarryOverWrite) {
        failCarryOverWrite = false
        throw new Error('write failed once')
      }
      if (originalSetItem) return originalSetItem(key, value)
    })

    await attestAtLaunch(UUID)

    // The key assertion: a failed write did not destroy the carry-over.
    const [firstChallenge] = challengeCalls
    expect(firstChallenge.deviceUUID).toBe(CARRIED_LEGACY_UUID)
    // The failed write must not delete the legacy key — the next launch needs
    // it to complete the migration (the delete is only reached after a
    // successful write).
    const legacyDeletes = SecureStore.deleteItemAsync.mock.calls.filter(([key]) => key === CONST.LEGACY_DEVICE_ID_STRING_KEY)
    expect(legacyDeletes).toHaveLength(0)

    // Subsequent launch with the one-shot rejection spent: the carry-over
    // completes under the new key and the stale legacy key is finally deleted.
    challengeCalls = []
    await attestAtLaunch(UUID)
    expect(challengeCalls[0].deviceUUID).toBe(CARRIED_LEGACY_UUID)
    expect(SecureStore.setItemAsync).toHaveBeenCalledWith(CONST.DEVICE_UUID_KEY, CARRIED_LEGACY_UUID)
    expect(SecureStore.deleteItemAsync).toHaveBeenCalledWith(CONST.LEGACY_DEVICE_ID_STRING_KEY)
  })

  it('discards a pre-rename 64-hex legacy value and mints a fresh uuidv4 (RN-2)', async () => {
    // The pre-rename deviceIdString (64 hex chars) fails the client-side
    // UUID-format check: it is discarded and a fresh uuidv4 is minted under
    // the new key; the old key is deleted so the migration cannot repeat.
    SecureStore.getItemAsync.mockImplementation(storeReads({
      [CONST.LEGACY_DEVICE_ID_STRING_KEY]: LEGACY_64_HEX,
      [CONST.ATTESTATION_KEY_ID_KEY]: 'stored-key-id'
    }))

    await attestAtLaunch(UUID)

    // Assert against the mint the flow actually performed (calling uuidv4 again
    // would advance the deterministic mock sequence, not repeat it).
    const uuidv4 = require('uuid').v4
    const fresh = uuidv4.mock.results[uuidv4.mock.results.length - 1].value
    const [firstChallenge] = challengeCalls
    expect(firstChallenge.deviceUUID).toBe(fresh)
    expect(firstChallenge.deviceUUID).toMatch(UUID_V4_RE)
    expect(firstChallenge.deviceUUID).not.toBe(LEGACY_64_HEX)
    expect(SecureStore.setItemAsync).toHaveBeenCalledWith(CONST.DEVICE_UUID_KEY, fresh)
    expect(SecureStore.deleteItemAsync).toHaveBeenCalledWith(CONST.LEGACY_DEVICE_ID_STRING_KEY)
  })

  it('launch attestation carries the STORED nick on both calls, never a secret (CLIENT-3 revised 2026-12-11)', async () => {
    // Credential contract (plan-attestation-nick-carrying): the device holds its nick
    // but NEVER its secret. Launch attestation presents uuid + deviceUUID + the stored
    // nick; SECRET_KEY is never read from storage — the only secret this flow ever
    // sends is one handed to it in memory by the attach flow (pinned below).
    SecureStore.getItemAsync.mockImplementation(storeReads({
      [CONST.NICK_NAME_KEY]: 'ada',
      [CONST.SECRET_KEY]: 's3cret',
      [CONST.ATTESTATION_KEY_ID_KEY]: 'stored-key-id'
    }))
    await attestAtLaunch(UUID)
    // Both server calls see the same single presentation (the gate runs at both).
    expect(challengeCalls[0].nickName).toBe('ada')
    expect(challengeCalls[0].secret).toBeNull()
    expect(challengeCalls[1].nickName).toBe('ada')
    expect(challengeCalls[1].secret).toBeNull()
    // The nick is read (it rides along); the stored secret key NEVER is.
    const readKeys = SecureStore.getItemAsync.mock.calls.map(([key]) => key)
    expect(readKeys).toContain(CONST.NICK_NAME_KEY)
    expect(readKeys).not.toContain(CONST.SECRET_KEY)
  })

  it('an anonymous device (no stored nick) presents null nickName on both calls', async () => {
    // The default fixture has no NICK_NAME_KEY — a fresh identity attests with
    // uuid + deviceUUID only.
    await attestAtLaunch(UUID)
    expect(challengeCalls[0].nickName).toBeNull()
    expect(challengeCalls[0].secret).toBeNull()
    expect(challengeCalls[1].nickName).toBeNull()
    expect(challengeCalls[1].secret).toBeNull()
  })

  it('the attach flow presents the typed nick+secret on both calls (in memory only)', async () => {
    // attestAtLaunch(uuid, presented) — the attach flow's immediate re-attestation.
    // The presentation overrides the stored nick and carries the secret for this
    // call only; nothing about it is persisted.
    SecureStore.getItemAsync.mockImplementation(storeReads({
      [CONST.NICK_NAME_KEY]: 'stored-nick',
      [CONST.ATTESTATION_KEY_ID_KEY]: 'stored-key-id'
    }))
    await attestAtLaunch(UUID, { nickName: 'typed-nick', secret: 'typed-secret' })
    expect(challengeCalls[0].nickName).toBe('typed-nick')
    expect(challengeCalls[0].secret).toBe('typed-secret')
    expect(challengeCalls[1].nickName).toBe('typed-nick')
    expect(challengeCalls[1].secret).toBe('typed-secret')
    // No secret is ever written to storage by the attestation flow.
    const writtenKeys = SecureStore.setItemAsync.mock.calls.map(([key]) => key)
    expect(writtenKeys).not.toContain(CONST.SECRET_KEY)
    expect(readKeysOf()).not.toContain(CONST.SECRET_KEY)
  })

  it('sends the real-shape App Attest keyId verbatim — padded base64, never re-encoded', async () => {
    // DCAppAttestService hands back base64 of the SHA-256 digest of the public
    // key: standard alphabet with '=' padding. The backend gate must see the
    // exact string the enclave produced — any client-side re-encoding or
    // trimming breaks verification server-side.
    const nodeCrypto = require('crypto')
    const realKeyId = nodeCrypto.createHash('sha256').update('golden-attestation-key-fixture').digest('base64')
    expect(realKeyId.length).toBe(44)
    SecureStore.getItemAsync.mockImplementation(storeReads({
      [CONST.ATTESTATION_RECORD_KEY]: null,
      [CONST.ATTESTATION_KEY_ID_KEY]: realKeyId
    }))

    await attestAtLaunch(UUID)

    const [, recordVars] = challengeCalls
    expect(recordVars.keyId).toBe(realKeyId)
    expect(AppIntegrity.attestKeyAsync).toHaveBeenCalledWith(realKeyId, NONCE)
  })

  it('mints and persists a key when none is stored', async () => {
    SecureStore.getItemAsync.mockResolvedValue(null)
    AppIntegrity.generateKeyAsync.mockResolvedValue('fresh-key-id')

    await attestAtLaunch(UUID)

    expect(AppIntegrity.generateKeyAsync).toHaveBeenCalled()
    expect(SecureStore.setItemAsync).toHaveBeenCalledWith(
      CONST.ATTESTATION_KEY_ID_KEY,
      'fresh-key-id'
    )
  })

  it('skips silently when a record for this platform already exists (B-2)', async () => {
    SecureStore.getItemAsync.mockImplementation(async (key) =>
      key === CONST.ATTESTATION_RECORD_KEY
        ? JSON.stringify({ uuid: UUID, platform: 'ios', attestedAt: new Date().toISOString() })
        : 'stored-key-id'
    )

    await attestAtLaunch(UUID)

    expect(CONST.gqlClient.mutate).not.toHaveBeenCalled()
    expect(AppIntegrity.attestKeyAsync).not.toHaveBeenCalled()
  })

  it('re-attests when the stored record belongs to a different uuid', async () => {
    SecureStore.getItemAsync.mockImplementation(async (key) =>
      key === CONST.ATTESTATION_RECORD_KEY
        ? JSON.stringify({ uuid: 'other-uuid', platform: 'ios', attestedAt: new Date().toISOString() })
        : 'stored-key-id'
    )

    await attestAtLaunch(UUID)

    // The record is uuid-bound: a stale identity's record never suppresses this one.
    const platformCalls = challengeCalls.filter(({ attestation }) => attestation !== undefined)
    expect(platformCalls).toHaveLength(1)
    expect(platformCalls[0].uuid).toBe(UUID)
  })

  it('bypasses silently when App Attest is unsupported (B-3)', async () => {
    global.__ATTEST_SUPPORT = false

    await expect(attestAtLaunch(UUID)).resolves.toBeUndefined()

    expect(CONST.gqlClient.mutate).not.toHaveBeenCalled()
  })

  it('regenerates the key once when the stored key is no longer valid (B-5)', async () => {
    AppIntegrity.attestKeyAsync
      .mockRejectedValueOnce(Object.assign(new Error('invalid key'), { code: 'ERR_APP_INTEGRITY_INVALID_KEY' }))
      .mockResolvedValue('fresh-attestation')
    AppIntegrity.generateKeyAsync.mockResolvedValue('fresh-key-id')

    await attestAtLaunch(UUID)

    expect(AppIntegrity.generateKeyAsync).toHaveBeenCalled()
    const recordVars = challengeCalls[1]
    expect(recordVars).toMatchObject({ attestation: 'fresh-attestation', keyId: 'fresh-key-id' })
  })

  // Expo's attestKeyAsync contract (2026-12-14 prod diagnosis widened the rule):
  // serverUnavailable keeps the key; every other native failure discards it.
  it('regenerates the key once when Apple rejects the proof with invalidInput', async () => {
    AppIntegrity.attestKeyAsync
      .mockRejectedValueOnce(Object.assign(new Error('Invalid input provided'), { code: 'ERR_APP_INTEGRITY_INVALID_INPUT' }))
      .mockResolvedValue('fresh-attestation')
    AppIntegrity.generateKeyAsync.mockResolvedValue('fresh-key-id')

    await attestAtLaunch(UUID)

    expect(AppIntegrity.generateKeyAsync).toHaveBeenCalled()
    expect(AppIntegrity.attestKeyAsync).toHaveBeenCalledTimes(2)
    expect(AppIntegrity.attestKeyAsync).toHaveBeenLastCalledWith('fresh-key-id', NONCE)
    const recordVars = challengeCalls[1]
    expect(recordVars).toMatchObject({ attestation: 'fresh-attestation', keyId: 'fresh-key-id' })
  })

  it('keeps the same key and defers when the native failure is serverUnavailable', async () => {
    AppIntegrity.attestKeyAsync.mockRejectedValue(
      Object.assign(new Error('Server unavailable'), { code: 'ERR_APP_INTEGRITY_SERVER_UNAVAILABLE' })
    )

    await expect(attestAtLaunch(UUID)).resolves.toBeUndefined()

    // A network blip must not burn the key: next launch retries with the SAME key.
    expect(AppIntegrity.generateKeyAsync).not.toHaveBeenCalled()
    expect(AppIntegrity.attestKeyAsync).toHaveBeenCalledTimes(1)
    expect(AppIntegrity.attestKeyAsync).toHaveBeenCalledWith('stored-key-id', NONCE)
    // Silent by design: no record written, the (absent) record cleared for next launch.
    expect(SecureStore.setItemAsync).not.toHaveBeenCalledWith(
      CONST.ATTESTATION_RECORD_KEY,
      expect.anything()
    )
    expect(SecureStore.deleteItemAsync).toHaveBeenCalledWith(CONST.ATTESTATION_RECORD_KEY)
  })

  it('the deferred log line carries the native code when one is present', async () => {
    const logSpy = jest.spyOn(console, 'log').mockImplementation(() => {})
    AppIntegrity.attestKeyAsync.mockRejectedValue(
      Object.assign(new Error('Invalid input provided'), { code: 'ERR_APP_INTEGRITY_INVALID_INPUT' })
    )
    AppIntegrity.generateKeyAsync.mockResolvedValue('fresh-key-id')

    try {
      await expect(attestAtLaunch(UUID)).resolves.toBeUndefined()

      const deferredLine = logSpy.mock.calls
        .map((args) => args.join(' '))
        .find((line) => line.startsWith('Device attestation deferred to next launch:'))
      expect(deferredLine).toContain('ERR_APP_INTEGRITY_INVALID_INPUT')
    } finally {
      logSpy.mockRestore()
    }
  })
})

describe('attestAtLaunch — silent failure handling (B-3/B-4)', () => {
  // Both cases fail at the record step; only the server's rejection shape
  // differs (a thrown error vs a Boolean! false payload).
  const recordOutcome = (recordResult) => async ({ variables }) => {
    if ('attestation' in variables) {
      if (recordResult instanceof Error) throw recordResult
      return { data: { recordDeviceAttestation: recordResult } }
    }
    return { data: { getAttestationChallenge: NONCE } }
  }

  it('never throws and clears the record when the server rejects the proof', async () => {
    SecureStore.getItemAsync.mockImplementation(storeReads({ [CONST.ATTESTATION_KEY_ID_KEY]: 'stored-key-id' }))
    CONST.gqlClient.mutate.mockImplementation(recordOutcome(new Error('server rejected the attestation')))

    await expect(attestAtLaunch(UUID)).resolves.toBeUndefined()

    expect(SecureStore.deleteItemAsync).toHaveBeenCalledWith(CONST.ATTESTATION_RECORD_KEY)
  })

  it('does not save the local record when the server soft-rejects with false', async () => {
    SecureStore.getItemAsync.mockImplementation(storeReads({ [CONST.ATTESTATION_KEY_ID_KEY]: 'stored-key-id' }))
    CONST.gqlClient.mutate.mockImplementation(recordOutcome(false))

    await expect(attestAtLaunch(UUID)).resolves.toBeUndefined()

    // A Boolean! false is a server-side reject, not a success: writing the record
    // would skip attestation forever while the backend holds nothing.
    expect(SecureStore.setItemAsync).not.toHaveBeenCalledWith(
      CONST.ATTESTATION_RECORD_KEY,
      expect.anything()
    )
  })

  it('is a no-op without a uuid', async () => {
    await expect(attestAtLaunch('')).resolves.toBeUndefined()
    await expect(attestAtLaunch(null)).resolves.toBeUndefined()
    expect(CONST.gqlClient.mutate).not.toHaveBeenCalled()
  })
})

describe('attestAtLaunch — Android', () => {
  const nodeCrypto = require('crypto')

  beforeEach(() => {
    Platform.OS = 'android'
  })

  afterEach(() => {
    // Leave the platform where the other describes expect it.
    Platform.OS = 'ios'
  })

  it('prepares the integrity provider before any challenge and requests the token with the derived request hash', async () => {
    SecureStore.getItemAsync.mockResolvedValue(null)

    await attestAtLaunch(UUID)

    expect(AppIntegrity.prepareIntegrityTokenProviderAsync).toHaveBeenCalledWith('123456789')
    // Pre-flight ordering: the provider is prepared BEFORE the challenge is fetched,
    // so a Play-less launch never burns a server row.
    expect(AppIntegrity.prepareIntegrityTokenProviderAsync.mock.invocationCallOrder[0])
      .toBeLessThan(CONST.gqlClient.mutate.mock.invocationCallOrder[0])
    // The value assertion, not a mock echo: the hash handed to the module must be
    // base64(sha256(nonce)) — the exact contract the backend's derivePlayRequestHash
    // recomputes. A wrong algorithm/encoding/input fails here, not invisibly in prod.
    const expectedHash = nodeCrypto.createHash('sha256').update(NONCE, 'utf8').digest('base64')
    expect(AppIntegrity.requestIntegrityCheckAsync).toHaveBeenCalledWith(expectedHash)
    const recordVars = challengeCalls[1]
    // The raw JWT goes on the wire base64url-encoded (the backend decodes base64).
    expect(recordVars).toMatchObject({ platform: 'android', keyId: null, attestation: 'ZmFrZS1qd3Q' })
  })

  it('defers silently when the cloud project number is not configured', async () => {
    global.__ATTEST_CPNO = undefined

    await expect(attestAtLaunch(UUID)).resolves.toBeUndefined()
    expect(AppIntegrity.prepareIntegrityTokenProviderAsync).not.toHaveBeenCalled()
    // The bypass happens before any server contact — no challenge is burned.
    expect(challengeCalls).toHaveLength(0)
  })

  it('defers silently when the provider preparation fails (no Play Services)', async () => {
    AppIntegrity.prepareIntegrityTokenProviderAsync.mockRejectedValue(new Error('SERVICE_NOT_AVAILABLE'))

    await expect(attestAtLaunch(UUID)).resolves.toBeUndefined()
    expect(challengeCalls).toHaveLength(0)
  })
})

describe('triggerLaunchAttestation — the layout-side guard', () => {
  it('does nothing without a hydrated uuid', () => {
    triggerLaunchAttestation('')
    triggerLaunchAttestation(null)
    triggerLaunchAttestation(undefined)

    expect(CONST.gqlClient.mutate).not.toHaveBeenCalled()
  })

  it('fires attestAtLaunch with the uuid when one is present', async () => {
    triggerLaunchAttestation(UUID)

    // Fire-and-forget: let the chain run, then check the first server contact is
    // the challenge mutation for this uuid (the record mutation follows it).
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(CONST.gqlClient.mutate).toHaveBeenCalled()
    expect(CONST.gqlClient.mutate.mock.calls[0][0].variables.uuid).toBe(UUID)
    expect(CONST.gqlClient.mutate.mock.calls[0][0].variables).not.toHaveProperty('attestation')
  })
})

describe('attestAtLaunch — concurrency', () => {
  it('shares one in-flight attestation for concurrent calls with the same uuid', async () => {
    // Both callers await the same run: exactly one challenge is fetched and
    // exactly one record attempt is made, not two.
    await Promise.all([attestAtLaunch(UUID), attestAtLaunch(UUID)])

    const challenges = challengeCalls.filter((vars) => !('attestation' in vars))
    expect(challenges).toHaveLength(1)
    expect(challenges[0]).toMatchObject({ uuid: UUID, platform: 'ios' })
  })

  it('releases the in-flight slot so a later sequential call runs its own flow', async () => {
    // The stored record always reads back as absent in this suite, so a second
    // sequential call must fetch its own challenge — proving the slot was
    // cleared rather than wedged open by the first run.
    await attestAtLaunch(UUID)
    await attestAtLaunch(UUID)

    const challenges = challengeCalls.filter((vars) => !('attestation' in vars))
    expect(challenges).toHaveLength(2)
  })
})

describe('attestAtLaunch — key id persistence', () => {
  it('attests anyway when the freshly minted key id cannot be persisted', async () => {
    SecureStore.getItemAsync.mockResolvedValue(null)
    AppIntegrity.generateKeyAsync.mockResolvedValue('unpersistable-key-id')
    SecureStore.setItemAsync.mockImplementation(async (key) => {
      if (key === CONST.ATTESTATION_KEY_ID_KEY) throw new Error('SecureStore write failed')
    })

    await attestAtLaunch(UUID)

    // The flow completes: the device is recorded even though the key id was not
    // persisted (the skip check is record-bound, so a re-mint happens next launch).
    const [, recordVars] = challengeCalls
    expect(recordVars.keyId).toBe('unpersistable-key-id')
    expect(recordVars).toMatchObject({ uuid: UUID, platform: 'ios' })
    expect(SecureStore.setItemAsync).toHaveBeenCalledWith(
      CONST.ATTESTATION_RECORD_KEY,
      expect.stringContaining('"platform":"ios"')
    )
  })
})

describe('stringToBase64Url wire encoding', () => {
  const { stringToBase64Url } = require('../deviceAttestation')

  it('matches known base64url vectors (the backend decodes these)', () => {
    expect(stringToBase64Url('')).toBe('')
    expect(stringToBase64Url('f')).toBe('Zg')
    expect(stringToBase64Url('fo')).toBe('Zm8')
    expect(stringToBase64Url('foo')).toBe('Zm9v')
    expect(stringToBase64Url('fake-jwt')).toBe('ZmFrZS1qd3Q')
    expect(stringToBase64Url('a.b_c~d')).toBe(Buffer.from('a.b_c~d', 'utf8').toString('base64url'))
  })

  it('encodes the shared contract JWT to the exact bytes pinned in WiSaw.cdk', () => {
    // Fixed cross-repo vectors, mirrored in WiSaw.cdk tests/device-attestation.js
    // ('cross-repo Play Integrity wire contract'). A one-sided change to the
    // encoder or to the server decode fails a suite instead of silently
    // breaking the Android wire path in prod.
    const nodeCrypto = require('crypto')
    const CONTRACT_JWT = 'eyJhbGciOiJFUzI1NiJ9.eyJub25jZSI6ImF0dGVzdGF0aW9uLWNvbnRyYWN0LWNoYWxsZW5nZS12ZWN0b3ItMjAyNiIsInRrIjoiZmFrZSJ9.c2hnLWZha2Utc2lnbmF0dXJlLXNlZ21lbnQ'
    const CONTRACT_JWT_B64URL = 'ZXlKaGJHY2lPaUpGVXpJMU5pSjkuZXlKdWIyNWpaU0k2SW1GMGRHVnpkR0YwYVc5dUxXTnZiblJ5WVdOMExXTm9ZV3hzWlc1blpTMTJaV04wYjNJdE1qQXlOaUlzSW5Scklqb2labUZyWlNKOS5jMmhuTFdaaGEyVXRjMmxuYm1GMGRYSmxMWE5sWjIxbGJuUQ'

    // The hand-rolled encoder agrees with Node's base64url on the contract JWT…
    expect(stringToBase64Url(CONTRACT_JWT)).toBe(CONTRACT_JWT_B64URL)
    // …and the pinned bytes really are the JWT (guards against a bad paste).
    expect(Buffer.from(CONTRACT_JWT_B64URL, 'base64url').toString('utf8')).toBe(CONTRACT_JWT)

    // The requestHash the app derives for the shared challenge is the one the
    // server pins (standard base64, as digest('base64') produces).
    const hash = nodeCrypto.createHash('sha256')
      .update('attestation-contract-challenge-vector-2026', 'utf8')
      .digest('base64')
    expect(hash).toBe('AP71/6eyDHVULnxdKgN0OTQNvCoei0gczx8joq5E/s4=')
  })
})
