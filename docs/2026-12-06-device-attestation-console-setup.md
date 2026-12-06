# Device attestation — console prerequisites (2026-12-06)

Launch device attestation (Apple App Attest on iOS, Google Play Integrity on Android) is wired
in the app (`src/utils/deviceAttestation.js`) and the backend
(`../WiSaw.cdk/lambda-fns/controllers/attestation/`). Both platforms need console setup that
lives outside these repos. Until it is done, attestation fails silently and retries at next
launch — nothing else in the app depends on it.

## Apple (iOS)

1. Apple Developer console: the App Attest capability must be enabled for the App ID behind
   bundle id `com.echowaves` (the repo's `plugins/with-app-attest-entitlement.js` writes the
   `com.apple.developer.devicecheck.appattest-environment` entitlement at prebuild; App Store
   provisioning ignores the value and forces production).
2. WiSaw.cdk Lambda env (per environment): `APP_ATTEST_TEAM_ID` (10-char Team ID),
   `APP_ATTEST_BUNDLE_ID` (`com.echowaves`), and `APP_ATTEST_ALLOW_DEVELOPMENT='true'` only on
   test environments (sandbox attestations from development-signed builds).

## Google (Android)

1. Google Cloud console: enable the Play Integrity API for the project owning
   `com.echowaves.wisaw`, and create a service account allowed to decode integrity tokens.
2. App side — `PLAY_CLOUD_PROJECT_NUMBER` in WiSaw's `.env` (the project's public **number**;
   it is baked into `app.config.js` `extra`).
3. WiSaw.cdk Lambda env: `GOOGLE_SERVICE_ACCOUNT_JSON` (full JSON, one line) and
   `PLAY_INTEGRITY_PACKAGE_NAME` (`com.echowaves.wisaw`). The service-account key is a secret:
   per-env `.env` files or console-placed env vars only, never committed.

## Verify

- First real-device launch after setup should log `Device attestation recorded for platform …`
  and write a `DeviceAttestations` row (server side). No user-visible change either way.