---
title: 'Device-bound photo capture (Option A)'
type: 'feature' # feature | bugfix | refactor | chore
ticket: '' # the entry id from the ticket tree, or the story file's stem when the entry has no id; empty outside it
created: '2026-12-03'
status: 'done' # draft | ready-for-dev | in-progress | in-review | built | done | blocked | dropped
baseline_revision: 'ef0a1b74a947a93dd9bab8666f0bdb909ba4bb31' # the commit the work starts from, set before any code change
route: 'full' # oneshot | full — set by step-02
route_source: 'auto' # pinned | auto — set with route by step-02
risk: 'medium' # low | medium | high — set by step-02; a CI process can read it to decide how much review the change gets
review: 'quick' # none | quick | thorough — set by step-04
review_source: 'pinned' # pinned | auto — set with review by step-04
lenses_ran: [quick] # ids of the lenses launched, set by step-04
review_loop_iteration: 0 # incremented by step-04 before each review loopback
context: [] # optional: `{project-root}/`-prefixed paths the implementation agent should load: companions the ticket names that this work needs, and project-wide standards. Keep short — only what isn't already distilled into the plan body.
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Photos can be posted by anyone who can evoke the `createPhoto` mutation — the only "identity" is a client-claimed `uuid` (the device id) plus a shared API key, so a spoofer can fabricate photos and fake authorship in the feed.

**Approach:** Option A — app-bound device credential. The app mints a high-entropy device secret in SecureStore on first launch and signs a canonical capture record (fresh nonce, capturedAt, content hash, photoId) at take-photo time; the offline queue carries that signed record; the upload presents it, and the backend verifies it before creating the photo. No username/password is introduced — the device credential IS the identity; unauthenticated posting stays a feature, the capture-time signature is what makes "same device" provable. Backend verification lands as a copy-paste-ready prompt in `../WiSaw.cdk` — never edited directly.

## Boundaries & Constraints

**Always:**
- No account/login machinery. Unauthenticated posting remains the model.
- The app must never edit `../WiSaw.cdk` (the backend) — backend work is emitted as a copy-paste-ready prompt; the plan's verification is one in the app, the other on the backend once the prompt is applied.
- Capture-time signing: the signed record is minted inside the queue-file flow (where the photo file exists), not later.
- Signed record rides in the offline queue — the capture-to-upload window must survive the queue, not be lost in a replay.
- Credential in expo-secure-store alongside the existing `wisaw_device_uuid` — never in AsyncStorage, never in git, never in env, never in a shared constant.
- Legacy compatibility: the `uuid` device id and all existing mutation args are unchanged — old photos, `getPhotoById`, and the existing queue/upload pipeline keep their contract.
- Backend never trusts the client-sent `uuid` as proof of identity — it trusts the verified hmac.
- Small, surgical diffs to the existing files; no refactor of the upload pipeline.

**Never:**
- Do not perform hardware attestation (Apple App Attest / Google Play Integrity) in this slice — that is Option B, out of scope.
- Do not redesign the offline queue, the capture hook, or `getPhotoById`.
- Do not add new runtime dependencies beyond what's already installed (`expo-crypto`, `expo-secure-store`).
- Do not mark the device as authenticated on the backend until the signature is verified.


## Decisions (from pre-approval questions)

- **Freshness window:** nonce-never-seen only — no time bound. Replay defense is "never seen before" + the secret; a stale-but-valid record is still a same-device record. Rationale: the offline queue legitimately holds photos across hours — a freshness bound would fail them.
- **Registration flow:** app registers the device secret lazily at the first upload (not at startup/Secret-initialization). Rationale: one network call exactly when it's needed; the first upload also carries the record for verification.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| HAPPY_PATH: capture→upload | Photo taken, queued, uploaded | Queue item carries the signed capture record; mutation includes the record; server creates the photo row | No error expected |
| OFFLINE_WINDOW: capture then upload later | Photo captured offline (no network), queued | Record survives unchanged in the queue item; uploaded when online; server verifies hmac | No error expected; nonce-never-seen is the core replay defense |
| MISSING_SECRET: device secret corrupt or never generated | Capture time | Capture aborts with a clear user-facing error; no queue item is written; photo is not lost silently (current retry path is used) | Do not create an unverifiable photo; never mint the secret silently inside the upload step |
| EXISTING_PHOTO: photo active in backend (idempotent path) | Upload called for a photo that the backend already has | Skip upload entirely, remove from queue, return the existing photo — behavior unchanged | No behavior change |
| SERVER_VERIFY_FAIL: hmac / nonce already seen | Upload called | No photo row is created server-side; client surfaces the upload error; item stays queued or is classified by existing error handling | Do not retry indefinitely; the user must be told what failed |

</frozen-after-approval>

## Code Map

- `src/hooks/useCameraCapture.js` -- capture flow: `takePhoto` (line ~33) launches the camera (`ImagePicker.launchCameraAsync`, images, `exif: true`), saves via expo-media-library, builds `captureArgs { cameraImgUrl, type, location: { coords }, waveUuid }`, calls `enqueueCapture`. Do not restructure.
- `src/screens/PhotosList/upload/usePhotoUploader.js` -- `enqueueCapture` (line ~315): calls `queueFileForUpload`, `syncQueueFromStorage`, then `processQueue()` if online. The queue entry point — keep the shape of `enqueueCapture` unchanged.
- `src/screens/PhotosList/upload/photoUploadService.js` -- the upload pipeline, keyed off `photoId` (never `localImageName`): `queueFileForUpload` (line ~503) mints `photoId = uuidv4()` (line ~506), copies the camera file into `PENDING_UPLOADS_FOLDER` as `<photoId>.src` (stable path), builds the queue item shape (line ~528), calls `addToQueue`. `generatePhoto` (line ~672) -- the `createPhoto` mutation (uuid is a client-claimed device identity today). `uploadItem` (line ~635) -- three-state photo detection (active/inactive/missing) then createPhoto. `processCompleteUpload` (line ~729). Do not change queue mechanics; extend only the queue item shape and the mutation args.
- `src/screens/Secret/reducer.js` -- `getUUID()` (line ~148): mints `uuidv4`, stores in SecureStore under `UUID_KEY` (`wisaw_device_uuid`); `storeUUID`, `resetSecret`, `updateSecret`. Reuse the mint/store pattern; the device secret lives beside this uuid, not inside it.
- `src/consts.js` -- `UUID_KEY` (line 30), `gqlClient` (Apollo client), `PENDING_UPLOADS_FOLDER` (line 84), `PENDING_UPLOADS_KEY` (line 87). Add the new device-secret key constant beside `UUID_KEY`.
- `src/contexts/UploadContext.js` -- `enqueueCapture` is provided via context to the capture hooks. No changes needed.
- Backend `../WiSaw.cdk` (READ-ONLY; never edited, emitted as a prompt): `graphql/schema.graphql` -- `createPhoto(photoId, uuid, lat, lon, video): Photo!` (~line 387); `Photo` type (~line 18): no device/attestation fields today. `lambda-fns/controllers/photos/create.ts` -- `main(photoId, uuid, lat, lon, video)`: asserts valid uuids, abuse check by `uuid`, geocode, insert. Required changes: `createPhoto` gains the capture record (nonce, capturedAt, photoHash, hmac) plus a `registerDeviceSecret(uuid, secret)` mutation for first-launch registration; a `device_secrets` table (uuid → secret, createdAt) and a `capture_nonces` table (nonce PK, createdAt); the controller verifies hmac against the stored secret, checks nonce-never-seen, and inserts atomically (photo row + nonce in one transaction).
- `src/utils/isValidLocation.js` -- existing utils helper pattern (create `deviceCredential.js` beside it).
- Tests: `src/screens/PhotosList/upload/__tests__/photoUploadService.test.js`, `usePhotoUploader.test.js`, `queueWriteLock.test.js` -- existing harness, extended where natural.
- `expo-crypto` (in `package.json`) -- `getRandomBytesAsync`, `digestStringAsync` (SHA256 string digest), `digest(algorithm, data)`. No HMAC, no asymmetric signing — signing is hand-rolled HMAC-SHA256 from `digest` with the standard ipad/opad construction, using the device secret as the key.



## Tasks & Acceptance

**Execution:**
- [ ] `src/utils/deviceCredential.js` -- CREATE -- Generate/ensure the per-device secret (`wisaw_device_secret` in SecureStore, 32 random bytes, base64); build the canonical capture record; compute hand-rolled HMAC-SHA256 (ipad/opad construction with `expo-crypto`); sign the record; verify roundtrip helpers so both client and (future) tests can re-verify. Never mint inside the upload step.
- [ ] `src/consts.js` -- MODIFY -- Add `DEVICE_SECRET_KEY = 'wisaw_device_secret'` beside `UUID_KEY`. Keep everything else unchanged.
- [ ] `src/screens/Secret/reducer.js` -- MODIFY -- Add `ensureDeviceCredential()` alongside the existing uuid mint/store pattern; call it where the app starts/Secret path initializes (lazily, never silently). Register the device secret lazily at the first upload — see the frozen-block decisions.
- [ ] `src/screens/PhotosList/upload/photoUploadService.js` -- MODIFY -- `queueFileForUpload`: at queue time, mint `nonce` (uuidv4) + `capturedAt` (Date.now); hash the photo file via expo-crypto; build the canonical record (`photoId`, `nonce`, `capturedAt`, `photoHash`, `type`); sign it with the device secret; attach `captureRecord: { photoId, nonce, capturedAt, photoHash, hmac }` to the queue item. `generatePhoto`: send the record as mutation args (`captureNonce`, `captureCapturedAt`, `capturePhotoHash`, `captureHmac`). Missing record at upload = abort, never silently fall back to the un-verifiable path.
- [ ] `src/screens/PhotosList/upload/usePhotoUploader.js` -- REVIEW-ONLY -- threading confirmed unchanged; `enqueueCapture` keeps its signature.
- [ ] `src/hooks/useCameraCapture.js` -- NO CHANGE -- capture args unchanged.
- [ ] `src/screens/PhotosList/upload/__tests__/` -- EXTEND -- new `captureRecord.test.js` (record minted at queue time; record survives the offline-queue window; missing record aborts upload); `photoUploadService.test.js`/`usePhotoUploader.test.js` extended where the record needs to be present in the queue-item shape. None of the existing tests are weakened.
- [ ] Backend prompt -- EMIT -- A copy-paste-ready prompt for `../WiSaw.cdk` covering: (1) `createPhoto` capture-record args + `registerDeviceSecret(uuid, secret)` mutation; (2) `device_secrets` and `capture_nonces` migrations; (3) controller verification (hmac against stored secret, nonce-never-seen, atomic insert, no photo row on failure); (4) the backend never trusts the client-claimed `uuid` as identity. Not executed in this repo.

**Acceptance Criteria:**
- Given a first launch, when the app initializes secrets, then a 32-byte device secret is generated, stored in SecureStore (`wisaw_device_secret`), and never re-minted silently inside an upload.
- Given a photo is captured, when `enqueueCapture` runs, then the queue item carries the signed capture record (nonce, capturedAt, photoHash, hmac) and the photo bytes at a durable path — no partial state.
- Given a captured photo waits in the offline queue, when it uploads after reconnect, then the signed record is preserved byte-for-byte and the mutation includes it.
- Given the server verifies the hmac and nonce-never, when a photo is created, then the photo row is inserted atomically with the nonce record — the backend never accepts a photo without a verified record.
- Given a missing secret at capture time, when the capture runs, then the enqueue aborts and the user sees an error — no unverifiable photo exists.
- Given an already-active photo (idempotent path), when the upload runs, then the existing behavior is unchanged.

## Implementation Notes

<!-- Agent-owned. Append-only during implementation. Leave empty at planning time. -->

- 2026-12-03 (implementation): canonical form = `JSON.stringify({ photoId, nonce, capturedAt, photoHash, type })` — insertion-ordered keys, no whitespace; hmac = hand-rolled HMAC-SHA256 (ipad/opad, key hashed if > 64 bytes, zero-padded to 64) with the device secret as key, base64-encoded. photoHash = base64(SHA256(file bytes)). Secret = 32 random bytes (base64), SecureStore `wisaw_device_secret`; registration tracked by a SecureStore flag `wisaw_device_secret_registered`, cleared on secret re-mint and on uuid rotation (resetSecret) so the backend re-learns the secret for the fresh identity.
- The `type` in the canonical record is derived server-side from the `video` boolean ('video' | 'image'); the mutation carries the record as captureNonce/captureCapturedAt/capturePhotoHash/captureHmac (numeric capturedAt, Int). The app never re-verifies the record itself — the backend does.

## Plan Change Log

<!-- Append-only. Populated by step-04 during review loops. -->
- 2026-12-04 | provenance | Backend half of this plan was applied via [plan-device-bound-photo-capture-backend-prompt.md](./plan-device-bound-photo-capture-backend-prompt.md) → WiSaw.cdk commit `145ca00`; cross-repo contract (canonical bytes, HMAC, type folding) verified by integration test. Walkthrough review also produced F7 fix (`641ae1df`, stale-record classification) and a comment correction (`2b63ea6d`).
- 2026-12-04 | walkthrough F7 | `generatePhoto` now verifies the capture record against the CURRENT device secret before presenting it (rebuilding `type` from the `video` boolean like the backend). A mismatch throws with `code: 'STALE_CAPTURE_RECORD'`, and `processCompleteUpload` classifies such items `unrecoverable: 'stale-capture-record'` — a record signed with a superseded secret (e.g. after a corrupt-store re-mint — identity resets keep the secret) can never verify, so keeping it queued deadlocked queue[0] in backoff forever. Missing/unreadable secret stays untagged (item remains queued). Found during bmad-walkthrough Block 5; fixes + tests added beyond original plan scope.
- 2026-12-05 | walkthrough F8 (fullstack re-review) | `queueFileForUpload` now signs `type` normalized to the derivation both verifiers rebuild (`type === 'video' ? 'video' : 'image'`) instead of the raw picker asset type. `type` is not stored on the queue entry, so it is re-derived at verify time in this app and in the backend's `captureRecord.ts`; the expo-image-picker asset type is wider than that (`'livePhoto' | 'pairedVideo' | null`, the last documented as reachable from some Android ContentProviders), and signing one of those produced bytes neither verifier can reproduce — an unverifiable capture surfaced as `STALE_CAPTURE_RECORD`, i.e. blamed on a superseded secret that was not the cause. Backend half of this was already an accepted boundary in the WiSaw.cdk ticket ("pinning it belongs on the app side"); this is that pin. New test in `captureRecord.test.js` fails without the change. Found by a second opinion during bmad-walkthrough (fullstack) Block 3.
- 2026-12-05 | walkthrough F9 (fullstack re-review) | `initPendingUploads` now sweeps orphaned `<photoId>.src` durable copies at startup: it lists the pending-uploads folder and deletes any `*.src` whose name no queue entry's `originalCameraUrl` claims. This closes the deferral the 2026-12-04 walkthrough recorded as F4 — a crash or a failed `addToQueue` between the copy and the persist left a file nothing would ever reference, and signing widened that window. `initPendingUploads` previously only warned about queue entries whose file went MISSING, never the reverse. The sweep is wrapped so a listing failure cannot stop startup. Two tests in `captureRecord.test.js`.
- 2026-12-05 | walkthrough F2 (fullstack re-review) | Documented, not changed: `photoHash` covers the ORIGINAL capture, not the uploaded object — the pipeline recompresses to a 3000px WebP after this point, and those bytes do not exist at capture time. Making the signed hash cover the upload would mean signing inside the upload step, which this record must never do, so the semantics are now stated at the sign site instead. Consequence recorded for the backend: any future proposal to compare the stored object against `photoHash` cannot work as the pipeline stands.
- 2026-12-05 | walkthrough F10/F12 (fullstack re-review) | Two lifecycle fixes app-side. **F10:** a server refusal the app cannot classify retried forever, and the anchor-loss case was permanently self-locking because the registration flag is the only thing suppressing re-registration — `processCompleteUpload` now clears the flag when a refusal names an unregistered device, so the next pass re-registers. The item is NOT marked unrecoverable: unlike a stale record it can become valid. **F12:** the registration flag recorded only the secret's fingerprint, not the uuid it was registered under, so an identity reset (which keeps the secret and replaces the uuid) could leave a flag that still matched while the new uuid never registered. The flag now names the pair (`uuid:fingerprint`); an older bare-fingerprint flag mismatches once and costs a single re-register, which upserts. Three tests in `deviceCredential.test.js`, proven to fail against the pre-fix sources.

## Review Triage Log

<!-- Append-only. Populated by step-04 on EVERY review pass. -->
- 2026-12-03 | high | Int! wire type overflows — the mutation declares `$captureCapturedAt: Int!` (32-bit signed) while the app sends `Date.now()` epoch ms (~1.77e12); every `createPhoto` will be rejected at the GraphQL layer before the lambda runs. Verified in photoUploadService.js (mutation literal), the backend prompt artifact, and the record construction. Core feature broken; no fixable path at the server.
- 2026-12-03 | medium | Registration flag can stay stale after a re-mint: `ensureDeviceSecret` writes the new secret, then deletes the registration flag inside a swallowed `catch`; if the delete fails, the flag remains 'true' and `ensureDeviceSecretRegistered` returns false — the backend never learns the new secret, every signed record fails verification, and uploads silently stop. Only recovery is a device reset; the defect is in the re-mint path which triggers on corrupt/absent secrets.
- 2026-12-03 | medium | Legacy/record-missing items are handled as transient null and loop forever head-of-line: processCompleteUpload's record-missing block returns null without marking the item unrecoverable, so the retry loop re-attempts it, pauses, and is stuck on queue[0] forever — items behind it never process. Compare: missing-file and invalid-location failures are classified unrecoverable and the loop skips them.
- 2026-12-03 | low | The offline-window test does not actually verify persistence: it reads mockState.queue in memory instead of re-reading through getQueue() (the storage round-trip), so the record is never JSON-parsed away from the original object graph — the byte-for-byte claim is unverified.
- 2026-12-03 | low | The signing-failure path (hash/sign/persist) is untested: only the missing-secret abort (before the copy) is asserted — the inner catch that deletes the durable copy and rethrows is never exercised.


## Design Notes

- Canonical record = stable JSON of `{ photoId, nonce, capturedAt, photoHash, type }` (keys in fixed order; no trailing whitespace) so the client and the server derive the same bytes to sign. Any divergence between the client and server canonical forms would make every signature mismatch — the plan's acceptance criterion asserts this.
- `expo-crypto` provides `digest` but no HMAC — the hand-rolled HMAC-SHA256 construction (ipad/opad XORs, key block padded to 64 bytes, final hash) is the one non-obvious choice. Document the exact construction in a comment, and test its roundtrip against a known vector (RFC 4231 test case).
- The photo hash is recorded client-side and in the queue for audit integrity (are the bytes the same as what was captured?) but the backend cannot re-verify it — it has no bytes. Do not pretend to verify it server-side; the server verifies the hmac + nonce, and the hash is recorded for forensics only.
- The `uuid` device id remains the primary key for idempotency and user-visible data. The secret is the trust anchor; the uuid stays the stable logical identifier.
- Registration flow is decided: the app mints the secret at first launch; the backend learns it lazily at the first upload.

## Verification

**Commands:**
- `npx jest --watchman=false src/utils/deviceCredential.test.js src/screens/PhotosList/upload/__tests__/captureRecord.test.js` -- expected: all new tests pass
- `npx jest --watchman=false` -- expected: full suite at baseline, no new failures (ignore single pre-existing failures, compare to the baseline before this change)
- `HOME="$TMPDIR" npx ts-standard src/utils/deviceCredential.js src/consts.js src/screens/Secret/reducer.js src/screens/PhotosList/upload/photoUploadService.js` -- expected: same findings as baseline (this repo has ~570 pre-existing findings; only compare on changed files)

**Manual checks (if no CLI):**
- `source .env && npx expo start` -- take a photo: the queue entry under `PENDING_UPLOADS_KEY` carries the signed `captureRecord`; toggling offline then online replays the same record; `src/screens/Secret/reducer.js` shows the secret minting path. Backend behavior: not exercisable from the app until the prompt is applied to `../WiSaw.cdk` — verify the prompt describes the verification honestly.
