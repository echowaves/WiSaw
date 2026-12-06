# Codebase locator digest @ 7266cfbf

## Q1 — Mint, store, register, use of the per-device signing credential

- `src/utils/deviceCredential.js:207 (ensureDeviceSecret)` @ 7266cfbf — mints 32 base64 bytes via `expo-crypto`, stores under `SecureStore`; `getStoredDeviceSecret` (~:189) is read-only, treats corrupt secrets as missing. Also: `bytesToBase64`/`base64ToBytes` (:30, :44), `hmacSha256` (:117, hand-rolled RFC 2104), `canonicalRecordBytes` (:145, fixed key order), `signCaptureRecord` (:153), `verifyCaptureRecord` (:160), `secretFingerprint` (:172), `hashPhotoFile` (:242), `ensureDeviceSecretRegistered` (:262) with `registrationMarker` = `uuid:fingerprint` (~:260) and the `registerDeviceSecret` GraphQL mutation (:286), `clearDeviceSecretRegistration` (:229).
- `src/consts.js:36 (DEVICE_SECRET_KEY)` @ 7266cfbf — SecureStore keys `wisaw_device_secret` (:36) and `wisaw_device_secret_registered` (:37).
- `app/_layout.tsx:214 (RootLayout init)` @ 7266cfbf — startup mints the credential via `SecretReducer.ensureDeviceCredential()` (:217) after `SecretReducer.getUUID()` (:206); failure is logged, non-blocking.
- `src/screens/Secret/reducer.js:180 (ensureDeviceCredential)` @ 7266cfbf — wraps `DEVICE.ensureDeviceSecret`, toasts on failure; this is the only minting call path.
- `src/screens/PhotosList/upload/photoUploadService.js:504 (queueFileForUpload)` @ 7266cfbf — signs at queue time: reads secret (:531), aborts if missing (:517), copies file, `hashPhotoFile` (:543), nonce/capturedAt, `signCaptureRecord` (:554), stores `captureRecord` on the queue entry (:571).
- `src/screens/PhotosList/upload/photoUploadService.js:720 (generatePhoto)` @ 7266cfbf — presents the record: validates fields (:729-741), local stale-record gate via `verifyCaptureRecord` (:764), `createPhoto` mutation carrying `captureNonce/captureCapturedAt/capturePhotoHash/captureHmac` (:782-822).
- `src/screens/PhotosList/upload/photoUploadService.js:960 (upload loop)` @ 7266cfbf — lazily calls `DEVICE.ensureDeviceSecretRegistered(deviceUuid)` before `generatePhoto` on first upload.

## Q2 — Paths sending uuid vs. signed record; failure modes

Sends device uuid AND signed capture record (only photo creation):
- `src/screens/PhotosList/upload/photoUploadService.js:776 (createPhoto mutation)` @ 7266cfbf — the sole sender of capture-record fields.
- `src/utils/deviceCredential.js:286 (registerDeviceSecret mutation)` @ 7266cfbf — sends `{uuid, secret}`.

Send bare uuid (no signed record) — 10 files, 37 mutation/query sites:
- `src/screens/Waves/reducer.js` (17 sites, e.g. `createWave` :~mut), `src/components/Photo/reducer.js` (6, `deletePhoto`, `createComment`), `src/utils/photoListHelpers.js` (2), `src/screens/FriendsList/friends_helper.js` (2, `createFriendship`), `src/screens/Secret/reducer.js` (2, `registerSecret`:41 / `updateSecret`:79), plus single sites in `src/screens/FriendsList/reducer.js`, `src/screens/Feedback/index.js`, `src/screens/ModalInputText/index.js`, `src/screens/PhotosList/index.js`, and `photoUploadService.js` (`addPhotoToWave`, :1050).

Failure modes:
- Missing secret at queue time: `photoUploadService.js:517` throws; sign failure deletes the durable copy and rethrows (:577-586) — nothing unverifiable is persisted.
- Missing record at upload: `generatePhoto` throws at :737; the queue loop marks the item `unrecoverable / 'missing-capture-record'` (:949-955).
- Missing secret at upload: `generatePhoto` throws untagged at :752 — item stays queued (deliberately not staleness).
- Stale record (superseded secret): `STALE_CAPTURE_RECORD` error at :765-767; loop marks `unrecoverable / 'stale-capture-record'` (:1009-1015).
- Unregistered device: server refusal message `unregistered device` clears the local flag via `clearDeviceSecretRegistration` (:1026-1028) so the next pass re-registers; item NOT unrecoverable.
- Registration failure: `deviceCredential.js:264` throws on missing uuid/secret; flag written only after a successful mutation (:295).
- Identity reset: `src/screens/Secret/reducer.js:117 (resetSecret)` @ 7266cfbf deletes uuid + nickname + registration flag but keeps the device secret, then mints a fresh uuid (`getUUID`:149); the uuid-bound marker forces re-registration. Queue waits for hydration: `src/screens/PhotosList/upload/usePhotoUploader.js:113 (processQueue)` @ 7266cfbf returns silently while uuid is empty and re-fires on identity change (`src/events/identityChangeBus.js:3`, consumed at `src/screens/PhotosList/index.js:32`); reset emits at `src/screens/Secret/index.js:172` area via `emitIdentityChange` (imported :32).

## Q3 — How the flows are tested today

- `src/utils/__tests__/deviceCredential.test.js` — 21 tests (crypto unit level): base64 vectors, canonical-bytes pinning, HMAC RFC 4231 vectors + long key, sign/verify roundtrip, mint/read/corrupt-secret behavior, `hashPhotoFile`, `ensureDeviceSecretRegistered` once-per-uuid+fingerprint, re-register on uuid change and on pre-binding flags, abort when secret unavailable, flag unset when the mutation fails.
- `src/screens/PhotosList/upload/__tests__/captureRecord.test.js` — 15 flow tests: record minted at queue time, offline queue window, registration at first upload, signing failure at queue time, missing record aborts upload, idempotent active-photo path, server rejection leaves item queued, stale-record handling, orphaned source copies, anchor-missing-server-side recovery.
- `src/screens/PhotosList/upload/__tests__/photoUploadService.test.js` — 8 tests: stable copy at enqueue, cleanup of the stable original, video staging recovery.
- `src/screens/PhotosList/upload/__tests__/usePhotoUploader.test.js` — 14 tests: unrecoverable skip, head-of-line blocking, pause/resume/removal.
- `src/screens/PhotosList/upload/__tests__/queueWriteLock.test.js` — 3 lock tests.
- 20 test files total at commit; no jest config or `test` script (run via `npx jest --watchman=false`).

## Searched, found nothing

- `git grep -w ensureDeviceCredential|registerDeviceSecret|captureRecord` across `src app` @ 7266cfbf: no verification of capture records happens client-side beyond `verifyCaptureRecord` — no backend code exists in this repo (verification lives in `../WiSaw.cdk`).
- Grepped `SecureStore|Keychain|expo-crypto` for alternative credential stores: only `expo-secure-store` paths shown above; no native signing module.
- No test file covers `src/screens/Secret/reducer.js` (`resetSecret`/`getUUID`) or `src/events/identityChangeBus.js` directly — searched `git ls-tree -r 7266cfbf` for `__tests__` and found neither.