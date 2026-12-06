# Digest: device-bound signing credential lifecycle (mint → store → register → use) @ 7266cfbf

**Read (7 of 15 file budget):** `src/utils/deviceCredential.js`, `src/consts.js`, `app/_layout.tsx`, `src/screens/Secret/reducer.js`, `src/screens/Secret/index.js`, `src/screens/PhotosList/upload/photoUploadService.js`, `src/screens/PhotosList/upload/usePhotoUploader.js`.

## Claims

**Mint & store**

- The secret is 32 random bytes from `Crypto.getRandomBytesAsync`, base64-encoded, written to SecureStore under key `wisaw_device_secret` (`DEVICE_SECRET_KEY`) @ 7266cfbf — load-bearing — `src/utils/deviceCredential.js:207-220 (ensureDeviceSecret)`.
- **Load-bearing:** reads are read-only: `getStoredDeviceSecret` returns `null` on missing, corrupt, or throwing reads; never mints — `src/utils/deviceCredential.js:194-205 (getStoredDeviceSecret)`.
- **Load-bearing:** the only minting entry points are app start and the Secret screen: `app/_layout.tsx:213-220` calls `SecretReducer.ensureDeviceCredential()` after the parallel `Promise.allSettled` prefs load, wrapped so a failure logs but does not block startup; `src/screens/Secret/index.js:171-173` calls it in a mount `useEffect` with `.catch(() => {})` — `src/screens/Secret/index.js:164-173 (useEffect)`.
- `ensureDeviceCredential` re-exports `DEVICE.ensureDeviceSecret`, shows an error toast, and rethrows — `src/screens/Secret/reducer.js:180-192 (ensureDeviceCredential)`.
- A second registration SecureStore key holds the registration flag — `src/consts.js:36-37 (DEVICE_SECRET_KEY, DEVICE_SECRET_REGISTERED_KEY)`.
- Secret validity check: stored string must base64-decode to exactly 32 bytes — `src/utils/deviceCredential.js:186-192 (isValidSecret)`.

**Register**

- **Load-bearing:** registration is lazy, at first upload only: the upload item path calls `ensureDeviceSecretRegistered(deviceUuid)` before `generatePhoto` — `src/screens/PhotosList/upload/photoUploadService.js:956-963 (try block in uploadSingleItem, :960 call)`.
- `ensureDeviceSecretRegistered` sends GraphQL `registerDeviceSecret(uuid, secret)`, then writes the flag as `"<uuid>:<sha256(secret) b64>"` (`registrationMarker`); returns `false` (no-op) when the flag already matches — `src/utils/deviceCredential.js:262-299 (ensureDeviceSecretRegistered)`, marker at `:260 (registrationMarker)` — load-bearing.
- The fingerprint is a hash of the current secret, so a re-minted secret provably mismatches the flag and forces re-registration — `src/utils/deviceCredential.js:177-180 (secretFingerprint)`, rationale `:174-176` and `:215-218`.
- Identity reset deletes only the registration flag (keeps the secret, replaces the uuid) so the new uuid re-registers — `src/screens/Secret/reducer.js:117-136 (resetSecret)`, flag delete at `:125`.
- If the server refuses an upload as "unregistered device", the flag is cleared so the next pass re-registers; the item is deliberately NOT marked unrecoverable — `src/screens/PhotosList/upload/photoUploadService.js:1018-1029`; `clearDeviceSecretRegistration` deletes the flag — `src/utils/deviceCredential.js:229-237 (clearDeviceSecretRegistration)`.

**Use — capture/queue (sign at queue time)**

- **Load-bearing:** `queueFileForUpload` signs at queue time: reads the secret read-only (abort if absent), copies the capture to a durable `pendingUploads/<photoId>.src`, hashes the original bytes (`hashPhotoFile`, SHA-256, forensic only), makes a `uuidv4()` nonce + `capturedAt = Date.now()`, and signs `{photoId, nonce, capturedAt, photoHash, type}` with `signCaptureRecord`; the `captureRecord` rides on the queue entry — `src/screens/PhotosList/upload/photoUploadService.js:504-595 (queueFileForUpload)`, secret read `:515-518`, hash `:543`, sign `:554`, record stored `:555,571`.
- Signed `type` is normalized to `'video'|'image'` from the picker type because that is what both verifiers rebuild — `photoUploadService.js:546-553`.
- Canonical bytes are `JSON.stringify` with fixed key order (`photoId, nonce, capturedAt, photoHash, type`) — `src/utils/deviceCredential.js:142-150 (canonicalRecordBytes)`; HMAC-SHA256 is hand-rolled RFC 2104 over `expo-crypto` digest, output base64 — `:114-136 (hmacSha256)`, `:153-157 (signCaptureRecord)`.
- Queue call chain: `useCameraCapture.takePhoto` → `UploadContext.enqueueCapture` → `usePhotoUploader.enqueueCapture` → `queueFileForUpload`, then schedules `processQueue` if online — `src/hooks/useCameraCapture.js:85-92`, `src/screens/PhotosList/upload/usePhotoUploader.js:315-339 (enqueueCapture)`, loop with re-entrancy lock at `usePhotoUploader.js:95-133 (processQueue)`.

**Use — upload (verify locally, present to backend)**

- **Load-bearing:** `generatePhoto` refuses to create a photo without a complete signed record and with mismatched `photoId` — `src/screens/PhotosList/upload/photoUploadService.js:720-741 (generatePhoto)`.
- It re-reads the CURRENT secret and re-verifies the record's hmac locally (`verifyCaptureRecord`, constant-ish string compare of derived vs stored hmac); failure throws with `code = 'STALE_CAPTURE_RECORD'` — `photoUploadService.js:743-768`; verifier at `src/utils/deviceCredential.js:160-172 (verifyCaptureRecord)`.
- The `createPhoto` GraphQL mutation presents `captureNonce`, `captureCapturedAt`, `capturePhotoHash`, `captureHmac` (plus `video`) from the record; `type` is re-derived at verify time as `video ? 'video' : 'image'` since `type` is not stored on the signed record — `photoUploadService.js:754-763, 776-820`.
- The upload item path pre-validates the record before any network call and marks record-less items `unrecoverable: 'missing-capture-record'`; stale-record errors are marked `unrecoverable: 'stale-capture-record'` so the queue skips instead of looping on queue[0] — `photoUploadService.js:927-953 (pre-validation)`, `:1003-1011 (stale classification)`.

## Checks that reject / throw

- `base64ToBytes`: throws on non-string (`"base64 input must be a string"`) or invalid base64 characters — `deviceCredential.js:46-52 (base64ToBytes)`.
- `isValidSecret`: rejects decode failure or length ≠ 32 (via `try/catch`, returns false) — `:186-192`.
- `getStoredDeviceSecret`: returns null (logs) on read exception — `:194-205`.
- `ensureDeviceSecretRegistered`: throws `"Cannot register device secret: missing uuid"` on empty/blank uuid (`:263-265`) and `"Device secret unavailable — cannot register the device."` when the secret is absent (`:266-269`) — so upload aborts rather than minting inside upload.
- `verifyCaptureRecord`: returns false on any missing arg or any thrown error — `:160-172`.
- `queueFileForUpload`: throws `"Device credential unavailable — cannot sign the capture…"` if no stored secret (`:516-518`); on any sign/queue failure it best-effort deletes the durable `.src` copy and rethrows so no unverifiable entry persists (`:577-587`).
- `generatePhoto`: throws on missing `photoId` (`:722-724`), blank uuid (`:725-727`), missing/incomplete `captureRecord` (`:729-738`), record/photoId mismatch (`:739-741`), unreadable secret (`:751-753`), stale record (`:764-768`).

## What I looked for and did not find

- No minting call inside the upload path: `git grep` for `ensureDeviceSecret` at 7266cfbf shows the only non-test callers are `Secret/reducer.js:182` and (via reducer) `app/_layout.tsx:217` and `Secret/index.js:172`; upload only calls `getStoredDeviceSecret` (`photoUploadService.js:515,750`). Confirmed by design ("never minting inside upload") at `deviceCredential.js:182-185`.
- No nonce-replay storage client-side: the app stores no seen-nonce set; replay rejection is server-side (schema comment only, `deviceCredential.js:8-11`).
- No keychain fallback, rotation timer, or expiry on the secret; nothing else reads `DEVICE_SECRET_KEY` besides `deviceCredential.js` and `Secret/reducer.js:125` (flag delete).
- The backend verifiers (`../WiSaw.cdk`) were out of scope per the brief; app-side claims above cite only this repo.
- Tests exercising the flows exist (`src/utils/__tests__/deviceCredential.test.js`, `.../upload/__tests__/captureRecord.test.js`) but were not credited as behavior evidence beyond confirming call sites.