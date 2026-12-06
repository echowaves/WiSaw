# Digest Q4 @ c58493c — device secret storage, capture-record rebuild/verify, createPhoto enforcement

**Load-bearing claims marked ⟦⟧.**

### Storage of the device secret
- ⟦lambda-fns/controllers/devices/registerDeviceSecret.ts:13-44 (main)⟧ — upserts into `"DeviceSecrets"` keyed by lowercased uuid (`uuid.toLowerCase()` :17); `ON CONFLICT (uuid) DO UPDATE` replaces secret + createdAt (:36-38). Write-only: returns `{ uuid }` only, never logs the secret (:11 comment, :43).
    - Rejects: non-UUID uuid via `assertValidUuid` (:14); secret failing `decodeDeviceSecret` (not strict-base64, or not exactly 32 bytes) throws `Invalid device secret: expected 32 bytes of base64` (:19-21).
- ⟦migrations/20261204120000-create-device-secrets.js:18-32⟧ — table `DeviceSecrets`: `uuid` TEXT primary key, `secret` TEXT, `createdAt` BIGINT epoch ms. Secret stored as plain TEXT; no encryption-at-rest or KMS wrapping in code (migration comment documents the TEXT/UUID departure). Its `down` (:37-48) documents the rollback hazard: undoing drops the only copy of every anchor, so all installed devices get "Unregistered device" until reinstalled.
- lambda-fns/index.ts:297-300 (registerDeviceSecret) — resolver mapping `getArgs: (args) => [args.uuid, args.secret]`.
- lib/resources/resolvers.ts:44 — `registerDeviceSecret` resolver registered on the Lambda data source with no unit/auth config; lib/resources/app-sync.ts:16-23 — the whole AppSync API authorizes by API key (`apiKeyConfig`, 365-day expiry); no per-mutation auth anywhere.

### Rebuild and verify
- ⟦lambda-fns/utilities/captureRecord.ts:44-47 (canonicalCaptureBytes)⟧ — canonical bytes are `JSON.stringify({ photoId, nonce, capturedAt, photoHash, type })` — fixed key order, no whitespace, `capturedAt` as JSON number. `captureMediaType` (:50-52): `type = video === true ? 'video' : 'image'`.
- captureRecord.ts:75-80 (decodeDeviceSecret) — strict base64 (regex :24 + length-capped decode + re-encode check :58-66), must yield exactly `DEVICE_SECRET_BYTES = 32` (:12). Rejects: non-string, bad charset/canonical form, wrong length.
- ⟦captureRecord.ts:87-96 (verifyCaptureHmac)⟧ — supplied hmac must be strict base64 of exactly 32 bytes; computes `createHmac('sha256', secret)` over the canonical UTF-8 bytes and compares with `timingSafeEqual`. Returns false (does not throw) on malformed hmac or mismatch.
- ⟦captureRecord.ts:104-121 (buildCaptureRecord)⟧ — returns null (⇒ rejection) for: nonce not matching `/^[A-Za-z0-9_-]{8,128}$/` (:27, :112); non-integer or negative `capturedAt` or > `MAX_EPOCH_MS` year-2100 ceiling (:30, :113-114); `photoHash` not strict base64, or digest shorter than 32 bytes or longer than 64 (:115-119). Otherwise folds `type` via `captureMediaType`.
- ⟦lambda-fns/controllers/photos/create.ts:65-77 (_lookupDeviceSecret)⟧ — `SELECT secret FROM "DeviceSecrets" WHERE uuid = $1`; no row ⇒ null; a stored secret that won't decode ⇒ **throws** `'Stored device secret is not a valid key'` (:75), distinct from unregistered.
- ⟦create.ts:84-102 (_verifyCapture)⟧ — order of operations: lookup secret → throw `Unregistered device: no capture secret stored for this uuid` if none (:86); `buildCaptureRecord` → throw `Malformed capture record` if null (:95); `verifyCaptureHmac` over freshly rebuilt canonical bytes → throw `Capture signature mismatch` (:98). Only a verified record returns.
- create.ts:263 — anchor lookup is case-folded: `uuid.toLowerCase()` passed to `_verifyCapture`; the Photos row keeps the client's original case (:262 comment, :310).

### Enforcement on createPhoto
- ⟦graphql/schema.graphql:399-409 (Mutation.createPhoto)⟧ — capture args `captureNonce: String!`, `captureCapturedAt: Float!`, `capturePhotoHash: String!`, `captureHmac: String!` are all non-null, so AppSync argument validation rejects calls lacking them before the resolver runs (create.ts:210-216 comment says old app builds never reach the controller).
- lambda-fns/index.ts:262-270 (createPhoto) — maps the four args into one `capture` object `{nonce, capturedAt, photoHash, hmac}` (:267-270).
- ⟦create.ts:247-263 (_createVerified)⟧ — enforcement is unconditional: `assertValidUuid` on photoId and uuid (:256-257, throw on non-36-char/non-hex layout, assertValidUuid.ts:14-18), then `_verifyCapture` before any write; comment :261 "no verified record, no photo row".
- create.ts:265-267, :104-130 (nonce replay) — a recorded nonce short-circuits to `_replayedPhoto`: returns the existing photo only if that same uuid owns it and it is still `active`; otherwise throws `Capture record already used` (:128). The unique primary key on `CaptureNonces.nonce` (migrations/20261204120001-create-capture-nonces.js:17-20) is the real replay gate; `_uniqueViolationOn` (:138-142) detects 23505 on `CaptureNonces` or `Photos` and routes both to `_replayedPhoto` (:346-355).
- create.ts:155-199 (_insertPhotoWithNonce) — photo row and nonce row insert as data-modifying CTEs in one statement, so neither can commit without the other.
- create.ts:270-292 — abuse-ban check (>3 AbuseReports for the uuid ⇒ `throw 'You are banned'`) runs **after** HMAC verification, with an idempotent escape that returns the caller's own existing active photo row.
- create.ts:218-244 (main/_logOutcome) — rejections log reason text only (never secret or hmac, :216, :334-338) and always run `psql.clean()`; accept logs the nonce and truncated hash only, never the secret or hmac.

### Not enforced / not found
- ⟦No nonce time-window check:⟧ `capturedAt` is validated (integer, ≥0, ≤ year-2100) but never compared against server time — a captured-at age window and secret rotation are not implemented; only replay-per-nonce is blocked.
- No secret expiry, no device revocation, no encryption of `secret` at rest, no per-mutation auth (API key only, app-sync.ts:16-23).
- No prune/expiry job for `CaptureNonces` in code — the index (migration …0001:31) exists for a pruning job that is not in this commit (comment:30 calls it a "recorded follow-up").
- No tests referencing `captureRecord` or `registerDeviceSecret` (`git grep` over `*.test.ts` / `__tests__` at c58493c: no matches). NOTE: the locator digest names `tests/device-bound-capture.js` (~730 lines) as the gate test file — this analyzer's search over `*.test.ts`/`__tests__` missed it because of the file name; Q3 will settle it.

Files read (9 of 15 budget): captureRecord.ts, create.ts, registerDeviceSecret.ts, both migrations, schema.graphql (slices), index.ts (slices), resolvers.ts, app-sync.ts, assertValidUuid.ts.