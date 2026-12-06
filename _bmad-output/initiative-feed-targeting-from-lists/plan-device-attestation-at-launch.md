---
title: 'Device attestation at launch — roll back upload gating, add launch attestation'
type: feature
ticket: ''
created: '2026-12-05'
status: built
baseline_revision: 'WiSaw 7266cfbfaafd76a2e55701518603ea41a4c09a0e; WiSaw.cdk c58493cdc4637945007a6f555f53c9793d2e0b50'
route: 'full'
route_source: 'auto'
risk: 'high'
review: 'quick'
review_source: 'pinned'
lenses_ran: ['quick']
review_loop_iteration: 0
context:
  - '_bmad-output/initiative-feed-targeting-from-lists/research-device-credential-stack/research-device-credential-stack.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** The device-bound capture gate (Option A: device-held HMAC secret wired into `createPhoto`) shipped on `feat/device-bound-capture` but is the wrong intermediate stage for prod launch; the user wants it fully rolled back and replaced by platform device attestation (Apple App Attest on iOS, Google Play Integrity on Android) performed at app launch.

**Approach:** Stage A — revert every capture-gate file in both repos to its `main` shape, delete the `DeviceSecrets`/`CaptureNonces` migrations (plus a `DROP TABLE IF EXISTS` replacement migration for dev databases), and remove the app's credential/signing code and tests. Stage B — integrate `@expo/app-integrity`: the app attests once at launch (after any prior attestation is recorded); the backend gains an additive attestation feature (new GraphQL mutations + new tables/verification) that changes no existing API's parameters. Binding existing mutations to attestation is a separate, later epic.

**Decisions (user, 2026-12-05):**
- Failure UX: **silent + background retry** — attestation failure is invisible to the user; the app stays fully usable and retries on next launch.
- Server surface: **GraphQL** — two new additive mutations on the existing AppSync API (`getAttestationChallenge`, `recordDeviceAttestation`); no REST routing.
- DeviceCheck: **deferred** — App Attest only in this change.
- Console prerequisites: **ready** — wire Apple App Attest and Google Play Integrity verification fully (no feature-flag stubbing); the user owns the Apple/GCP console setup and secret placement into Lambda env vars.

## Boundaries & Constraints

**Always:**
- Work stays on `feat/device-bound-capture` in both repos (user's choice); each repo's `_bmad-output/` records its side of the work.
- Complexity ceiling 8 per function; namespace imports; theme audit not applicable (no theme changes).
- Stage A must restore `createPhoto` and all other existing mutations to exact `main` behavior — verified by `git diff main -- <feature files>` being empty for reverted files.
- Stage B's server surface is additive only: no existing resolver signature, schema type field, or app call site gains a parameter.
- Attestation failure never bricks the app: unsupported devices and network failures bypass gracefully (Expo module contract + user decision pending).

**Never:**
- Do not require or verify attestation on any existing mutation in this change (later epic).
- Do not keep any part of the Option A stack (secret minting, registration, capture-record signing, its tests, its migrations) — "whatever is implemented in the current state can be scraped off".
- Do not hand-edit `ios/` or `android/` — native config goes through `app.config.js` and its config plugins.
- Do not add DeviceCheck (2-bit) in this change (user decision 2026-12-05: deferred; App Attest covers the need).
- Do not commit `.env` or secrets; backend attestation secrets go through env vars following the existing `.env`/Lambda-env pattern.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| A-1 | Rollback completeness | feature files vs `main` | `git diff main` empty for all reverted files; `npm test`/jest green on main-shaped code | n/a |
| A-2 | Migration cleanup | dev DB with old tables applied | new drop-migration removes `DeviceSecrets`/`CaptureNonces` if present; fresh DBs never create them | `DROP TABLE IF EXISTS`, idempotent |
| B-1 | First launch, supported device | no attestation record | app generates key (iOS) / prepares token provider (Android), fetches challenge, attests, posts result; server verifies and records | silent: retry with backoff / next launch; no user-facing error, app fully usable |
| B-2 | Repeat launch | valid attestation record exists | app skips attestation; server keeps prior record | n/a |
| B-3 | Unsupported/sim | `isSupported` false, no Play Services | app bypasses attestation silently | logged, no user-facing error |
| B-4 | Server rejects attestation | bad signature / bad verdict | mutation throws; app does not record success; retries on next launch (silent) | rejection logged server-side without secrets |
| B-5 | Reinstall / key loss | stored keyId no longer valid | app regenerates and re-attests | old server record superseded |
| INV-1 | Additive-only API | any existing mutation call from main-shaped app | unchanged behavior — no new required args anywhere | n/a |

</frozen-after-approval>

## Code Map

**Stage A — revert targets (all confirmed vs `main`):**
- WiSaw: `app/_layout.tsx` (startup `ensureDeviceCredential` block), `src/consts.js` (DEVICE_SECRET_* keys), `src/screens/Secret/reducer.js` (`ensureDeviceCredential`, flag delete in `resetSecret`), `src/screens/Secret/index.js` (mount effect), `src/screens/PhotosList/upload/photoUploadService.js` (signing/verify/unrecoverable classes — 267-line diff), `src/utils/deviceCredential.js` + `src/utils/__tests__/deviceCredential.test.js` + `src/screens/PhotosList/upload/__tests__/captureRecord.test.js` (delete), plus reverts inside `photoUploadService.test.js`, `usePhotoUploader.test.js`, `queueWriteLock.test.js`.
- WiSaw.cdk: `graphql/schema.graphql` (capture args, `DeviceRegistration`, `registerDeviceSecret`), `lambda-fns/controllers/photos/create.ts` (311-line diff → main), `lambda-fns/controllers/devices/registerDeviceSecret.ts` (delete), `lambda-fns/utilities/captureRecord.ts` (delete), `lambda-fns/index.ts` (handler + interface), `lib/resources/resolvers.ts` (one line), `migrations/20261204*` (delete both), `tests/device-bound-capture.js` (delete).
- Method: `git checkout main -- <files>` per repo, then delete feature-only files; `git diff main --stat` must show only non-feature files.

**Stage B — insertion points:**
- App: `app/_layout.tsx` startup block (same slot the credential init occupied), new `src/utils/deviceAttestation.js` (replaces `deviceCredential.js` slot), `src/consts.js` (attestation-record keys), `app.config.js` `extra` (Android cloud project number) + a small iOS config plugin for the App Attest entitlement (no plugin ships with `expo-app-integrity` at SDK 58).
- Server: new `lambda-fns/controllers/attestation/` (challenge + verify), `graphql/schema.graphql` additive mutations, `lambda-fns/index.ts` + `lib/resources/resolvers.ts` wiring, new migrations (`DeviceAttestations` keyed by uuid+platform; challenge nonces table or in-record nonce), verification deps: `node-app-attest` (pinned exact) + Play Integrity JWT verify (hand-rolled or `jose`, pinned exact), tests in `tests/` following the mocha+`stubPsql` pattern.
- Secrets: App Attest (Apple Key ID/Team ID/private key) and GCP service-account JSON via Lambda env vars, `.env.sample` entries added; never in `app.config.js` `extra` (app-side needs only the public cloud project number).

## Tasks & Acceptance

**Execution:**
- [x] WiSaw: `git checkout main --` the nine feature-touched files; delete `src/utils/deviceCredential.js` and its two test files -- exact revert
- [x] WiSaw.cdk: `git checkout main --` schema.graphql, create.ts, index.ts, resolvers.ts; delete devices/, captureRecord.ts, both migrations, tests/device-bound-capture.js -- exact revert
- [x] WiSaw.cdk: new migration `drop-device-secrets-and-capture-nonces.js` (DROP IF EXISTS, documented like its predecessors) -- dev-DB cleanup
- [x] Both: run test suites; `npm run lint` on changed files vs baseline; update both repos' `_bmad-output/` records
- [x] `npx expo install @expo/app-integrity` (writes `~` pin per Expo convention)
- [x] `src/utils/deviceAttestation.js` + `app/_layout.tsx` launch hook + `src/consts.js` record keys + iOS entitlement config plugin + `app.config.js` extra (cloud project number)
- [x] WiSaw.cdk: attestation controllers + schema mutations + wiring + `DeviceAttestations`/challenge migrations + `node-app-attest` + Play Integrity verifier + tests
- [x] `.env.sample` entries both repos; docs note for Apple/Google console prerequisites

**Acceptance Criteria:**
- A-1: WHEN Stage A completes, `git diff main -- <reverted files>` shall be empty in both repos and both test suites shall pass.
- B-1: WHEN the app launches on a supported device without a prior record, it shall complete a server-verified attestation without user interaction.
- INV-1: WHEN any existing mutation is called with main-shaped arguments, the server shall accept it exactly as on `main`.

## Implementation Notes

- The Play Integrity `requestHash` contract is shared in code: app `derivePlayRequestHash`
  (`src/utils/deviceAttestation.js`, base64 of SHA-256 of the challenge) and server
  `derivePlayRequestHash` (`lambda-fns/controllers/attestation/_attestation.ts`). The decoded
  token's echoed `requestDetails.requestHash` (or `nonce`) is what binds the token to the
  challenge — the same cross-repo contract shape the capture record had, minus the secret.
- Apple App Attest: the expo module hashes the challenge itself (`clientDataHash =
  SHA-256(challenge)`), and `node-app-attest` `verifyAttestation` hashes the raw challenge the
  same way — the raw challenge string is the shared contract; no extra hashing on either side.
- Android verification uses Google's official `decodeIntegrityToken` REST API (service-account
  OAuth minted with a hand-rolled RS256 JWT — no new JWT dependency), plus package/verdict/
  freshness checks. `node-app-attest` is required lazily (`require` inside the function) since
  it is ESM-only and not every cold start attests.
- Server nonce lifecycle: `getAttestationChallenge` inserts a 43-char base64url nonce with a
  10-minute TTL; `recordDeviceAttestation` consumes it with a single atomic
  `UPDATE ... WHERE consumedAt IS NULL RETURNING` (replay-proof without a transaction) and
  checks device + platform binding before verification. Successful verification upserts
  `DeviceAttestations` keyed by (uuid, platform) — reinstalls simply supersede.
- iOS entitlement: no config plugin ships with `@expo/app-integrity` at SDK 58, so
  `plugins/with-app-attest-entitlement.js` adds `com.apple.developer.devicecheck.appattest-environment`
  (value `development`; App Store provisioning ignores it and forces production). Verified
  against a real `expo prebuild -p ios`: `ios/WiSaw/WiSaw.entitlements` carries the key.

- Review pass 1 (quick lens) applied 8 patches directly — the step-03 subagent was synchronous
  and could not be re-engaged: the Android JWT now goes on the wire base64url-encoded
  (`stringToBase64Url`, pinned with vectors; the raw-JWT form was mangled by the server's
  base64 decode — every Android attestation would have failed silently); the lockfile root pin
  was realigned to `~58.0.2` (`npm ci` was broken); `resetSecret` now drops the attestation
  record so a fresh identity re-attests; the Apple verification result (`publicKey`,
  `environment`) is persisted via two new columns on the unreleased DeviceAttestations
  migration; the Android project-number pre-flight moved before challenge issuance; the
  challenges migration comment names the real pruning mechanism; `consumeChallenge`'s dead
  `$2` param was dropped; the implementation record's verification command was corrected.
  Finding 6 (`node-app-attest` engines vs Lambda Node 22) is deferred in
  `deferred-work.md` with its settling check named.
- Pre-existing test failures, confirmed against clean `main` clones (not caused by this
  change): WiSaw `queueWriteLock` throwing-mutation case (1 failing on main too); WiSaw.cdk
  season-key/edge-bucket timezone set (branch shows 6 failing, a strict subset of main's 7).
  Branch suites add 30 passing tests over main.

## Plan Change Log

- 2026-12-06: `tests/queueWriteLock.test.js` acceptance ("both test suites shall pass") does not
  hold at baseline — `keeps the write lock usable after a throwing mutation` fails deterministically
  on `main` itself (verified by running the suite on a clean `main` checkout). Pre-existing main
  failure unrelated to this plan; the revert itself is exact (`git diff main` empty for all reverted
  files, `src/` byte-identical to main).
- 2026-12-06: WiSaw.cdk suite has 6 pre-existing failures at baseline too (`getSeasonBoundaries`
  timezone assumptions and an edge-bucket-config expectation) — verified identical before/after.
  The plan's Stage B server scope lands as designed; `node-app-attest@2.2.0` pinned exact per
  convention.
- 2026-12-06: Challenge cleanup is opportunistic (prune-on-issuance inside
  `getAttestationChallenge`) rather than a scheduled lambda — smaller surface, no new CDK resource;
  a prune lambda can be added later if challenge volume grows.

## Review Triage Log

Pass 1 (quick lens; skipped: edge-case-hunter, verification-gap per pinned review=quick).
Verdict counts: high 2, medium 2, low 4, false 0, maybe-false 1.

1. **Android attestation wire encoding broken** — verdict `high`, route `patch`. Verified: the installed Android module resolves `requestIntegrityCheckAsync` with `response.token()` (raw JWT, IntegrityModule.kt:74-75); the backend `decodeAttestationBytes` base64-decodes (Node drops the `.` chars silently) then `.toString('utf8')` → mangled JWT → every Android verification fails silently forever (violates B-1). iOS is fine (module returns `base64EncodedString()`). Fix: base64-encode the token in `attestAndroid` + update its test and the contract comment.
2. **Lockfile out of sync (`^58.0.2` vs `~58.0.2`)** — verdict `high`, route `patch`. Verified: package.json root dep `~58.0.2`, package-lock `packages[""].dependencies` `^58.0.2` → `npm ci` fails everywhere. Fix: regenerate the lock root.
3. **Identity reset keeps the attestation record** — verdict `medium`, route `patch`. Verified: `resetSecret` deletes only UUID+NICK_NAME; `attestOnce` skips while a record exists → server keeps an attestation bound to a stale uuid while the fresh identity is unattested (breaks B-2 semantics). Fix: delete both attestation keys in `resetSecret`.
4. **Apple verification result discarded** — verdict `medium`, route `patch`. Verified: `verifyAppleAttestation` returns `{environment, publicKey}` (_verifyAttestation.ts:34); `verifyAndRecord` ignores it and `DeviceAttestations` has no column. node-app-attest's own contract says store the publicKey to verify assertions later. Fix: persist both while the migration is unreleased (editing an unshipped migration is free).
5. **Android pre-flight order** — verdict `low`, route `patch`. Verified: `attestOnce` fetches the challenge before `attestAndroid`'s project-number check → misconfigured builds burn a challenge row per launch (bounded by TTL+prune, silent). Fix: check config before `fetchChallenge`.
6. **`node-app-attest@2.2.0` engines `>=24` vs Lambda NODEJS_22_X** — verdict `maybe-false` (medium if true), route `defer`. Evidence gathered: deps asn1js/pkijs/cbor2 all declare `>=22.12`/`>=22`; no top-level await in src; `require(esm)` unflagged since Node 22.12; X509Certificate/createVerify exist on 22. What would settle it: running the attestation tests under Node 22 (or a Lambda-runtime canary) — local node is 24, cannot prove 22 here. Recorded in deferred-work.md.
7. **Migration comment names a nonexistent cleanup lambda** — verdict `low`, route `patch`. Verified: 20261206120002 header says "the cleanup lambda prunes them"; no lambda exists — pruning is opportunistic on issuance (`pruneExpiredAttestationChallenges`). Fix: correct the comment.
8. **Dead `$2` param in `consumeChallenge`** — verdict `low`, route `patch`. Verified: SQL references `$1`/`$3` only; the platform binding check is the post-consume `row.platform` comparison (line 35). Fix: drop the unused param so the query stops implying platform filtering.
9. **Record doc cites a non-empty verification command** — verdict `low`, route `patch`. Verified: the WiSaw record claims `git diff main -- src app/_layout.tsx` empty; Stage B additions make it non-empty (the nine reverted files individually verify empty). Fix: correct the record's wording.

## Verification

**Commands:**
- `npx jest --watchman=false` (WiSaw) -- expected: all suites pass, no device-credential/capture-record tests remain
- `npm test` (WiSaw.cdk) -- expected: mocha green; new attestation tests included
- `HOME="$TMPDIR" npx ts-standard <changed files>` (both repos) -- expected: no new findings vs the ~600-finding baseline
- `git diff main --stat -- <reverted files>` -- expected: empty output
## Code Review

### 2026-12-06

Code review complete. 0 decision-needed, 7 patch, 2 defer, 11 rejected. (Formal review run from the bmad-walkthrough session; lenses: blind-hunter, edge-case-hunter, verification-gap, intent-alignment; diff = branch-vs-main, code only.)

- [x] [Review][Patch] Behavioral guarantees pinned only by mocked tests — add four test pins: resetSecret clears ATTESTATION_RECORD_KEY; the Android request hash passed to requestIntegrityCheckAsync equals base64(sha256(nonce)) (real digest mock, not a constant); the real verifyAppleAttestation resolves its require/env-guard (expect the /not configured/ throw with env unset); the _layout launch call site invokes attestAtLaunch with the hydrated uuid [src/screens/Secret/reducer.js:126; src/utils/deviceAttestation.js:40; WiSaw.cdk lambda-fns/controllers/attestation/_verifyAttestation.ts; app/_layout.tsx:219]
- [x] [Review][Patch] consumeChallenge burns the nonce before the uuid/platform binding check, and its comment claims the opposite — add uuid+platform to the WHERE so a mismatched caller consumes nothing [WiSaw.cdk lambda-fns/controllers/attestation/recordDeviceAttestation.ts:23]
- [x] [Review][Patch] Comments/records that misdescribe the code — challenges-migration "same statement" claim; "symmetric skew" wording; the plugin's "follows the Expo build profile" claim; both implementation records still describe the drop migration the user deleted in 881d95a (the plan's frozen A-2 row is left as-is — intent is human-owned) [WiSaw.cdk migrations/20261206120002:3; _verifyAttestation.ts:40; WiSaw plugins/with-app-attest-entitlement.js:5; both _bmad-output records]
- [x] [Review][Patch] Stored attestation record is not bound to the uuid — store the uuid in the record and compare it in the skip check [src/utils/deviceAttestation.js saveRecord/attestOnce]
- [x] [Review][Patch] Platform.OS='android' is never restored between test describes — add the afterEach restore [src/utils/__tests__/deviceAttestation.test.js:167]
- [x] [Review][Patch] Android provider prep runs after challenge issuance — move prepareIntegrityTokenProviderAsync (+ its failure) before fetchChallenge so Play-less launches burn nothing [src/utils/deviceAttestation.js attestAndroid/attestOnce]
- [x] [Review][Patch] createPhoto contract test anchors on mutation order — re-anchor so a schema reorder cannot make the assertions vacuous [WiSaw.cdk tests/device-attestation.js:324]
- [x] [Review][Defer] 'development' entitlement value safety for distribution builds [WiSaw plugins/with-app-attest-entitlement.js] — deferred: maybe-false; settled by Apple App Attest entitlement docs + a TestFlight canary boot
- [x] [Review][Defer] No docs/specs behavior spec for device attestation — deferred: pre-existing convention gap, not caused by this change; contract drift already demonstrated by the comment findings

Rejected: R6 unthrottled challenge issuance (pre-existing API-wide class; limiter is not a direct fix) · R7 per-call Google OAuth token (negligible; cache adds complexity) · R8 lone-surrogate UTF-8 (input domain is ASCII JWT; unreachable) · EC#2 recordDeviceAttestation:false path (no false path exists; Apollo rejects on throw) · EC#3 cross-platform record cleared on error (precondition unreachable) · R11 skew-vs-TTL asymmetry (stale tokens cannot echo a fresh single-use nonce's hash) · R12 .codacy.yml ride-along (inert one-liner, no harm) · IA#2 test-greenness not in diff (runs recorded at build) · IA#3 first-launch uuid-hydration no-op (sanctioned by the relaunch-retry decision) · IA#4 no runtime dispatch test for mutations (pre-existing repo pattern; breaks loudly at deploy) · VG-other#3 CDK-not-synthesized risk (deploy failure is loud, not silent)
- Walkthrough second opinion (2026-12-06, block 5): fresh-context audit of the server slice found no high/medium issues; the core guarantees (single-use bound consume, concurrency-safe replay, platform verification, secret hygiene, additive surface, fail-open client) were re-verified sound. One actionable low finding applied as commit `476b588` in WiSaw.cdk: `DeviceAttestations.keyId` now has a charset+length cap (`ATTESTATION_KEY_ID_RE`, base64url ≤128) enforced at the mutation entry BEFORE the nonce is consumed, with a reject-before-consume test. The other six findings are known/deliberate (see the walkthrough review log).
- Deferred items resolved (2026-12-06, walkthrough block 6): (1) `node-app-attest` under Node 22 — CONFIRMED WORKING: `require('node-app-attest')` resolves on v22.23.5 and the full attestation suite (23 tests, incl. the env-guard smoke test that executes the real require) passes under `npx node@22`. (2) App Attest environment entitlement — Apple's entitlement reference states: "After distributing your app through TestFlight, the App Store, or the Apple Developer Enterprise Program, your app ignores the entitlement you set and uses the production environment." The plugin's unconditional `development` value is therefore safe for all distributed builds; no TestFlight canary needed. Both removed from deferred-work.md.
