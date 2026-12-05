/* global console:readonly */

// Device-bound capture credential (Option A).
//
// The app mints a per-device secret once (32 random bytes, base64, in
// SecureStore beside the existing `wisaw_device_uuid`) and signs a canonical
// capture record at queue time — never later, never inside the upload step.
// The upload then presents that signed record to the backend, which verifies
// the hmac against the stored secret and rejects any nonce it has seen
// before. The `uuid` device id stays the idempotency/user-visible key; this
// secret is only the trust anchor.

import { gql } from '@apollo/client'
import * as Crypto from 'expo-crypto'
import * as SecureStore from 'expo-secure-store'
import { File as FSFile } from 'expo-file-system'

import * as CONST from '../consts'

const SECRET_BYTES = 32
const BLOCK_SIZE = 64
const SHA256_BYTES = 32

// ---------------------------------------------------------------------------
// base64 helpers (hand-rolled; no extra dependency). The secret is stored and
// exchanged as base64 (32 -> 44-char string, padding included).
// ---------------------------------------------------------------------------
const B64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'

export function bytesToBase64 (bytes) {
  const arr = Array.from(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes))
  let out = ''
  for (let i = 0; i < arr.length; i += 3) {
    const b0 = arr[i]
    const b1 = i + 1 < arr.length ? arr[i + 1] : undefined
    const b2 = i + 2 < arr.length ? arr[i + 2] : undefined
    out += B64_CHARS[b0 >> 2]
    out += B64_CHARS[((b0 & 0x03) << 4) | ((b1 === undefined ? 0 : b1) >> 4)]
    out += b1 === undefined ? '=' : B64_CHARS[((b1 & 0x0f) << 2) | ((b2 === undefined ? 0 : b2) >> 6)]
    out += b2 === undefined ? '=' : B64_CHARS[b2 & 0x3f]
  }
  return out
}

export function base64ToBytes (input) {
  if (typeof input !== 'string') {
    throw new Error('base64 input must be a string')
  }
  const clean = input.replace(/=+$/, '')
  if (!/^[A-Za-z0-9+/]*$/.test(clean)) {
    throw new Error('invalid base64 characters')
  }
  const bytes = []
  let acc = 0
  let bits = 0
  for (let i = 0; i < clean.length; i += 1) {
    const v = B64_CHARS.indexOf(clean[i])
    if (v === -1) {
      throw new Error('invalid base64 character')
    }
    acc = (acc << 6) | v
    bits += 6
    if (bits >= 8) {
      bits -= 8
      bytes.push((acc >> bits) & 0xff)
    }
  }
  return new Uint8Array(bytes)
}

// ---------------------------------------------------------------------------
// UTF-8 bytes (record strings are ASCII, but we never rely on that)
// ---------------------------------------------------------------------------
function utf8Bytes (str) {
  const bytes = []
  for (let i = 0; i < str.length; i += 1) {
    let code = str.charCodeAt(i)
    if (code < 0x80) {
      bytes.push(code)
    } else if (code < 0x800) {
      bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f))
    } else if (code >= 0xd800 && code < 0xdc00 && i + 1 < str.length) {
      const next = str.charCodeAt(i + 1)
      if (next >= 0xdc00 && next < 0xe000) {
        code = 0x10000 + ((code - 0xd800) << 10) + (next - 0xdc00)
        bytes.push(0xf0 | (code >> 18), 0x80 | ((code >> 12) & 0x3f), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f))
        i += 1
        continue
      }
      bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f))
    } else {
      bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f))
    }
  }
  return new Uint8Array(bytes)
}

async function sha256 (data) {
  const bytes = data instanceof Uint8Array
    ? data
    : data instanceof ArrayBuffer
      ? new Uint8Array(data)
      : utf8Bytes(data)
  const digest = await Crypto.digest(Crypto.CryptoDigestAlgorithm.SHA256, bytes)
  return new Uint8Array(digest)
}

// ---------------------------------------------------------------------------
// Hand-rolled HMAC-SHA256 (RFC 2104) on top of expo-crypto's digest.
// Construction: if the key is longer than 64 bytes it is hashed first; the key
// is then zero-padded to 64 bytes. ipad = key ^ 0x36 (64 bytes), opad = key ^
// 0x5c. inner = sha256(ipad || message); output = sha256(opad || inner).
// ---------------------------------------------------------------------------
export async function hmacSha256 (keyBytes, message) {
  const key = keyBytes.length > BLOCK_SIZE ? await sha256(keyBytes) : keyBytes
  const block = new Uint8Array(BLOCK_SIZE)
  block.set(key)

  const ipad = new Uint8Array(BLOCK_SIZE)
  const opad = new Uint8Array(BLOCK_SIZE)
  for (let i = 0; i < BLOCK_SIZE; i += 1) {
    ipad[i] = block[i] ^ 0x36
    opad[i] = block[i] ^ 0x5c
  }

  const messageBytes = typeof message === 'string' ? utf8Bytes(message) : message
  const innerPayload = new Uint8Array(BLOCK_SIZE + messageBytes.length)
  innerPayload.set(ipad, 0)
  innerPayload.set(messageBytes, BLOCK_SIZE)
  const innerHash = await sha256(innerPayload)

  const outerPayload = new Uint8Array(BLOCK_SIZE + SHA256_BYTES)
  outerPayload.set(opad, 0)
  outerPayload.set(innerHash, BLOCK_SIZE)
  return await sha256(outerPayload)
}

// ---------------------------------------------------------------------------
// Canonical capture record. Fixed key order, no trailing whitespace — the
// bytes signed at capture time are the bytes the backend reconstructs.
// ---------------------------------------------------------------------------
export function canonicalRecordBytes ({ photoId, nonce, capturedAt, photoHash, type }) {
  return JSON.stringify({
    photoId,
    nonce,
    capturedAt,
    photoHash,
    type
  })
}

// Sign the canonical record with the device secret (base64 result).
export async function signCaptureRecord (secretB64, record) {
  const canonical = canonicalRecordBytes(record)
  const hmac = await hmacSha256(base64ToBytes(secretB64), canonical)
  return bytesToBase64(hmac)
}

// Roundtrip verifier — used by tests and by the future server-side comparison.
export async function verifyCaptureRecord (secretB64, record, hmacB64) {
  try {
    if (!secretB64 || !record || !hmacB64) {
      return false
    }
    const canonical = canonicalRecordBytes(record)
    const derived = bytesToBase64(await hmacSha256(base64ToBytes(secretB64), canonical))
    return derived === hmacB64
  } catch (error) {
    console.error('[deviceCredential] verifyCaptureRecord failed', error)
    return false
  }
}

// The registration flag holds a hash of the current secret, not a bare
// 'true' — a stale flag then provably mismatches the current secret and
// triggers re-registration. This keeps the re-mint path safe by construction.
export async function secretFingerprint (secretB64) {
  const bytes = base64ToBytes(secretB64)
  return bytesToBase64(await sha256(bytes))
}

// ---------------------------------------------------------------------------
// The per-device secret. Read-only helpers never mint; minting happens in the
// app-start / Secret-init path (ensureDeviceSecret), and never inside an upload.
// ---------------------------------------------------------------------------
function isValidSecret (stored) {
  try {
    return base64ToBytes(stored).length === SECRET_BYTES
  } catch {
    return false
  }
}

export async function getStoredDeviceSecret () {
  try {
    const stored = await SecureStore.getItemAsync(CONST.DEVICE_SECRET_KEY)
    if (!stored || !isValidSecret(stored)) {
      return null
    }
    return stored
  } catch (error) {
    console.error('[deviceCredential] failed to read device secret', error)
    return null
  }
}

export async function ensureDeviceSecret () {
  const existing = await getStoredDeviceSecret()
  if (existing) {
    return existing
  }
  const bytes = await Crypto.getRandomBytesAsync(SECRET_BYTES)
  const secret = bytesToBase64(bytes)
  await SecureStore.setItemAsync(CONST.DEVICE_SECRET_KEY, secret)
  // A fresh secret is a changed trust anchor: the backend still holds the
  // old (or no) secret, so the flag — which only ever holds a marker of
  // the registered secret — provably mismatches the new one and triggers
  // re-registration. No delete is needed, and a stale flag can't pass.
  return secret
}

// Forget that this device believes it is registered, so the next upload
// re-registers. The flag is the ONLY thing that suppresses re-registration:
// while it matches the stored secret, a device whose anchor row is gone behind
// the API (a rolled-back DeviceSecrets migration, an overwritten anchor) can
// never recover on its own and its item retries at the head of the queue
// forever. Deliberately one-directional — deleting the flag can only cause a
// re-register, which upserts.
export async function clearDeviceSecretRegistration () {
  try {
    await SecureStore.deleteItemAsync(CONST.DEVICE_SECRET_REGISTERED_KEY)
    return true
  } catch (error) {
    console.error('[deviceCredential] failed to clear the registration flag', error)
    return false
  }
}

// SHA-256 (base64) of the photo file at `uri` — recorded for forensics. The
// backend cannot re-verify it (it has no bytes); the hmac + nonce are the
// actual verification path.
export async function hashPhotoFile (uri) {
  const file = new FSFile(uri)
  const buffer = await file.arrayBuffer()
  return bytesToBase64(await sha256(buffer))
}

// ---------------------------------------------------------------------------
// Lazy registration of the device secret at the first upload. Idempotent via
// a SecureStore flag; throws when the secret is unavailable so the caller
// aborts the photo creation rather than minting the secret inside the upload.
// ---------------------------------------------------------------------------

// The flag names the PAIR it suppresses re-registration for, never the secret
// alone. Identity reset keeps the secret and replaces the uuid, and a flag
// keyed only on the secret would keep matching after that: the new uuid would
// never register, and every upload would be refused as unregistered. Binding
// the uuid in makes that state unreachable — the same trick the fingerprint
// already uses for a re-minted secret.
const registrationMarker = (uuid, fingerprint) => `${uuid}:${fingerprint}`

export async function ensureDeviceSecretRegistered (uuid) {
  if (!uuid || typeof uuid !== 'string' || uuid.trim() === '') {
    throw new Error('Cannot register device secret: missing uuid')
  }
  const secret = await getStoredDeviceSecret()
  if (!secret) {
    throw new Error('Device secret unavailable — cannot register the device.')
  }

  let registered = null
  try {
    registered = await SecureStore.getItemAsync(CONST.DEVICE_SECRET_REGISTERED_KEY)
  } catch {
    registered = null
  }
  const fingerprint = await secretFingerprint(secret)
  // A flag written before the uuid was bound in holds a bare fingerprint; it
  // mismatches here and costs exactly one re-registration, which upserts.
  if (registered === registrationMarker(uuid, fingerprint)) {
    return false
  }

  await CONST.gqlClient.mutate({
    mutation: gql`
      mutation registerDeviceSecret($uuid: String!, $secret: String!) {
        registerDeviceSecret(uuid: $uuid, secret: $secret) {
          uuid
        }
      }
    `,
    variables: { uuid, secret }
  })

  await SecureStore.setItemAsync(
    CONST.DEVICE_SECRET_REGISTERED_KEY,
    registrationMarker(uuid, fingerprint)
  )
  return true
}
