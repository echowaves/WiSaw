import { Platform } from 'react-native'
import * as SecureStore from 'expo-secure-store'
import * as Crypto from 'expo-crypto'
import * as AppIntegrity from '@expo/app-integrity'
import { v4 as uuidv4 } from 'uuid'
import { gql } from '@apollo/client'

import * as CONST from '../consts'

// Launch device attestation: once per launch, prove to the backend that the app runs
// on a genuine device (Apple App Attest on iOS, Google Play Integrity on Android).
//
// Credential contract (user-stated 2026-12-11, plan-attestation-nick-carrying): the
// device holds its nick but NEVER its secret (human-held, not persisted). Launch
// attestation carries uuid + deviceUUID + the STORED nick when the device has an
// identity (null for anonymous devices); the attach flow alone presents the typed
// nick+secret in memory for its immediate re-attestation. The server gate honors a
// nick-only presentation for legacy (pre-migration) identities. SECRET_KEY is never
// read from storage — the only secret this module ever sends is one handed to it in
// memory by the attach flow.
//
// Silent by design (decision 2026-12-05): attestation failures never surface to the
// user and never block the app — the record is only written after the server accepts
// the proof, and any failure simply retries on next launch. Nothing else in the app
// requires attestation yet; binding existing mutations to it is a later epic.

// deviceUUID is the per-device identifier bound to the native proof (const comment has
// the full contract). nickName rides along when the device holds one (stored, or typed
// during attach); secret rides along ONLY during the attach flow's immediate
// re-attestation (in memory, never persisted).
const GET_ATTESTATION_CHALLENGE = gql`
  mutation GetAttestationChallenge($uuid: String!, $platform: String!, $deviceUUID: String!, $nickName: String, $secret: String) {
    getAttestationChallenge(uuid: $uuid, platform: $platform, deviceUUID: $deviceUUID, nickName: $nickName, secret: $secret)
  }
`

const RECORD_DEVICE_ATTESTATION = gql`
  mutation RecordDeviceAttestation($uuid: String!, $platform: String!, $nonce: String!, $attestation: String!, $keyId: String, $deviceUUID: String!, $nickName: String, $secret: String) {
    recordDeviceAttestation(uuid: $uuid, platform: $platform, nonce: $nonce, attestation: $attestation, keyId: $keyId, deviceUUID: $deviceUUID, nickName: $nickName, secret: $secret)
  }
`

// Exported so the secret set/reset paths share this exact platform gate (single
// definition of "can this install attest at all").
export const currentPlatform = () => (Platform.OS === 'ios' || Platform.OS === 'android' ? Platform.OS : null)

// The Play Integrity requestHash contract, shared with the backend
// (WiSaw.cdk/lambda-fns/controllers/attestation/_attestation.ts derivePlayRequestHash):
// base64 of the SHA-256 digest of the challenge string. The decoded token echoes the
// request hash, which is what binds the token to the challenge the server issued.
//
// Wire encoding shared with the backend (_attestation.ts decodeAttestationBytes): every
// proof is base64 on the wire — iOS's attestKeyAsync already returns base64, and the
// Android JWT is encoded here (stringToBase64Url). A raw JWT on the wire would be
// silently mangled by the server's base64 decode.
const derivePlayRequestHash = (challenge) =>
  Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, challenge, {
    encoding: Crypto.CryptoEncoding.BASE64
  })

async function getStoredRecord () {
  try {
    const raw = await SecureStore.getItemAsync(CONST.ATTESTATION_RECORD_KEY)
    if (!raw) return null
    const record = JSON.parse(raw)
    if (record && typeof record === 'object' && record.attestedAt) return record
    return null
  } catch (error) {
    console.log('Attestation record unreadable, treating as absent:', error?.message ?? error)
    return null
  }
}

// Exported: the registerSecret path clears the same best-effort record (a leftover
// record must never fail an otherwise-successful secret operation).
export async function clearStoredRecord () {
  try {
    await SecureStore.deleteItemAsync(CONST.ATTESTATION_RECORD_KEY)
  } catch (error) {
    console.log('Attestation record clear failed:', error?.message ?? error)
  }
}

// The App Attest key lives in the Secure Enclave; its id must persist so repeat
// launches attest with the same key instead of orphaning enclave keys.
async function readStoredKeyId () {
  try {
    return await SecureStore.getItemAsync(CONST.ATTESTATION_KEY_ID_KEY)
  } catch (error) {
    console.log('Attestation keyId unreadable, regenerating:', error?.message ?? error)
    return null
  }
}

async function mintKeyId () {
  const keyId = await AppIntegrity.generateKeyAsync()
  try {
    await SecureStore.setItemAsync(CONST.ATTESTATION_KEY_ID_KEY, keyId)
  } catch (error) {
    // The persist failed: attesting anyway still records the device (the record
    // is uuid-bound and its skip check prevents re-minting for this identity),
    // while logging distinctly so a persist problem is not hidden as a normal
    // attestation failure.
    console.log('Attestation key id not persisted; attesting with unpersisted key:', error?.message ?? error)
  }
  return keyId
}

async function ensureKeyId () {
  return (await readStoredKeyId()) ?? (await mintKeyId())
}

// The per-device deviceUUID: minted once on first app open, never rotated. It is the
// only identifier bound to the native proof — the backend validates the UUID format,
// keys DeviceAttestations on its hash, and a stranger who knows the public uuid can
// neither overwrite nor join this device. Read-only: the revoke paths need the
// device's own deviceUUID without minting one — if it was never persisted there is no
// row keyed on it to delete anyway.
export async function getStoredDeviceUUID () {
  try {
    const stored = await SecureStore.getItemAsync(CONST.DEVICE_UUID_KEY)
    if (typeof stored === 'string' && stored !== '') return stored
    return null
  } catch (error) {
    console.log('Device uuid unreadable:', error?.message ?? error)
    return null
  }
}

// uuidv4 shape — deliberately STRICTER than the server: the server's
// assertValidUuid(value, 'deviceUUID') accepts any 36-char dash-hex UUID
// (isValidUuidFormat), while this regex additionally requires the version-4 and
// variant nibbles. Only values this client itself could have minted (uuidv4) are
// carried over; stricter implies compatible here — the server would accept them too.
const DEVICE_UUID_V4_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

// One-shot migration from the pre-rename key (RN-1/RN-2): a UUID-format value under
// the old key carries over as-is; anything else (the old 64-hex deviceIdString
// model — nothing has shipped) is discarded. Only the mint path calls this, so the
// migrate-once read/write/delete happens at most once per install.
async function readLegacyDeviceIdString () {
  try {
    return await SecureStore.getItemAsync(CONST.LEGACY_DEVICE_ID_STRING_KEY)
  } catch (error) {
    // A read failure just means minting fresh (unchanged failure behavior).
    console.log('Legacy device id string unreadable, minting fresh:', error?.message ?? error)
    return null
  }
}

// Best-effort removal of the pre-rename key. A failed delete leaves a harmless
// value: either the next launch discards it the same way (RN-2), or the new key
// wins over it and the stale key can be cleaned then. `notice` is logged before
// attempting the delete; a delete failure never propagates.
async function removeLegacyDeviceIdKey (notice) {
  if (notice) console.log(notice)
  try {
    await SecureStore.deleteItemAsync(CONST.LEGACY_DEVICE_ID_STRING_KEY)
  } catch (error) {
    console.log('Legacy device id string delete failed:', error?.message ?? error)
  }
}

// The carry-over write, split out to keep the migrate function's complexity
// down: on write failure the legacy value is returned anyway — attesting with
// the unpersisted carry this launch mirrors mintDeviceUUID's persist-failure
// path — and the old key stays in place so the next launch retries the
// carry-over instead of destroying it with a fresh mint.
async function carryOverLegacyDeviceUUID (legacy) {
  try {
    await SecureStore.setItemAsync(CONST.DEVICE_UUID_KEY, legacy)
  } catch (error) {
    console.log('Legacy device id string carry-over write failed; attesting with unpersisted value:', error?.message ?? error)
    return legacy
  }
  // The write succeeded — the carry-over stands; delete the old key best-effort.
  await removeLegacyDeviceIdKey()
  return legacy
}

async function migrateLegacyDeviceIdString () {
  const legacy = await readLegacyDeviceIdString()
  if (typeof legacy === 'string' && DEVICE_UUID_V4_RE.test(legacy)) {
    return carryOverLegacyDeviceUUID(legacy)
  }
  // Pre-rename 64-hex value (or anything non-UUID): discard it and remove the
  // old key so the migration cannot repeat (RN-2).
  if (typeof legacy === 'string' && legacy !== '') {
    await removeLegacyDeviceIdKey('Legacy device id string is not a UUID; discarding and minting fresh')
  }
  return null
}

async function mintDeviceUUID () {
  // uuidv4 — the same mechanism the identity uuid uses (reducer.js getUUID).
  // A valid legacy value is carried over first (RN-1); a malformed one is
  // discarded (RN-2, the old key is deleted either way once handled).
  const carried = await migrateLegacyDeviceIdString()
  if (typeof carried === 'string') return carried

  const deviceUUID = uuidv4()
  try {
    await SecureStore.setItemAsync(CONST.DEVICE_UUID_KEY, deviceUUID)
  } catch (error) {
    // The persist failed: attesting anyway still works for this launch (the server keys
    // on the hash of what we present), while logging distinctly so a persist problem is
    // not hidden as a normal attestation failure.
    console.log('Device uuid not persisted; attesting with unpersisted value:', error?.message ?? error)
  }
  return deviceUUID
}

async function ensureDeviceUUID () {
  return (await getStoredDeviceUUID()) ?? (await mintDeviceUUID())
}

// The precondition both secret-op attestation calls share (revoke, reset gate):
// a supported platform AND a persisted deviceUUID. Null means this device — a
// simulator, or one whose deviceUUID was never persisted — cannot hold a server
// attestation row, so callers skip the network call.
export async function getAttestationContext () {
  const platform = currentPlatform()
  const deviceUUID = await getStoredDeviceUUID()
  if (!platform || !deviceUUID) return null
  return { platform, deviceUUID }
}

// The device's stored nickName (contract: launch attestation carries it when the
// device has an identity). Best-effort like getStoredDeviceUUID — a read failure
// degrades to an anonymous presentation (nickName null), never to a crash.
async function readStoredNickName () {
  try {
    const stored = await SecureStore.getItemAsync(CONST.NICK_NAME_KEY)
    if (typeof stored === 'string' && stored !== '') return stored
    return null
  } catch (error) {
    console.log('Stored nickName unreadable:', error?.message ?? error)
    return null
  }
}

async function fetchChallenge (uuid, platform, deviceUUID, nickName, secret) {
  const result = await CONST.gqlClient.mutate({
    mutation: GET_ATTESTATION_CHALLENGE,
    variables: { uuid, platform, deviceUUID, nickName, secret }
  })
  const nonce = result?.data?.getAttestationChallenge
  if (!nonce || typeof nonce !== 'string') throw new Error('Challenge response missing nonce')
  return nonce
}

// The code the native module carries across the bridge (the IntegrityException's
// `code`: ERR_APP_INTEGRITY_* — @expo/app-integrity/ios/IntegrityErrorCodes.swift).
// Normalized to string-or-null: an empty-string code must read as ABSENT at both
// log sites, which nullish coalescing alone would not guarantee.
const nativeErrorCode = (error) => {
  const code = error?.code ?? error?.nativeError?.code
  return typeof code === 'string' && code !== '' ? code : null
}

// Expo's documented attestKeyAsync recovery contract: ERR_APP_INTEGRITY_SERVER_UNAVAILABLE
// is a network blip — retry later with the SAME key; any other error means discard the
// key identifier and mint a fresh one. The old rule re-minted only invalidKey, so a
// device rejected with invalidInput (2026-12-14 prod diagnosis: an Apple-side rejection
// despite well-formed inputs) re-attested with the same rejected key every launch —
// a permanent, self-inflicted attestation failure while the mutation gate rejected
// everything downstream.
const isServerUnavailableError = (error) =>
  nativeErrorCode(error) === 'ERR_APP_INTEGRITY_SERVER_UNAVAILABLE'

async function attestIOS (nonce) {
  let keyId = await ensureKeyId()
  // The native module SHA-256s the challenge itself (clientDataHash = SHA-256(challenge));
  // the server verifies with the same raw challenge string.
  try {
    const attestation = await AppIntegrity.attestKeyAsync(keyId, nonce)
    return { attestation, keyId }
  } catch (error) {
    // A network blip keeps the key valid — defer to next launch with the same key.
    if (isServerUnavailableError(error)) throw error
    // Any other native failure (invalidKey, invalidInput, system, unknown): the key
    // is suspect — mint a fresh one and attest once more. Bounded: a second failure
    // propagates; there is no loop. The code rides in the log so prod diagnostics
    // can tell invalidInput from invalidKey from a non-native failure.
    console.log(
      'Attestation failed, regenerating key once:',
      nativeErrorCode(error) ?? 'no code',
      error?.message ?? error
    )
    keyId = await mintKeyId()
    const attestation = await AppIntegrity.attestKeyAsync(keyId, nonce)
    return { attestation, keyId }
  }
}

// The module hands back the raw Play Integrity JWT; the wire contract carries every
// proof base64-encoded (the backend's decodeAttestationBytes base64-decodes it), and
// a raw JWT would be mangled by that decode because '.' is not base64. Hand-rolled
// because RN/Hermes guarantees no btoa and expo-crypto has no string encoder.
const B64URL_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'

function utf8Bytes (input) {
  const bytes = []
  for (let i = 0; i < input.length; i += 1) {
    const code = input.codePointAt(i)
    const charLen = code > 0xffff ? 2 : 1
    if (code < 0x80) bytes.push(code)
    else if (code < 0x800) bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f))
    else if (code < 0x10000) bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f))
    else bytes.push(0xf0 | (code >> 18), 0x80 | ((code >> 12) & 0x3f), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f))
    i += charLen - 1
  }
  return bytes
}

export function stringToBase64Url (input) {
  const bytes = utf8Bytes(input)
  let out = ''
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i]
    const b1 = i + 1 < bytes.length ? bytes[i + 1] : undefined
    const b2 = i + 2 < bytes.length ? bytes[i + 2] : undefined
    out += B64URL_CHARS[b0 >> 2]
    out += B64URL_CHARS[((b0 & 0x03) << 4) | ((b1 === undefined ? 0 : b1) >> 4)]
    if (b1 !== undefined) out += B64URL_CHARS[((b1 & 0x0f) << 2) | ((b2 === undefined ? 0 : b2) >> 6)]
    if (b2 !== undefined) out += B64URL_CHARS[b2 & 0x3f]
  }
  return out
}

async function attestAndroid (nonce) {
  // The token provider is prepared in attestOnce's pre-flight, before any challenge
  // is issued; a Play-less device or missing project number fails there and never
  // reaches the server.
  const requestHash = await derivePlayRequestHash(nonce)
  const token = await AppIntegrity.requestIntegrityCheckAsync(requestHash)
  return { attestation: stringToBase64Url(token), keyId: null }
}

async function recordOnServer (uuid, platform, nonce, proof, deviceUUID, nickName, secret) {
  const result = await CONST.gqlClient.mutate({
    mutation: RECORD_DEVICE_ATTESTATION,
    variables: { uuid, platform, nonce, attestation: proof.attestation, keyId: proof.keyId, deviceUUID, nickName, secret }
  })
  // The schema returns Boolean!: a false (server-side soft reject) must NOT be
  // recorded locally — otherwise the client skips forever while the backend
  // holds no attestation. Throwing defers to next launch like any failure.
  if (result?.data?.recordDeviceAttestation !== true) {
    throw new Error('Server did not accept the attestation')
  }
}

// The record carries the uuid and deviceUUID it was attested for: the skip check
// compares them, so the "one record per identity" invariant is self-enforcing instead of
// relying on every future uuid-change path remembering to clear this key.
async function saveRecord (uuid, platform, proof, deviceUUID) {
  const record = JSON.stringify({
    uuid,
    platform,
    keyId: proof.keyId,
    deviceUUID,
    attestedAt: new Date().toISOString()
  })
  await SecureStore.setItemAsync(CONST.ATTESTATION_RECORD_KEY, record)
}

// The launch trigger, extracted from app/_layout.tsx so the empty-uuid guard is
// testable without mounting the root layout. Fire-and-forget: attestAtLaunch never
// throws; a failure simply retries at next launch.
export function triggerLaunchAttestation (uuid) {
  // attestAtLaunch never rejects; the catch keeps the fire-and-forget contract
  // explicit (and satisfies no-void).
  if (typeof uuid === 'string' && uuid !== '') {
    attestAtLaunch(uuid).catch(() => {})
  }
}

// A valid attestation for THIS identity is already recorded — skip until the
// next reinstall/reset or identity change.
async function hasCurrentRecord (uuid, platform) {
  const stored = await getStoredRecord()
  return Boolean(stored && stored.platform === platform && stored.uuid === uuid)
}

// True when the platform blocks attestation before any server contact: iOS
// simulators and unsupported hardware bypass silently; Android needs the project
// number configured (a build without it can never attest) and prepares the
// integrity token provider in the same pre-flight.
async function isPlatformAttestationBlocked (platform) {
  if (platform === 'ios' && !AppIntegrity.isSupported) {
    console.log('Attestation skipped: App Attest unavailable on this device')
    return true
  }
  if (platform === 'android') {
    // A device without Play Services fails in prepare too — bypassing silently
    // leaves no challenge row behind.
    const cloudProjectNumber = CONST.PLAY_CLOUD_PROJECT_NUMBER
    if (!cloudProjectNumber) {
      console.log('Attestation skipped: Play Integrity cloud project number not configured')
      return true
    }
    await AppIntegrity.prepareIntegrityTokenProviderAsync(String(cloudProjectNumber))
  }
  return false
}

async function attestOnce (uuid, presented) {
  const platform = currentPlatform()
  if (!platform) {
    console.log('Attestation skipped: unsupported platform', Platform.OS)
    return
  }

  if (await hasCurrentRecord(uuid, platform)) return
  if (await isPlatformAttestationBlocked(platform)) return

  const deviceUUID = await ensureDeviceUUID()
  // Credential contract (plan-attestation-nick-carrying): the attach flow hands in the
  // just-typed nick+secret (in memory, never persisted); the launch path carries the
  // STORED nick when the device has an identity and null when anonymous. The secret is
  // never read from storage. Both server calls see the same single presentation — the
  // gate runs at challenge AND record time.
  const nickName =
    typeof presented?.nickName === 'string' && presented.nickName !== ''
      ? presented.nickName
      : await readStoredNickName()
  const secret =
    typeof presented?.secret === 'string' && presented.secret !== '' ? presented.secret : null
  const nonce = await fetchChallenge(uuid, platform, deviceUUID, nickName, secret)
  const proof = platform === 'ios' ? await attestIOS(nonce) : await attestAndroid(nonce)
  await recordOnServer(uuid, platform, nonce, proof, deviceUUID, nickName, secret)
  await saveRecord(uuid, platform, proof, deviceUUID)
  console.log('Device attestation recorded for platform', platform)
}

// In-flight dedup: two concurrent initialize calls for the same identity (fast
// remount, dev reload) share one challenge instead of burning a second one.
const inFlight = new Map()

// Entry point called from app startup with the hydrated device uuid, and from the
// attach flow's immediate re-attestation with the typed credentials. Never throws,
// never toasts: on failure the record stays absent and the next launch tries again
// (server-side nonce TTL makes retry-by-relaunch the only retry needed).
//
// presented (optional): { nickName, secret } for the attach flow only — the secret is
// in memory at that moment and is NEVER persisted or read back. The launch path
// passes nothing: the stored nick rides along automatically (contract above).
//
// In-flight dedup stays keyed on uuid alone: a concurrent launch run may absorb an
// attach trigger — acceptable, because the nick-only or grant path covers both
// populations and the next launch retries any failure.
export async function attestAtLaunch (uuid, presented = null) {
  if (!uuid) {
    console.log('Attestation skipped: no device uuid yet')
    return
  }
  const running = inFlight.get(uuid)
  if (running) return running

  const run = (async () => {
    try {
      await attestOnce(uuid, presented)
    } catch (error) {
      // A rejected proof usually means the stored key was superseded (reinstall, key
      // loss) — drop the record so the next launch regenerates and re-attests. The
      // native code rides along when present: this line is the prod diagnostic the
      // incident record's checks grep, and the code alone distinguishes invalidInput
      // from invalidKey from a non-native failure without a dev build attached.
      const code = nativeErrorCode(error)
      // String() coercion keeps the never-throws contract even for exotic thrown
      // values — template interpolation of a Symbol would throw inside this catch.
      const message = error?.message ?? String(error)
      console.log(
        'Device attestation deferred to next launch:',
        code ? `${code}: ${message}` : message
      )
      await clearStoredRecord()
    }
  })()

  inFlight.set(uuid, run)
  try {
    await run
  } finally {
    inFlight.delete(uuid)
  }
}
