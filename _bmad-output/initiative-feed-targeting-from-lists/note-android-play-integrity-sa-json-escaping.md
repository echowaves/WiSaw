# Note — Android Play Integrity: service-account JSON unparseable in the prod lambda (2026-12-15)

Companion diagnosis to `plan-record-attestation-waf-body-size-backend-prompt.md` (same attestation
prod rollout; the WAF exclusion fixed iOS, this fixed-shapes the Android half).

## Symptom and evidence chain

- Android launch attestation: challenge ✓ → native Play Integrity token ✓ → `recordDeviceAttestation`
  reaches the resolver → client sees `Device attestation could not be verified`; every
  `AttestationChallenges` row for the Android identity stays **unconsumed** (the refund path of
  `AttestationInfraError` — a proof rejection would leave it consumed).
- CloudWatch (`/aws/lambda/prod-cdk-wisaw-fn`), every failed attempt:
  `Device attestation verification failed { platform: 'android', reason: 'Play Integrity service account JSON is unparseable' }`.

## Root cause

`WiSaw.cdk/.env.prod` is a JavaScript module (`module.exports.config = () => ({...})`). The service-account
JSON was inlined as a single-quoted string literal containing **28 single-backslash `\n` escapes** (the
`private_key` newlines). JS interpolates those into *real* newlines at `require()` time, so the deployed
lambda's `GOOGLE_SERVICE_ACCOUNT_JSON` contains JSON with literal newlines inside string values —
`JSON.parse` rejects control characters in JSON strings → `AttestationInfraError` → nonce refund.

## Ruled out locally before finding it (all verified 2026-12-14/15)

- Deployed lambda env carries all Play keys (`aws lambda get-function-configuration`).
- The SA key on disk is valid: OAuth mint with the `playintegrity` scope succeeds; the `.env.prod` value and
  the gitignored key file share the same key fingerprint.
- Play Integrity API is **enabled** on project `wisaw-516915` and the SA may call decode:
  `decodeIntegrityToken` with a malformed token answers 400 INVALID_ARGUMENT (not API-disabled, not 403).
- Project number matches: Google's own error attributed the request to project **34617713921**, the numeric
  ID of `wisaw-516915` — the app's `PLAY_CLOUD_PROJECT_NUMBER` is correct.
- Lambda egress works (the iOS path verifies against Apple from the same function).
- Historical aside: a 2026-12-14 19:11 UTC burst of `proofless request` gate rejections for the iOS identity
  predates the current iOS build (no `deviceUUID` attached); resolved by the reinstall — not a live issue.

## Fix (user-applied; app workspace does not edit WiSaw.cdk)

In `.env.prod`, replace the inlined JSON string with a file read of the already-present, gitignored key file:

```js
GOOGLE_SERVICE_ACCOUNT_JSON: require('fs').readFileSync(
  require('path').join(__dirname, 'wisaw-516915-4788b40eba38.json'), 'utf8'),
```

then `cdk deploy` (manual, by the user). Synth embeds the exact file content — no escaping layer left to break.

## Expected post-deploy outcomes (CloudWatch reason decides)

1. `Play Integrity decode failed` (Google 4xx on the real token) → package not registered/linked in Play
   Console → the registration/linking steps apply.
2. `Play Integrity app recognition verdict failed` / `device verdict failed` (nonce now CONSUMED) → decode
   worked but the sideloaded dev build is UNRECOGNIZED → Android end-to-end needs a Play-distributed build
   (internal track), the same shape as iOS TestFlight.
3. Success → `Device attestation recorded for platform android` + a `DeviceAttestations` row.

## Result (2026-12-15 00:53 UTC)

Outcome 2 confirmed. After the `.env.prod` file-read fix + redeploy, the same Android dev build now fails
with `Play Integrity app recognition verdict failed` (nonce consumed — the infrastructure path is fully
working end to end: parse → OAuth → decode → verdict). A sideloaded debug APK is permanently UNRECOGNIZED;
Android verification requires a Play-distributed build (internal testing track), mirroring iOS TestFlight.

## Optional hardening (backend prompt candidate)

Extend `lib/utilities/attestationEnv.ts` to `JSON.parse`-validate `GOOGLE_SERVICE_ACCOUNT_JSON` at synth
time — this class of corruption then fails the deploy with a warning instead of silently at first runtime.