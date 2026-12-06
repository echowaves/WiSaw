# Digest — WiSaw.cdk @ c58493c

## Q4 — Device secret storage, capture-record rebuild/verify, createPhoto enforcement

- `lambda-fns/utilities/captureRecord.ts:44 (canonicalCaptureBytes)` @ c58493c — rebuilds the signed bytes `{photoId,nonce,capturedAt,photoHash,type}` in fixed key order; also `decodeDeviceSecret` (:75), `verifyCaptureHmac` (:87, HMAC-SHA256 + timingSafeEqual), `buildCaptureRecord` (:104, wire validation), `DEVICE_SECRET_BYTES=32` (:12).
- `lambda-fns/controllers/photos/create.ts:84 (_verifyCapture)` @ c58493c — rebuild + verify against the registered secret; `_lookupDeviceSecret` (:65) selects from `DeviceSecrets`, rejects unregistered uuids (:86) and undecodable secrets (:75); `_nonceAlreadyRecorded` (:105), `_replayedPhoto` (:116), `_insertPhotoWithNonce` (:155, photo+nonce in one data-modifying CTE), `_uniqueViolationOn` (:138); enforcement is unconditional — `_createVerified` (:263) verifies before any write.
- `lambda-fns/controllers/devices/registerDeviceSecret.ts:13 (main)` @ c58493c — upserts the secret into `DeviceSecrets` keyed by lowercased uuid (`ON CONFLICT (uuid)`), validates 32-byte base64, never logs or returns the secret.
- `migrations/20261204120000-create-device-secrets.js:18` @ c58493c — creates `DeviceSecrets` (uuid PK, TEXT not UUID); `migrations/20261204120001-create-capture-nonces.js:17` @ c58493c — creates `CaptureNonces` (nonce PK, TEXT) + `idx_CaptureNonces_createdAt` (:31).
- `graphql/schema.graphql:399 (createPhoto)` @ c58493c — required `captureNonce/captureCapturedAt/capturePhotoHash/captureHmac` args; comment at :45 (`DeviceRegistration`) and :447 (`registerDeviceSecret`) declare the secret write-only.
- Wiring: `lambda-fns/index.ts:297 (registerDeviceSecret resolver registration; createPhoto nearby)` @ c58493c; `lib/resources/resolvers.ts:44 (AppSync resolver for Mutation.registerDeviceSecret)` @ c58493c; `lib/resources/app-sync.ts:19 (apiKeyConfig)` @ c58493c — auth is an API key, so the client-claimed uuid is not authenticated identity.
- Contract shared with the app: `AGENTS.md:22` @ c58493c; `lambda-fns/utilities/captureRecord.ts:1 (header names ../WiSaw/src/utils/deviceCredential.js)`.
- Gate tests: `tests/device-bound-capture.js` @ c58493c — one file, ~730 lines; e.g. :563 (anchor lookup must run first), :628 (registerDeviceSecret upsert), :359 (`CaptureNonces_pkey` conflict).
- Migrations convention note: `.github/instructions/db-migrations.instructions.md:32` @ c58493c — TEXT PKs chosen so non-UUID nonces/secrets format is not rejected by PG `uuid` columns.

## Q5 — What depends on the device uuid as key/PK/identity

Beyond capture verification, the client-claimed `uuid` is the de-facto user identity across the schema (no signed-in identity exists; only API-key auth, `lib/resources/app-sync.ts:19`):

- **Tables with uuid-keyed columns** (`graphql/schema.graphql` exposes `uuid: String!` on nearly every type — 60+ occurrences):
  - `Photos.uuid` (indexed): `migrations/20171020203423-create-photo.js:10,27` @ c58493c
  - `AbuseReports.uuid` (index): `migrations/20171025162629-AbuseReport.js:10,23` @ c58493c; ban check in `create.ts:271` (count > 3 bans the uuid)
  - `ContactForms.uuid`: `migrations/20171027176629-ContactForm.js:10` @ c58493c
  - `Comments.uuid`: `migrations/20190124184800-create-comments.js:15` @ c58493c
  - `Watchers.uuid`: `migrations/20191024185500-create-watchers.js:14,32` @ c58493c
  - `Secrets.uuid` **primary key** (login identity + password): `migrations/20211107163000-create-secret.js:4-6` @ c58493c
  - `Friendships.uuid1/uuid2` (both indexed): `migrations/20211120193100-create-firendships.js:9-28` @ c58493c
  - `WaveUsers (waveUuid, uuid)` unique + index: `migrations/20251124000000-create-waves.js:118,126` @ c58493c
  - `WaveBans (waveUuid, uuid)`: `migrations/20260405120004-create-wave-bans.js:17,37` @ c58493c
  - (Chat tables had uuids but were dropped: `migrations/20260401120000-remove-chat-tables.js` @ c58493c; `20211120200500-create-chats.js` is history only)
- **Resolvers/controllers treating uuid as the actor**: `lambda-fns/controllers/` — 58 files match `uuid` (307 lines); beyond capture: friendships (4), waves membership/roles/bans/invites (~25, e.g. `waves/_assertWaveRole.ts`, `waves/_assertNotBanned.ts`, `waves/banUserFromWave.ts`), secrets (`secrets/_assertHasSecret.ts:3` — identity gate: no `Secrets` row ⇒ refused), photos watch/unwatch/delete, comments, abuse/contact reports. All take `uuid` as an unauthenticated client arg wired in `lambda-fns/index.ts` (getArgs blocks, e.g. :305-307) @ c58493c.
- If the uuid stopped being the anchor, everything above loses its identity basis: friendship pairing, wave roles/bans, watchers, Secrets-keyed login, and the abuse ban count — not just capture verification.

## Q6 — History (introducing commits)

- `145ca00` (2026-12-04) "feat(photos): accept an upload only with a capture record its device signed" — introduced the `DeviceSecrets` + `CaptureNonces` migrations, `registerDeviceSecret.ts`, `captureRecord.ts`, all of `create.ts` capture gating, schema `createPhoto` capture args + `registerDeviceSecret`, resolver wiring, and `tests/device-bound-capture.js` (pickaxe: `git log -S registerDeviceSecret` over schema/resolvers/index.ts → only 145ca00; `-S _verifyCapture` over create.ts → only 145ca00).
- Follow-ups: `1a3ec33` (2026-12-04, "bound the forensic hash we accept and echo to logs"), `294b2d3` ("scope idempotent photo reads to the owning device"), `8ce53a7` ("name the relation a nonce conflict really comes from"), `58113b4` (2026-12-05, "apply the formal review's patches to the capture gate" — touched every capture file incl. both migrations), `16b9ce5` (docs for refusal logging in create.ts).

## Searched and found nothing

- No Cognito/IAM/API-key→uuid binding anywhere: `git grep -n 'AuthenticationType|apiKey|IAM' c58493c -- lib/resources/app-sync.ts` shows API-key-only (`apiKeyConfig`, lib/resources/app-sync.ts:19). No `device_id`/`deviceUuid` column besides `DeviceSecrets.uuid`.
- No enforcement of capture verification outside `createPhoto`: `git grep -n 'verifyCaptureHmac|_verifyCapture' c58493c` matches only `create.ts`, `captureRecord.ts`, and the test — e.g. `waves/addPhoto.ts` and `generateUploadUrl.ts` do not verify captures @ c58493c.
- No script or lib/ code populates or backfills `DeviceSecrets`/`CaptureNonces` (`git grep` over `scripts/`, `lib/`): they are written only by the two controllers @ c58493c.
- No FK from `DeviceSecrets`/`CaptureNonces` to `Photos`: the migrations define standalone TEXT-PK tables @ c58493c.