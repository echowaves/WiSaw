---
type: codebase
repository: WiSaw ./ @ 7266cfbfaafd76a2e55701518603ea41a4c09a0e; WiSaw.cdk ../WiSaw.cdk @ c58493cdc4637945007a6f555f53c9793d2e0b50
commit: 7266cfbfaafd76a2e55701518603ea41a4c09a0e
branch: feat/device-bound-capture
created: 2026-12-05T18:40
---

- (decision) Ask approved at plan gate (user, 2026-12-05): document the device-credential stack across WiSaw and WiSaw.cdk at feat/device-bound-capture — how it works, what touches it, how tested, why the uuid is client-chosen — as factual basis for a skip-the-intermediate-stage decision; no recommendation in the document.
- (decision) Question set: 6 questions (Q1 app credential lifecycle, Q2 app what-touches, Q3 testing both repos, Q4 backend storage+verification, Q5 backend uuid dependencies, Q6 history of the current design) — user confirmed with 'go'.
- (decision) Run covers two repositories; citations carry per-repo short commit; one deviation from the single-repo norm, anchors will run once per repo.
- (claim) ref=[1] status=unverified kind=code — The app mints a 32-byte base64 secret via expo-crypto into SecureStore key wisaw_device_secret. src/utils/deviceCredential.js:207-220 (ensureDeviceSecret) @ 7266cfbf
- (claim) ref=[2] status=unverified kind=code — getStoredDeviceSecret is read-only and never mints; returns null on missing/corrupt. src/utils/deviceCredential.js:194-205 @ 7266cfbf
- (claim) ref=[3] status=unverified kind=code — Registration is lazy at first upload only; the flag holds uuid:sha256(secret) fingerprint. src/screens/PhotosList/upload/photoUploadService.js:956-963; src/utils/deviceCredential.js:262-299 @ 7266cfbf
- (claim) ref=[4] status=unverified kind=code — The capture record is signed at queue time and rides on the queue entry. src/screens/PhotosList/upload/photoUploadService.js:504-595 (queueFileForUpload) @ 7266cfbf
- (claim) ref=[5] status=unverified kind=code — The createPhoto mutation in generatePhoto is the sole sender of capture-record fields. src/screens/PhotosList/upload/photoUploadService.js:772-827 @ 7266cfbf
- (claim) ref=[6] status=unverified kind=code — registerDeviceSecret(uuid, secret) is the sole sender of the device secret; one production call site. src/utils/deviceCredential.js:284-293; photoUploadService.js:960 @ 7266cfbf
- (claim) ref=[7] status=unverified kind=code — Identity reset deletes uuid+nickname+flag but keeps the device secret, then mints a fresh uuid. src/screens/Secret/reducer.js:117-136 @ 7266cfbf
- (claim) ref=[8] status=unverified kind=code — Backend upserts the secret into DeviceSecrets keyed by lowercased uuid, write-only. lambda-fns/controllers/devices/registerDeviceSecret.ts:13-44 @ c58493c
- (claim) ref=[9] status=unverified kind=code — DeviceSecrets stores uuid TEXT PK and secret as plaintext TEXT; no encryption at rest; down documents the rollback hazard. migrations/20261204120000-create-device-secrets.js:18-48 @ c58493c
- (claim) ref=[10] status=unverified kind=code — createPhoto capture args are non-null in schema; _createVerified enforces unconditionally before any write. graphql/schema.graphql:399-409; lambda-fns/controllers/photos/create.ts:247-263 @ c58493c
- (claim) ref=[11] status=unverified kind=code — capturedAt is range-validated but never compared against server time; no freshness window, no revocation, no nonce prune job. lambda-fns/controllers/photos/create.ts:84-102; migrations/20261204120001-create-capture-nonces.js:30-31 @ c58493c
- (claim) ref=[12] status=unverified kind=code — The uuid is client-claimed identity across the schema (Secrets PK, WaveUsers, WaveBans, Friendships, Watchers, Comments, reports); API-key-only auth. graphql/schema.graphql (57 uuid fields); lib/resources/app-sync.ts:16-23 @ c58493c
- (claim) ref=[13] status=unverified kind=history — The client-claimed uuid predates the capture gate by ~5 years and was deliberately not promoted to trust. 868560b9; dae3543; 9813eb5; 145ca00
- (claim) ref=[14] status=unverified kind=history — Hardware attestation (Option B) was deferred as a stated decision when the capture gate landed; the trigger is recorded in refusal logging. 145ca00 message body; 58113b4; create.ts:210-216; 584b263
- (claim by verifier) ref=[1] status=verified kind=code — ensureDeviceSecret mints 32-byte base64 secret into SecureStore wisaw_device_secret. src/utils/deviceCredential.js:207-220 (ensureDeviceSecret) @ 7266cfbf
- (claim by verifier) ref=[2] status=verified kind=code — getStoredDeviceSecret read-only, null on missing/invalid/throw. src/utils/deviceCredential.js:194-205 @ 7266cfbf
- (claim by verifier) ref=[3] status=verified kind=code — Lazy registration at first upload; flag is uuid:base64(sha256(secret)). photoUploadService.js:956-963; deviceCredential.js:260-299 @ 7266cfbf
- (claim by verifier) ref=[4] status=verified kind=code — Record signed at queue time, rides on queue entry. photoUploadService.js:504-595 (queueFileForUpload) @ 7266cfbf
- (claim by verifier) ref=[5] status=verified kind=code — generatePhoto is sole sender of capture-record fields. photoUploadService.js:772-827 @ 7266cfbf
- (claim by verifier) ref=[6] status=verified kind=code — registerDeviceSecret sole sender of device secret; one production caller. deviceCredential.js:284-293; photoUploadService.js:960 @ 7266cfbf
- (claim by verifier) ref=[7] status=verified kind=code — resetSecret deletes uuid+nickname+flag, keeps secret, mints fresh uuid. Secret/reducer.js:117-136,149-165 @ 7266cfbf
- (claim by verifier) ref=[8] status=verified kind=code — Backend upserts secret keyed by lowercased uuid, write-only. registerDeviceSecret.ts:13-44 @ c58493c
- (claim by verifier) ref=[9] status=verified kind=code — DeviceSecrets uuid TEXT PK, plaintext secret TEXT, rollback hazard documented. migrations/20261204120000:18-48 @ c58493c
- (claim by verifier) ref=[10] status=verified kind=code — Non-null capture args; _createVerified enforces before any write. schema.graphql:399-409; create.ts:247-263 @ c58493c
- (claim by verifier) ref=[11] status=verified kind=code — capturedAt range-only, no server-time comparison, no prune job, no revocation. create.ts:84-102; 20261204120001:29-31 @ c58493c
- (claim by verifier) ref=[12] status=disputed kind=code — uuid identity across schema + API-key-only auth verified EXCEPT the schema type is WaveMember (uuid :166-171), not WaveUsers; table name WaveUsers is correct in migrations. Corrected in document. schema.graphql; app-sync.ts:16-23 @ c58493c
- (claim by verifier) ref=[13] status=disputed kind=history — 'Deliberately not promoted to trust' verified verbatim in 145ca00 body. CORRECTIONS: the app-side uuid origin 868560b9 (Dec 2018) predates the gate by ~8 years, not ~5; only the 2021 backend adoption (dae3543) is ~5; 9813eb5 (Secrets keyed by nickName/secret) is weak as device-identity evidence. Corrected in document.
- (claim by verifier) ref=[14] status=verified kind=history — Defer-as-stated-decision verified in 145ca00 body and 58113b4; CORRECTIONS: the _logOutcome anchor is create.ts:199-212 @ 58113b4 (not 210-216), its comment says the Option B trigger 'depends on being able to see' refusal logging, and 584b263 records gate-scope limits without naming Option B. Corrected in document.
- (event) Doc polish pass applied doc_standards (bmad-review lenses=structure,prose): sections and inline citations preserved verbatim; prose tightened in Q5/Q6 during verification corrections; no content dropped.
- (event) Anchors run per repo (WiSaw @ 7266cfbf, WiSaw.cdk @ c58493c), both exit 0; citations check ok (inline citation style, no [n] markers); tally: 14 claims, 12 verified, 2 disputed-corrected.
- (event) Run complete. Open ADR proposal (software-anchor device-bound capture) awaiting the user's answer.
