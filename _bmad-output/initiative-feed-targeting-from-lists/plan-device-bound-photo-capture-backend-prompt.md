# Backend prompt — Device-bound photo capture (Option A), for `../WiSaw.cdk`

> **APPLIED 2026-12-04** → implemented in WiSaw.cdk commit `145ca00`
> ("feat(photos): accept an upload only with a capture record its device signed");
> cross-repo contract verified by integration test the same day. Kept as the
> provenance record for the server half — do not re-apply.

> **Do NOT apply this prompt in the WiSaw app repository.** This is a copy-paste-ready
> prompt for the backend workspace (`../WiSaw.cdk`). The app is already in the
> harness at `../WiSaw` — do NOT edit it from the backend.

Context: WiSaw captures photos/videos on-device. Since the capture-time signing
change, every `createPhoto` mutation carries a signed capture record. Implement
Option A verification (no hardware attestation).

## Schema changes (`graphql/schema.graphql`)

- Photo type: unchanged (no attestation fields).
- `mutation createPhoto`: add required args
  - `captureNonce: String!`
  - `captureCapturedAt: Float!`
  - `capturePhotoHash: String!`
  - `captureHmac: String!`
  - (photoId, uuid, lat, lon, video unchanged — `uuid` stays the idempotency key.)
- Add `mutation registerDeviceSecret(uuid: String!, secret: String!): { uuid: String! }`
  — called lazily by the app at its first upload to register a fresh device
  secret. Idempotent: re-registering the same uuid refreshes/upserts the row.

## Migrations

- `device_secrets` — `(uuid TEXT PRIMARY KEY, secret TEXT NOT NULL, createdAt BIGINT NOT NULL)`
- `capture_nonces` — `(nonce TEXT PRIMARY KEY, createdAt BIGINT NOT NULL)`

## Controller changes (`lambda-fns/controllers/photos/create.ts`)

1. For every `createPhoto` call: look up `device_secrets[uuid]`; if missing/absent,
   reject (no photo row). Note the client-claimed `uuid` is NOT trusted as
   identity — the stored secret is the only trust anchor.
2. Rebuild the canonical bytes exactly as the client does:
   `JSON.stringify({ photoId, nonce, capturedAt, photoHash, type })`
   with keys in that fixed order, no whitespace, where `type = video ? 'video' : 'image'`.
   Parse the stored base64 secret, compute HMAC-SHA256(sign) with the same
   construction (if key > 64 bytes, hash the key first; zero-pad to 64;
   ipad = key ^ 0x36, opad = key ^ 0x5c; HMAC = sha256(opad || sha256(ipad || message))),
   and base64-decode the result; compare to the supplied `captureHmac`.
3. Check `capture_nonces`: nonce must not exist — reject if present (replay defense).
4. In ONE transaction: insert the photo row + the `capture_nonces` row; commit
   together. Any failure (secret missing, hmac mismatch, nonce seen, uuid
   malformed) inserts NO photo row and NO nonce.
5. `registerDeviceSecret`: upsert `device_secrets(uuid → secret, createdAt)` and
   return `{ uuid }`. Never log or echo the secret.

## Hard rules

- Do NOT trust the client-supplied `uuid` for identity.
- Do NOT create a photo row without a verified record.
- Do NOT insert a nonce without its photo row.
- Reject on: missing secret, malformed uuid, hmac mismatch, nonce already seen.

Client evidence: the app sends photoId / nonce / capturedAt / photoHash / hmac
on every createPhoto; the photoHash is recorded for forensics only (the server
cannot re-verify it — no bytes). `capturedAt` is a JSON number (integer epoch milliseconds);
`hmac` and `photoHash` are base64; the canonical record includes `type` derived
from `video`.
