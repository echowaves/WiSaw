# Device attestation — release plan

Date: 2026-12-06 · Scope: ship launch device attestation (Apple App Attest + Google Play Integrity) to production.
Companion PRs: echowaves/WiSaw#65, echowaves/WiSaw.cdk#19 (both on `feat/device-bound-capture`, pushed, tests green at baseline).

**Policy note:** builds and deploys are run by hand (repo policy — no `eas build`/`eas update`/`publish:prod`/`cdk deploy` from the agent). This plan is the operator checklist; each step names the gate that proves it worked.

## Current state (verified 2026-12-06)

- Both branches pushed and in sync with origin; all review passes done; zero open deferred items.
- App version 7.6.4; EAS profiles: development / preview / production; `runtimeVersion` policy is `appVersion` (a version bump is required for a new native build + update channel).
- Backend: two new additive mutations + two new tables (`DeviceAttestations`, `AttestationChallenges`); no destructive migrations; Node 22 runtime confirmed compatible with `node-app-attest`.
- Until console setup + env keys are in place, attestation fails **silently** and nothing else in the app depends on it — the release is safe in any order, but the order below minimizes log noise.

## Phase 0 — Merge

- [ ] Merge **WiSaw.cdk#19** first (purely additive server surface; nothing breaks if the old app never calls it).
- [ ] Merge **WiSaw#65** second.
- Gate: `main` in both repos builds; `npm test` (cdk) and `npx jest --watchman=false` (app) at their known baselines (cdk 452+/6 pre-existing; app 174+/1 pre-existing).

## Phase 1 — Console prerequisites (owner; blocks Phase 3–4)

**Apple (iOS):**
- [ ] Apple Developer → Certificates, Identifiers & Profiles → App ID `com.echowaves`: enable the **App Attest** capability. (This is what the EAS provisioning profile must carry; do it **before** the iOS build or credential validation fails.)
- [ ] Record the 10-char **Team ID**.
- [ ] Note: no `.p8` key is needed for this implementation — `node-app-attest` verifies attestation objects offline against Apple's root certs. (The DeviceCheck/Apple server API for revocation checks is a possible later hardening, tracked nowhere yet.)

**Google (Android):**
- [ ] GCP project (or reuse) → enable the **Play Integrity API**.
- [ ] Create a **service account** and grant it the Play Integrity verifier role (e.g. Cloud Play Integrity Verifier / `roles/playintegrity.verifier`-equivalent for your project setup); export its JSON key.
- [ ] Play Console → the app (`com.echowaves.wisaw`) → confirm it is linked to that GCP project.
- [ ] Record the GCP **project number** (this becomes `PLAY_CLOUD_PROJECT_NUMBER`).

## Phase 2 — Secrets and env

**WiSaw.cdk deploy environment** (untracked `.env.prod` / `.env.test`, per the existing pattern — never committed):
- [ ] `APP_ATTEST_TEAM_ID='<team id>'`
- [ ] `APP_ATTEST_BUNDLE_ID='com.echowaves'`
- [ ] `APP_ATTEST_ALLOW_DEVELOPMENT='false'` in prod (`'true'` only in test, for dev-signed sandbox builds)
- [ ] `GOOGLE_SERVICE_ACCOUNT_JSON='<one-line JSON or path>'`
- [ ] `PLAY_INTEGRITY_PACKAGE_NAME='com.echowaves.wisaw'`
- Gate: `DEPLOY_ENV=prod npx cdk diff` shows the Lambda env picks the keys up via the `...config` spread (no CDK code change needed).

**WiSaw build environment:**
- [ ] `PLAY_CLOUD_PROJECT_NUMBER='<gcp project number>'` in the `.env` used for builds, or `eas secret:create --scope project --name PLAY_CLOUD_PROJECT_NUMBER --value <n>` (app.config.js reads `process.env` at build time and bakes it into `extra`).
- Gate: `npx expo config --type public` output includes the number under `extra`.

## Phase 3 — Backend release

Order: **migrations before CDK deploy** (the new mutations touch only the new tables; a Lambda deployed first would just log silent failures).

- [ ] Run migrations on the prod DB: `npm run migrate` (sequelize, `DEPLOY_ENV=prod`) — creates `DeviceAttestations` + `AttestationChallenges`.
- [ ] `DEPLOY_ENV=prod npm run prod:deploy` — AppSync schema + resolvers + Lambda code.
- Gate (smoke): call `getAttestationChallenge(uuid: "test", platform: "ios")` from the AppSync console → returns a 43-char nonce and an `AttestationChallenges` row appears; `recordDeviceAttestation` with a garbage proof → rejected with reason text only, no row in `DeviceAttestations`, no secret in CloudWatch logs.

## Phase 4 — App release

- [ ] Bump `package.json` version (7.6.4 → **7.7.0**, feature-level) and the build number — required by the `appVersion` runtime policy for a new update channel.
- [ ] `eas build --profile production -p all` (manual). iOS credential validation should now pass with the App Attest capability enabled in Phase 1.
- [ ] **Android rollout nuance:** Play Integrity licensing verdicts are weakest until the listing is live. Expect Android attestations to be silently deferred (no record) between upload and full release — that is the designed failure mode, not a bug. Watch for it clearing as the track rolls out.
- [ ] iOS: submit to App Review. No review-notes special handling needed (no new permission prompts; attestation is entitlement-based).
- [ ] Publish/roll out per your usual track strategy.

## Phase 5 — Post-release verification

- [ ] **Canary device** (your own, on the released build): launch → expect a `DeviceAttestations` row for its uuid+platform within the first launch; iOS rows should carry `publicKey` and `environment='production'`.
- [ ] CloudWatch: grep the resolver Lambda log group for `Device attestation verification failed` — any steady stream means misconfigured secrets or a rejected verdict; reason text only, safe to read.
- [ ] AppSync metrics: both mutations show traffic matching your DAU curve; `AttestationChallenges` row count stays small (10-min TTL + prune-on-issuance).
- [ ] Second-launch check on the canary: no new challenge/record (the uuid-bound skip works).

## Rollback (cheap by design)

- **App side:** attestation is fire-and-forget and fully optional at runtime. Worst case, an OTA update within the same app version removes the `triggerLaunchAttestation` call from `_layout.tsx` and the feature goes dark silently; or pull the store build. No user-visible surface ever existed.
- **Backend side:** purely additive — leave it running. Migrations are create-only; challenges prune themselves. If env secrets are wrong, verification throws "not configured" / reason text, the app retries silently; fix the env and redeploy the Lambda.
- **No data-recovery concerns:** nothing in the new tables is load-bearing for any existing feature.

## After release (not blocking)

- Plan the follow-up epic with Sofia: bind state-changing mutations to the attestation record (the `publicKey`/`keyId` columns exist precisely for it).
- Optional hardening ideas parked by the reviews: Apple revocation-check API, per-uuid challenge rate limiting, behavior spec in `docs/specs/`.
- The ADR proposal from the codebase research (software-anchor decision record) is still awaiting your yes/no — unrelated to the release, but it should land with or before this ships so the rationale survives.