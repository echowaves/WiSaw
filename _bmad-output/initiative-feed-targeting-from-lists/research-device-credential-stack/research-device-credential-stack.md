---
title: 'Codebase research: device credential stack'
type: codebase
ask: |-
  How the per-device signing credential (client-chosen uuid + device-held secret) works across
  the WiSaw app and the WiSaw.cdk backend today — how it is minted, stored, registered, sent,
  verified, tested, and why it has the shape it has — as the factual basis for a launch decision
  about the intermediate device-bound-capture stage. The document records what is there and what
  touches it; it carries no recommendation.
repository: 'WiSaw (./) and WiSaw.cdk (../WiSaw.cdk)'
commit: '7266cfbfaafd76a2e55701518603ea41a4c09a0e (WiSaw); c58493cdc4637945007a6f555f53c9793d2e0b50 (WiSaw.cdk)'
branch: 'feat/device-bound-capture'
status: complete
validation: 'normal'
claims: {"disputed": 2, "verified": 12}
created: '2026-12-05'
updated: '2026-12-05'
---

# Codebase research: device credential stack

## Questions

1. *(how does X work, WiSaw)* How does the app mint, store, register, and use its per-device signing credential through capture, queueing, and upload?

2. *(what touches X, WiSaw)* Which code paths send the device uuid or a signed capture record to the server, which omit them, and what happens on each failure mode (missing secret, unregistered device, identity reset)?

3. *(how is it tested, both)* How are the device-credential and capture-record flows tested today?

4. *(how does X work, WiSaw.cdk)* How does the backend store the device secret, rebuild and verify the capture record, and enforce (or not enforce) it on `createPhoto`?

5. *(what touches X, WiSaw.cdk)* Which resolvers, tables, and migrations depend on the device uuid as key, primary key, or identity — including anything beyond capture verification that would be affected if the uuid stopped being the anchor?

6. *(why is X this way, both, historian)* Why is the device uuid client-chosen and the secret stored as plaintext TEXT, and why was hardware attestation deferred when device-bound capture landed?

Citations carry the repository's short commit: `@ 7266cfbf` is WiSaw, `@ c58493c` is WiSaw.cdk; history cites are `sha "subject"`.

## 1. How the app mints, stores, registers, and uses the credential

**Mint and store.** The secret is 32 random bytes from `Crypto.getRandomBytesAsync`, base64-encoded, written to SecureStore under key `wisaw_device_secret` — src/utils/deviceCredential.js:207-220 (ensureDeviceSecret) @ 7266cfbf. Reads are strictly read-only: getStoredDeviceSecret returns `null` on missing, corrupt, or throwing reads and never mints — src/utils/deviceCredential.js:194-205 (getStoredDeviceSecret) @ 7266cfbf. A stored string is valid only if it base64-decodes to exactly 32 bytes — src/utils/deviceCredential.js:186-192 (isValidSecret) @ 7266cfbf. The only minting entry points are app start and the Secret screen: startup calls `SecretReducer.ensureDeviceCredential()` after the prefs load, logged but non-blocking — app/_layout.tsx:213-220 @ 7266cfbf; the Secret screen calls it in a mount effect — src/screens/Secret/index.js:164-173 @ 7266cfbf. The wrapper toasts on failure and rethrows — src/screens/Secret/reducer.js:180-192 (ensureDeviceCredential) @ 7266cfbf. SecureStore keys live in src/consts.js:36-37 @ 7266cfbf.

**Register.** Registration is lazy, at first upload only: the upload path calls `ensureDeviceSecretRegistered(deviceUuid)` before `generatePhoto` — src/screens/PhotosList/upload/photoUploadService.js:956-963 @ 7266cfbf. The function sends the `registerDeviceSecret(uuid, secret)` mutation, then writes a flag holding `"<uuid>:<sha256(secret) b64>"` (the `registrationMarker`); it returns `false` when the flag already matches — src/utils/deviceCredential.js:262-299 (ensureDeviceSecretRegistered), marker at :260 @ 7266cfbf. Because the fingerprint hashes the *current* secret, a re-minted secret provably mismatches the flag and forces re-registration — src/utils/deviceCredential.js:177-180 (secretFingerprint) @ 7266cfbf.

**Use — queue time (signing).** `queueFileForUpload` signs at queue time: reads the secret read-only (aborts if absent), copies the capture to a durable `pendingUploads/<photoId>.src`, hashes the original bytes (SHA-256, forensic only), makes a `uuidv4()` nonce plus `capturedAt = Date.now()`, and signs `{photoId, nonce, capturedAt, photoHash, type}`; the record rides on the queue entry — src/screens/PhotosList/upload/photoUploadService.js:504-595 (queueFileForUpload), secret read :515-518, hash :543, sign :554, record stored :555,571 @ 7266cfbf. Canonical bytes are `JSON.stringify` with fixed key order — src/utils/deviceCredential.js:142-150 (canonicalRecordBytes) @ 7266cfbf; HMAC-SHA256 is hand-rolled RFC 2104 over the `expo-crypto` digest — src/utils/deviceCredential.js:114-136 (hmacSha256), :153-157 (signCaptureRecord) @ 7266cfbf. The enqueue chain is `useCameraCapture.takePhoto` → `UploadContext.enqueueCapture` → `usePhotoUploader.enqueueCapture` → `queueFileForUpload` — src/hooks/useCameraCapture.js:85-92, src/screens/PhotosList/upload/usePhotoUploader.js:315-339, :95-133 (processQueue) @ 7266cfbf.

**Use — upload time (local verify, then present).** `generatePhoto` refuses to create a photo without a complete signed record or with a mismatched `photoId` — src/screens/PhotosList/upload/photoUploadService.js:720-741 @ 7266cfbf. It re-reads the current secret and re-verifies the record's HMAC locally; failure throws with code `STALE_CAPTURE_RECORD` — photoUploadService.js:743-768, verifier at src/utils/deviceCredential.js:160-172 (verifyCaptureRecord) @ 7266cfbf. The `createPhoto` mutation then presents `captureNonce`, `captureCapturedAt`, `capturePhotoHash`, `captureHmac` — photoUploadService.js:754-763, 776-820 @ 7266cfbf. Record-less items are marked `unrecoverable: 'missing-capture-record'` and stale ones `unrecoverable: 'stale-capture-record'` before any network call — photoUploadService.js:927-953, :1003-1011 @ 7266cfbf.

**Checks that reject or throw.**

- `base64ToBytes` throws on non-string or invalid base64 — deviceCredential.js:46-52 @ 7266cfbf.
- `ensureDeviceSecretRegistered` throws on missing uuid (:263-265) or absent secret (:266-269) — upload aborts rather than minting inside upload.
- `verifyCaptureRecord` returns false on any missing argument or thrown error — deviceCredential.js:160-172 @ 7266cfbf.
- `queueFileForUpload` throws `"Device credential unavailable — cannot sign the capture…"` with no stored secret (:516-518); on any sign/queue failure it deletes the durable `.src` copy and rethrows so no unverifiable entry persists (:577-587) @ 7266cfbf.
- `generatePhoto` throws on missing photoId, blank uuid, incomplete record, record/photoId mismatch, unreadable secret, or stale record — photoUploadService.js:722-768 @ 7266cfbf.

**Not found.** No minting call inside the upload path (upload only reads via `getStoredDeviceSecret`, by design — deviceCredential.js:182-185 @ 7266cfbf); no client-side nonce-replay storage; no secret rotation, expiry, or keychain fallback; nothing else reads the secret key besides `deviceCredential.js` and the flag delete in `Secret/reducer.js:125`.

## 2. Which code paths send the uuid or the signed record; failure modes

**Senders of the signed capture record — exactly one.** The `createPhoto` mutation in `generatePhoto` is the sole sender of `captureNonce`/`captureCapturedAt`/`capturePhotoHash`/`captureHmac` — src/screens/PhotosList/upload/photoUploadService.js:772-827 @ 7266cfbf. The record itself is minted at queue time and never inside the upload step — photoUploadService.js:504-595 @ 7266cfbf.

**Senders of the device secret — exactly one.** `registerDeviceSecret(uuid, secret)` — src/utils/deviceCredential.js:284-293 @ 7266cfbf, invoked lazily from exactly one production call site, photoUploadService.js:960.

**Bare-uuid senders (identity variable only, no secret, no signature).** The uuid travels as a plain GraphQL variable across the app: `src/screens/Waves/reducer.js` (20 operations — listWaves :12, createWave :61, getWave :94, updateWave :139, deleteWave :172, addPhotoToWave :192, removePhotoFromWave :213, autoGroupPhotosIntoWaves :240, mergeWaves :280, getUngroupedPhotosCount :305, getWavesCount :323, getWatchedCount :341, feedForUngrouped :358, joinOpenWave :418, joinWaveByInvite :437, createWaveInvite :460, revokeWaveInvite :486, listWaveInvites :503, listWaveMembers :533, assignFacilitator :555) @ 7266cfbf; `src/components/Photo/reducer.js` (7 sites — watchPhoto :45, unwatchPhoto :73, createAbuseReport :101, deletePhoto :128, createComment :172, getPhotoDetails :217, deleteComment :287) @ 7266cfbf; `src/screens/FriendsList/friends_helper.js:132,220`, `src/screens/FriendsList/reducer.js:48`, `src/screens/Secret/reducer.js:41,79` (uuid plus the user's nick-name secret — a different credential), `src/screens/Feedback/index.js:99`, and inside photoUploadService.js (getPhotoById :41-59, addPhotoToWave :1055-1063) @ 7266cfbf. `src/screens/ModalInputText/index.js:144-149` and `src/screens/PhotosList/index.js:256,496` pass the uuid through props/route params, not to the network. One locator claim was refuted during analysis: `src/utils/photoListHelpers.js` contains zero occurrences of "uuid" at 7266cfbf.

**Failure modes.**

- Missing secret at queue: throw before any copy or persist — photoUploadService.js:515-517 @ 7266cfbf; capture stays retryable.
- Sign failure: best-effort delete of the durable `.src` copy, then rethrow — photoUploadService.js:577-586 @ 7266cfbf.
- Missing record at upload: pre-check marks the item `unrecoverable: 'missing-capture-record'` and skips — photoUploadService.js:929-953 @ 7266cfbf.
- Missing secret at upload: untagged throw; the item stays queued, deliberately not classified stale — photoUploadService.js:750-752 @ 7266cfbf.
- Stale record: `STALE_CAPTURE_RECORD` → `unrecoverable: 'stale-capture-record'`, skipped rather than looping — photoUploadService.js:764-767, :1005-1011 @ 7266cfbf.
- Unregistered device: the server's refusal message clears the local flag via `clearDeviceSecretRegistration` so the next pass re-registers; the item is deliberately *not* unrecoverable — photoUploadService.js:1026-1029, src/utils/deviceCredential.js:229-237 @ 7266cfbf.
- Registration mutation rejected: toast shown, item stays queued, flag unset — photoUploadService.js:999-1031, deviceCredential.js @ 7266cfbf.
- Identity reset: `resetSecret` deletes uuid, nickname, and the registration flag but **keeps the device secret**, then mints a fresh uuid; the uuid-bound marker forces re-registration of the kept secret — src/screens/Secret/reducer.js:117-136, :149-174 (getUUID) @ 7266cfbf. The reset emits an identity change that screens subscribe to — src/events/identityChangeBus.js:15-23 @ 7266cfbf.
- Queue gating during identity churn: with no uuid hydrated, a queue pass returns silently and re-fires on identity change — src/screens/PhotosList/upload/usePhotoUploader.js:63-73, :113-121 @ 7266cfbf.

**Not found.** No capture-record fields or device secret anywhere outside `photoUploadService.js` and `deviceCredential.js`; no signing in the Waves, Photo, FriendsList, Feedback, or Secret reducers; no retry specific to registration failures beyond the queue-loop re-pass; no path deletes a queue item on an untagged credential error (photoUploadService.js:1080-1083 forbids it) @ 7266cfbf.

## 3. How the flows are tested today

**WiSaw runner.** No `test` script and no jest config — jest 30.5.2 is declared in package.json:117 with no jest key, so tests run via `npx jest --watchman=false` and default `testMatch` — @ 7266cfbf.

**WiSaw coverage.** `src/utils/__tests__/deviceCredential.test.js` (21 tests) pins the byte contract — base64 RFC 4648 (:66), canonical bytes (:87), HMAC RFC 4231 cases 1–2 and a long key (:96-108), sign/verify roundtrip and tampering (:117-131), mint-once/reuse/corrupt-as-missing (:139-169), registration semantics including re-register on uuid change and flag-unset on failure (:187-234) @ 7266cfbf. `src/screens/PhotosList/upload/__tests__/captureRecord.test.js` (15 tests) covers the queue-time flow end to end in mocks: signed-at-queue verifies (:169), enqueue aborts without a secret (:209), offline queue preserves signed bytes (:225), one registration per device (:247), signing failure deletes the durable copy (:267), upload aborts on missing record (:287), stale vs unreadable-secret classification (:353-372), server anchor-missing clears the flag but other refusals do not (:422, :445) @ 7266cfbf. Adjacent: photoUploadService.test.js (8), usePhotoUploader.test.js (14), queueWriteLock.test.js (3) @ 7266cfbf.

**WiSaw gaps.** `resetSecret` and the identity-change bus appear in zero test files — the Secret screen has no `__tests__` at all; `secretFingerprint` and `clearDeviceSecretRegistration` have no direct tests @ 7266cfbf.

**WiSaw.cdk runner.** `npm test` runs mocha over `./tests/*.js` with ts-node transpilation inside the test file — package.json:8, tests/device-bound-capture.js:13 @ c58493c. It is controller-level and offline: `stubPsql` patches `psql.query` to answer by regex and record every statement so "writes nothing" is provable — tests/device-bound-capture.js:243, :232 @ c58493c. It is not end-to-end against a live database or deployed stack.

**WiSaw.cdk coverage.** The file pins the cross-repo byte contract by hand-transcribing the app's canonical form against `captureRecord.ts` (:147-167, RFC 4231 case 2 at :184, tamper/wrong-secret at :193, hash bounds :215-224) @ c58493c; `createPhoto` gating gets ~25 cases — atomic photo+nonce insert (:288), unregistered device / unusable secret / tampered record refuse with no write (:308-326), nonce replay including concurrent unique-violation classification (:343-402), banned device (:453-460), case-folded anchor (:515), verification ordered before abuse-read/geocode (:552), secret/hmac never logged (:589) @ c58493c; `registerDeviceSecret` is covered at controller level — upsert returning uuid-only (:622), case-folded anchor (:634), malformed input rejected before any DB call (:641) @ c58493c. Schema and resolver wiring are asserted as static text over `schema.graphql`/`index.ts`/`resolvers.ts` (:681-727), not executed.

**WiSaw.cdk gaps.** No live-Postgres or deployed-AppSync run; resolver dispatch itself is only asserted registered (:710); no other test file in the repo touches the flow @ c58493c.

## 4. How the backend stores, verifies, and enforces the capture record

**Storage.** `registerDeviceSecret` upserts into `DeviceSecrets` keyed by lowercased uuid (`ON CONFLICT (uuid) DO UPDATE` replaces secret and createdAt); it returns `{ uuid }` only and never logs the secret — lambda-fns/controllers/devices/registerDeviceSecret.ts:13-44 @ c58493c. It rejects a non-UUID uuid (:14) and a secret that is not strict base64 of exactly 32 bytes (:19-21). The table is `uuid` TEXT primary key, `secret` TEXT, `createdAt` BIGINT epoch ms — migrations/20261204120000-create-device-secrets.js:18-32 @ c58493c — plaintext, with no encryption-at-rest or KMS wrapping in code; its `down` documents the rollback hazard of dropping the only copy of every anchor (:37-48).

**Rebuild and verify.** Canonical bytes are `JSON.stringify({ photoId, nonce, capturedAt, photoHash, type })` with fixed key order — lambda-fns/utilities/captureRecord.ts:44-47 (canonicalCaptureBytes) @ c58493c. `decodeDeviceSecret` requires strict base64 of exactly 32 bytes (:75-80); `verifyCaptureHmac` recomputes HMAC-SHA256 over the canonical UTF-8 bytes and compares with `timingSafeEqual`, returning false rather than throwing on mismatch (:87-96); `buildCaptureRecord` returns null for a bad nonce pattern (:112), non-integer or out-of-range `capturedAt` (:113-114), or a `photoHash` outside 32–64 decoded bytes (:115-119) @ c58493c.

**Enforcement on createPhoto.** `_lookupDeviceSecret` selects from `DeviceSecrets` and throws `'Stored device secret is not a valid key'` for an undecodable stored secret — distinct from the unregistered miss — lambda-fns/controllers/photos/create.ts:65-77 @ c58493c. `_verifyCapture` runs lookup → `buildCaptureRecord` → `verifyCaptureHmac` in that order, throwing `Unregistered device…`, `Malformed capture record`, or `Capture signature mismatch` respectively — create.ts:84-102 @ c58493c. The four capture arguments are non-null in the schema (`captureNonce: String!` etc.), so AppSync rejects calls lacking them before the resolver runs — graphql/schema.graphql:399-409 @ c58493c. `_createVerified` makes enforcement unconditional: `assertValidUuid` on photoId and uuid, then `_verifyCapture` before any write — create.ts:247-263 @ c58493c. Nonce replay is gated by the unique primary key on `CaptureNonces.nonce` with photo and nonce inserted as data-modifying CTEs in one statement — create.ts:104-130, :155-199, migrations/20261204120001-create-capture-nonces.js:17-20 @ c58493c. The abuse-ban check (more than 3 AbuseReports for the uuid) runs *after* HMAC verification — create.ts:270-292 @ c58493c. Refusal logging records reason text only, never the secret or HMAC — create.ts:218-244 @ c58493c. Anchor lookup case-folds the uuid while the Photos row keeps the client's original case — create.ts:262-263, :310 @ c58493c.

**Not enforced / not found.** `capturedAt` is range-validated but never compared against server time — there is no freshness window; no secret expiry or device revocation; no encryption of `secret` at rest; no per-mutation auth (the whole AppSync API authorizes by API key — lib/resources/app-sync.ts:16-23); no prune job for `CaptureNonces` in this commit — the index exists for a follow-up (migration …0001:30-31) @ c58493c.

## 5. What depends on the device uuid beyond capture verification

**Capture-related (the anchor itself).** `DeviceSecrets.uuid` TEXT primary key — migrations/20261204120000-create-device-secrets.js:18-32 @ c58493c; written by registerDeviceSecret.ts:13-43; read by the anchor lookup in create.ts:67. `CaptureNonces` has no uuid column — it is uuid-anchored only indirectly, through the secret that verified the record — migrations/20261204120001-create-capture-nonces.js:17-31 @ c58493c. `Photos.uuid` is indexed (not PK) and doubles as uploader attribution and the abuse-ban/idempotency key — migrations/20171020203423-create-photo.js:10-13,27, create.ts:257, :275-276, :283 @ c58493c; a separate `photoUuid` public-id column was added later — migrations/20250718120000-add-photo-uuid-columns.js:5-10 @ c58493c.

**Not capture-related — the uuid is the account identity everywhere else.** `Secrets.uuid` is the account primary key (login identity, nickName unique) — migrations/20211107163000-create-secret.js:4-8, controllers/secrets/register.ts:49-79, update.ts:30-53; the wave-action gate `_assertHasSecret` rejects uuids with no Secrets row — controllers/waves/_assertHasSecret.ts:3-11 @ c58493c. `WaveUsers` carries `(waveUuid, uuid)` composite-PK membership and role — migrations/20251124000000-create-waves.js:101-126, 20260405120000-add-wave-roles.js:5; the GraphQL schema exposes that table as the `WaveMember` type with a `uuid` field — graphql/schema.graphql:166-171 @ c58493c; `WaveBans` keys bans by `(waveUuid, uuid)` — migrations/20260405120004-create-wave-bans.js:17-37 @ c58493c. `Friendships.uuid1/uuid2` are the two parties' identities — migrations/20211120193100-create-firendships.js:9-14,27-28; the pair join and photo-count partition run on uuid — friendships/getFriendshipsList.ts:16-19,43-56 @ c58493c. Watchers, Comments, AbuseReports, ContactForms, and `Waves.createdBy`/`WavePhotos.createdBy` all store the uuid as actor or author — see the per-table citations in digests/analyzer-q5.md @ c58493c.

**Wire surface.** The GraphQL schema exposes 57 `uuid: String!` fields across types and args (@ c58493c); 53 controllers call `assertValidUuid` at entry (lambda-fns/utilities/assertValidUuid.ts); roughly 20 wave resolvers sit behind `_assertWaveRole`/`_assertNotBanned`/`_getWaveRole`/`_assertHasSecret` guards keyed by uuid (lambda-fns/index.ts:205-383 resolver block). Auth is API-key only — lib/resources/app-sync.ts:16-23 — so every one of these uuids is client-claimed.

**The answer in one sentence:** if the uuid stopped being the anchor for capture, capture would lose one lookup; if the uuid stopped being identity at all, friendships, wave membership/roles/bans, Secrets-keyed login, watchers, comments, reports, per-user feeds, and the abuse-ban count would all lose their basis — the capture stack is the smallest uuid-dependent surface in the system.

## 6. Why the design is this way (history)

**The client-chosen uuid predates the capture gate by ~8 years.** The app minted a local uuid as a per-install placeholder in 868560b9 "wiring placeholders for uuid" (2018-12-10, WiSaw), with no server-side account identity existing — that origin is ~8 years before the 2026 gate. The backend adopted the client-sent uuid on Photos in dae3543 "migrations and envs" (2021-02-16), ~5 years before the gate; a 9813eb5 "added migration" (2021-11-07) created the Secrets table keyed by nickName/secret and is weaker evidence of uuid-as-device-identity than the Photos adoption (verifier note). The capture gate did not invent it and did not promote it: 145ca00 "feat(photos): accept an upload only with a capture record its device signed" (2026-12-04) states in its message that "the client-claimed uuid stays an idempotency key and earns no trust", asserted in code at lambda-fns/utilities/captureRecord.ts:7 and src/utils/deviceCredential.js:9. The last touch case-folded the anchor so casing drift cannot strand a device — 58113b4 "fix(capture): apply the formal review's patches to the capture gate" (2026-12-05).

**The TEXT primary key is a recorded departure; the plaintext secret is an unrecorded necessity.** The migration header explicitly records the TEXT-vs-UUID departure ("an opaque client-generated device id") — migrations/20261204120000-create-device-secrets.js:10-13 @ 145ca00 — and the project's migration instructions carry a matching documented exception (.github/instructions/db-migrations.instructions.md:32-34). No commit or comment states the plaintext secret as a decided trade-off. The history shows the contrast by omission: the 2021 Secrets flow hashes its secrets because they are equality-compared (controllers/secrets/register.ts:79 `_hash`), while DeviceSecrets must hold the raw bytes because the server recomputes the HMAC over canonical bytes — a one-way hash cannot serve as an HMAC key. This is inference from the design, not a recorded rationale. The rollback hazard is deliberately recorded rather than hidden (migration :40-47, expanded by 58113b4).

**Attestation was deferred by stated decision.** The app half named the shipped approach "Option A" on arrival — 445ea055 "feat: device-bound photo capture (Option A)" (2026-12-04). The label "Option B" appears nowhere in tracked code in either repo; its only in-repo trail is 145ca00's message body — "nonce retention, device revocation and Option B attestation are filed as deferred work" — making the deferral a deliberate scope line at the moment the gate landed, and 58113b4 kept refusal-reason logging because the recorded Option B trigger "depends on being able to see" it (`_logOutcome`, create.ts:199-212 @ 58113b4 — verifier-corrected anchor; the trigger record itself lives in an excluded backlog file). A same-day commit — 584b263 "docs(bmad): record what the capture gate does not reach" (2026-12-04) — records that surrounding gate gaps were deferred by decision because "each gap needs an app-side signing change or a decision… so a backend-only 'fix' would have been cosmetic"; it does not itself name Option B (verifier note).

**No ADR exists for any of this.** WiSaw.cdk's `docs/decisions/` holds one unrelated entry (`adr-seo-sidecars-in-media-bucket.md`); WiSaw has no decisions folder. The two open PRs (WiSaw.cdk #19, WiSaw #65, "Feat/device bound capture") have empty bodies — all rationale lives in commit messages and code comments.

## Where the answers meet

**The canonical-bytes contract** is rebuilt independently on both sides and pinned by tests on both sides: the app's `canonicalRecordBytes` + hand-rolled `hmacSha256` (Q1 — src/utils/deviceCredential.js:114-157 @ 7266cfbf) and the backend's `canonicalCaptureBytes` + `verifyCaptureHmac` (Q4 — lambda-fns/utilities/captureRecord.ts:44-96 @ c58493c) must agree byte for byte; the WiSaw.cdk gate test hand-transcribes the app's form to pin it (Q3 — tests/device-bound-capture.js:60-80, :147-167 @ c58493c), and the app-side unit test pins the same bytes (Q3 — deviceCredential.test.js:87, :96-108 @ 7266cfbf). A change to the record shape must land in both repos plus both test suites.

**The registration-flag lifecycle** is shared between Q1 and Q2: `registrationMarker` = `uuid:fingerprint` (Q1 — deviceCredential.js:260 @ 7266cfbf) is what makes identity reset (Q2 — Secret/reducer.js:117-136 @ 7266cfbf) and the server's "unregistered device" refusal (Q2 — photoUploadService.js:1026-1029 @ 7266cfbf) converge on exactly one re-registration.

**The uuid-as-idempotency-key role** meets across Q4 and Q5: `create.ts` uses the same uuid for the anchor lookup (case-folded), the Photos row attribution, the nonce-replay ownership check, and the abuse-ban count (Q4 — create.ts:257-283 @ c58493c; Q5 — analyzer-q5.md @ c58493c), while the code comments in both repos declare the uuid earns no trust (captureRecord.ts:6-7; deviceCredential.js:9).

## Open questions

None — all six questions completed within budget. One factual boundary worth noting for the next ask: the deferral decisions (Q6) point at backlog records inside `_bmad-output/`, which this run excluded as intent-bearing; a follow-up asking "what exactly was filed as deferred work, and has any of it been touched since" would read those files directly.

## Prior documents

In `_bmad-output/initiative-feed-targeting-from-lists/` (this run's folder's parent): `plan-device-bound-photo-capture.md`, `plan-device-bound-photo-capture-backend-prompt.md`, `device-bound-capture-retrospective.md`, `walkthrough-device-bound-capture/`, `walkthrough-device-bound-capture-fullstack/`, `brainstorm-real-device-only-backend-requests/` (session artifact only). This ask follows none of them up; they were not read (excluded as intent-bearing). In WiSaw.cdk: `docs/decisions/adr-seo-sidecars-in-media-bucket.md` (unrelated topic). No ADR covers the device-credential design.

## Decisions found

One decision in the history meets the bar (hard to reverse in practice — installed devices carry the anchor; surprising without context — the uuid looks like identity but is deliberately not; a real trade-off — software anchor chosen over hardware attestation with the trigger recorded):

- **Ship device-bound capture on a device-held software secret, deferring hardware attestation ("Option B"), with the deferral trigger recorded in refusal logging.** Introduced by 445ea055 "feat: device-bound photo capture (Option A)" (WiSaw, 2026-12-04) and 145ca00 "feat(photos): accept an upload only with a capture record its device signed" (WiSaw.cdk, 2026-12-04); hardened by 58113b4 (2026-12-05) and 2c5e9c9c (2026-12-05). Evidence: 145ca00's message body files "Option B attestation… as deferred work"; create.ts:199-212 (`_logOutcome`) @ 58113b4 keeps refusal-reason logging because the recorded Option B trigger "depends on being able to see" it; 584b263 records that the surrounding gaps need decisions, not patches. No ADR covers it; proposed path: `../WiSaw.cdk/docs/decisions/adr-device-bound-capture-software-anchor.md` (the anchor's trust model lives server-side).

*Awaiting the user's answer on this proposal before the record is written.*