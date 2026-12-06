# Deferred work

- source_plan: `_bmad-output/initiative-feed-targeting-from-lists/plan-device-attestation-at-launch.md`
  summary: Confirm `node-app-attest@2.2.0` actually loads and verifies under the Lambda Node.js 22 runtime despite its `engines: >=24` declaration, before relying on iOS attestation in prod.
  evidence: The package declares `engines.node >=24` and is ESM-only (`require`d lazily from CommonJS), while every resolver Lambda runs `NODEJS_22_X` (lib/resources/lambdas.ts). Indirect evidence says it works — its deps (asn1js, pkijs, cbor2) all declare `>=22.12`/`>=22`, there is no top-level await in its src, `require(esm)` is unflagged since Node 22.12, and it uses only `node:crypto` APIs present on 22 — but nothing was run on Node 22 (local node is 24). Settling it: run `npm test` (or just tests/device-attestation.js) under Node 22 via nvm/docker, or canary-deploy one Lambda and check the lazy `require` resolves; if it fails, pin an older node-app-attest or raise the Lambda runtime.
## Deferred from: code review of plan-device-attestation-at-launch (2026-12-06)

- The iOS App Attest entitlement plugin writes `development` unconditionally (no build-profile props). If that value is not ignored/overridden for App Store and TestFlight distribution, prod iOS attestation would attest against Apple's sandbox servers and fail. Settled by: Apple's App Attest entitlement documentation + booting a TestFlight build and checking which environment Apple attests against.
- No `docs/specs/<feature>/spec.md` behavior spec exists for device attestation (challenge TTL, single-use semantics, silent-failure contract, base64 wire encoding, entitlement pairing). Pre-existing convention gap, not caused by this change.
