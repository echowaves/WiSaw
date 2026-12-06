# Device attestation at launch — implementation record (WiSaw side)

Date: 2026-12-06. Plan: `plan-device-attestation-at-launch.md` (same folder). Branch: `feat/device-bound-capture`.

## What landed (app side)

- **Stage A revert:** the nine capture-gate files are byte-identical to `main`
  (verified per file: `git diff main -- src/screens/Secret src/screens/PhotosList/upload
  src/utils/deviceCredential.js` empty, and the deleted credential files are absent from
  `main`; a whole-tree `git diff main` is NOT empty because Stage B adds
  `src/utils/deviceAttestation.js` and touches `_layout.tsx`/`consts.js`);
  `src/utils/deviceCredential.js`, `src/utils/__tests__/deviceCredential.test.js`, and
  `src/screens/PhotosList/upload/__tests__/captureRecord.test.js` deleted.
- **Stage B:** `@expo/app-integrity@~58.0.2` installed; new `src/utils/deviceAttestation.js`
  (silent launch attestation: skip-if-recorded, unsupported-device bypass, iOS key
  persistence + one-shot regen on superseded key, Android provider prep + request hash bound
  to the server challenge); startup hook in `app/_layout.tsx` (fire-and-forget, never blocks);
  `ATTESTATION_RECORD_KEY`/`ATTESTATION_KEY_ID_KEY` + `PLAY_CLOUD_PROJECT_NUMBER` in
  `src/consts.js`; `PLAY_CLOUD_PROJECT_NUMBER` in `app.config.js` `extra` and `.env.sample`;
  `plugins/with-app-attest-entitlement.js` adds the App Attest entitlement (verified via a
  real `expo prebuild -p ios` — `ios/WiSaw/WiSaw.entitlements` carries the key).
- **Tests:** `src/utils/__tests__/deviceAttestation.test.js` (9 cases, B-1/B-2/B-3/B-5 and the
  silent-failure paths). Full suite: 167 passing; the single failure
  (`queueWriteLock` throwing-mutation case) is a pre-existing failure on `main` itself.

## Console prerequisites (user-owned)

- **Apple:** App Attest capability on bundle id `com.echowaves` (the config plugin writes the
  entitlement; the App ID must allow it). Server env `APP_ATTEST_TEAM_ID`,
  `APP_ATTEST_BUNDLE_ID`, `APP_ATTEST_ALLOW_DEVELOPMENT` in WiSaw.cdk Lambda env.
- **Google:** Play Integrity API enabled for `com.echowaves.wisaw` in a GCP project; put the
  project's **number** (public) into `PLAY_CLOUD_PROJECT_NUMBER` (app `.env`); service-account
  JSON with the Play Integrity API user into the WiSaw.cdk Lambda env
  (`GOOGLE_SERVICE_ACCOUNT_JSON`).

## Follow-ups (later epic, per plan scope)

- Binding existing mutations (e.g. `createPhoto`) to a recorded attestation.
- `node-app-attest@2.2.0` declares `engines: node >= 24`; Lambda runs NODEJS_22_X. It loads and
  works on 22 in practice (plain ESM), but verify on first deploy or bump the runtime.
- Android/iOS end-to-end runs need real devices, signed builds, and the console secrets above —
  not exercised here.