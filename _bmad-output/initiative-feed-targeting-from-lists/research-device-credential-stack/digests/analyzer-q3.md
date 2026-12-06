# Digest Q3 — how device-credential and capture-record flows are tested

## WiSaw @ 7266cfbf

**Runner mechanics**
- No `test` script and no jest config: `package.json` declares jest `30.5.2` (package.json:117, WiSaw) but has no jest key, `testMatch`, or preset (grep over the commit found none; only babel-preset-expo at :112). Tests run via `npx jest --watchman=false`; jest's default `testMatch` picks up the `__tests__/*.test.js` files. Load-bearing.

**src/utils/__tests__/deviceCredential.test.js (21 tests)** — unit tests of deviceCredential.js primitives, mocking expo-crypto/expo-secure-store/expo-file-system (deviceCredential.test.js:6-40, WiSaw):
- Byte contract: base64 RFC 4648 (:66), canonical bytes pinned (:87), HMAC matches RFC 4231 cases 1–2 and a >block-size key (:96-108).
- Sign/verify roundtrip, tampering, wrong secret (:117-131).
- Secret minting/storage: ensureDeviceSecret mints once, reuses, treats corrupt as missing, re-mint keeps old marker (:139-169); hashPhotoFile (:180); ensureDeviceSecretRegistered registers once, re-registers on uuid change / pre-binding flag, never mints in the upload step (:187-227), leaves the flag unset when registration fails (:234).

**src/screens/PhotosList/upload/__tests__/captureRecord.test.js (15 tests)** — despite the name, exercises queue-time capture in `../photoUploadService` + `deviceCredential` (captureRecord.test.js:46-47, WiSaw):
- Record signed at queue time verifies against the device secret (:169); signed `type` is the normalized one (:189); enqueue aborts with no secret (:209); offline queue preserves the signed bytes (:225); one registration per device across uploads (:247); signing failure aborts and deletes the durable copy (:267); upload aborts on a missing record (:287); idempotent active-photo skip (:312); server rejection keeps item queued (:337); stale-capture-record → unrecoverable vs merely-unreadable-secret → stays queued (:353-372); orphan durable-copy sweep (:393-410); server-side anchor-missing clears the registration flag (:422) but non-anchor refusals do not (:445).

**Adjacent (not credential-specific)**
- photoUploadService.test.js (8): stable-copy enqueue (:179), artifact cleanup (:241), video staging recovery (:269-356).
- usePhotoUploader.test.js (14): unrecoverable skips, pause/resume/removal; only capture-relevant case is "enqueueCapture forwards capture args" (:466).
- queueWriteLock.test.js (3): queue write serialization (:62-98).

**Not covered** (searches at 7266cfbf): `resetSecret` (src/screens/Secret/reducer.js:117, WiSaw) and the identity-change bus (imported at src/screens/Secret/index.js:32, WiSaw) appear in zero test files — the Secret screen has no `__tests__` at all; `git grep resetSecret|identityChangeBus` matches only app sources. Load-bearing. Also no direct tests of `secretFingerprint` (src/utils/deviceCredential.js:177) or `clearDeviceSecretRegistration` (:229) — no test names for them among the 21.

## WiSaw.cdk @ c58493c

**Runner mechanics**
- `npm test` = `nyc … mocha --exit --require @babel/register ./tests/*.js --timeout 30000` (package.json:8, WiSaw.cdk). The glob `tests/*.js` includes device-bound-capture.js, which loads the TypeScript sources itself via `require('ts-node/register/transpile-only')` (tests/device-bound-capture.js:13, WiSaw.cdk). Load-bearing — this settles how it runs: `npm test`.
- It is **not** end-to-end against a live DB or deployed stack: `stubPsql` patches psql.query to answer by regex and record every statement so "writes nothing" is provable (stubPsql at :243, createPhoto describe :232, WiSaw.cdk); GeoPlaces and watcher are stubbed too (:36-43, restored :141-143). Coverage is controller-level, offline.
- `git grep registerDeviceSecret|DeviceSecrets|CaptureNonces|captureRecord` over `tests/` matches only device-bound-capture.js — no other cdk test touches the flow.

**What it covers**
- Byte-level cross-repo contract: hand-transcribes the app's canonical form and ipad/opad HMAC (tests/device-bound-capture.js:60-80, WiSaw.cdk) and pins identical bytes against `captureRecord.ts` (:147-167), RFC 4231 case 2 (:184), tamper/wrong-secret rejection (:193), hash-size bounds (:215-224): this covers **captureRecord.ts** directly.
- `createPhoto` (lambda-fns/controllers/photos/create.ts) device-bound verification, ~25 cases: atomic photo+nonce insert in one statement (:288), unregistered device / unusable secret / wrong key / tampered record all refuse with no write (:308-326), missing args and malformed uuid (:336), nonce replay incl. concurrent unique-violation classified via Postgres error text (:343-402 — "classifies a nonce conflict however Postgres reports it" at :381), retry/idempotency paths (:349, :428-441), banned device (:453-460), video typing (:466-473), caller-sized hash refusal (:479), case-folded anchor lookup (:515), verification ordered before abuse-read/geocode (:552), photoId+hash match against the S3 object (:568), secret/hmac never logged (:589), pooled-connection release on refusal (:370, :541).
- `registerDeviceSecret` controller: upsert by uuid returning uuid-only (:622), case-folded anchor (:634), malformed uuid or non-32-byte secret rejected before any DB call (:641): covers **registerDeviceSecret.ts** at controller level. Load-bearing.
- Capture-arg validation (:650-672) and schema→dispatcher→resolver wiring asserted as regex text over schema.graphql / index.ts / resolvers.ts (:681-727) — static asserts, not runtime.

**Not covered**: no live-Postgres or deployed-AppSync run of the pair (stub is regex-based); no test of the resolver dispatch itself executing (only that it's registered, :710); the `createPhoto` handler's AppSync event/identity plumbing is out of scope of the file.

**Budget note**: ~11 files read across both repos, within the 15 cap; nothing left unread that the question needs.