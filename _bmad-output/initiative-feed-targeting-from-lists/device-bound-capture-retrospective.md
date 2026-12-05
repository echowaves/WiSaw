---
epic: device-bound-photo-capture (loose plan — no ticket tree)
date: 2026-12-05
verdict: pending
criteria: profiled
headless: false
---

# Retrospective: Device-bound photo capture (Option A)

## Epic summary

No ticket tree exists for this initiative: [tickets.py](../../_bmad/method/scripts/tickets.py) status reports 0 ticket rows and flags both loose plans as naming no entry. The user explicitly scoped this retro to the device-bound capture work only, treating its plan as the epic record (scope decision confirmed interactively; no going-in concerns given).

- **Plan:** [plan-device-bound-photo-capture.md](./plan-device-bound-photo-capture.md) — status `done`, baseline `ef0a1b74`, route `full`, review `quick` (lenses [quick]), risk medium.
- **App range:** `ef0a1b74..eedb9a79` on `feat/device-bound-capture` — 5 commits, 18 files, +2638/−256 (git_evidence). `2525e9c9` (status flips + walkthrough artifacts) is initiative paperwork outside the range by owner's judgement.
- **Backend range:** `WiSaw.cdk 145ca00~1..145ca00` — 1 commit, 12 files, +1084/−32.
- **Evidence inventory:**
  - Available: plan (frozen Intent, Gate decisions, Review Triage Log, Plan Change Log), backend prompt artifact with APPLIED header, [walkthrough narrative + 15-entry log](./walkthrough-device-bound-capture/), brainstorm memlog + keepsake, WiSaw.cdk `_bmad-output/deferred-work.md`, both test suites, session logs (this conversation).
  - Missing / narrowed: no epic file → criteria profiled from plan + diff; no REQ/INV/OKR declarations → `tickets.py trace` inapplicable; no previous retrospective → nothing to follow through on (no prior retro file exists); runtime behavior not exercised against a live backend (no deploy authority) → narrowed to unit/integration tests plus the 2026-12-04 cross-repo integration check.

## Findings

All findings re-checked against primary sources before inclusion; each carries provenance and a routing disposition (decisions pending in Phase 4).

### Cross-repo security lenses (adversarial subagent, confirmed by parent)

- **R1 — Unauthenticated secret overwrite enables lockout AND impersonation (MED-HIGH, open).** `registerDeviceSecret` is an unconditional upsert with no proof-of-possession of the prior secret ([registerDeviceSecret.ts](../../../WiSaw.cdk/lambda-fns/controllers/devices/registerDeviceSecret.ts) `ON CONFLICT (uuid) DO UPDATE`); the only auth is the shared AppSync API key. Anyone knowing a uuid can rotate that uuid's anchor. Worse than DoS: the overwriter becomes the registered-secret holder and can `createPhoto` as that uuid. Recovery: `resetSecret` self-heals (new uuid, same secret re-registers; signed record carries no uuid); iOS reinstall does **not** (Keychain survives — the migration's own `down` note claiming reinstall recovery is false on iOS); nothing re-triggers registration on server-side mismatch, and the client stale-gate does not fire (local secret unchanged), so items retry forever. Partial overlap with WiSaw.cdk `_bmad-output/deferred-work.md`'s "no revocation path" item, but distinct: that covers a stolen device; this covers takeover of an honest device's uuid.
- **R2 — Consumed-nonce + soft-deleted photo = eternal retry (MED, narrow) (confirmed).** Photo+nonce commit, response lost, user soft-deletes the photo; retry hits `_replayedPhoto`'s `active = true` filter → `throw 'Capture record already used'`, untagged → never classified unrecoverable → queue[0] retries forever ([create.ts](../../../WiSaw.cdk/lambda-fns/controllers/photos/create.ts) `_replayedPhoto`). Same deadlock shape F7 fixed, different trigger.
- **REFUTED (recorded clean):** nonce/photo atomicity (single-statement CTE, [create.ts](../../../WiSaw.cdk/lambda-fns/controllers/photos/create.ts)); captureCapturedAt freshness gap — deliberate Gate-2 decision, plan line ~47; photo row without verified record — sole INSERT writer, unreachable without `_verifyCapture`.

### Aggregate views (delegated, parent-verified)

- **A1 — Layering smell (LOW).** `deviceCredential.js` calls `CONST.gqlClient.mutate` — first non-test file under `src/utils/` to reach the Apollo client via consts ([deviceCredential.js:252](../../../src/utils/deviceCredential.js)).
- **D1 — Duplicated 6-field record shape check (LOW, accepted in walkthrough).** [photoUploadService.js](../../../src/screens/PhotosList/upload/photoUploadService.js) `generatePhoto` vs `processCompleteUpload` — intentional defense-in-depth since `generatePhoto` is exported.
- **D2 — Test mock boilerplate ×4 (LOW, process).** `expo-crypto`/`expo-secure-store` mocks duplicated across 4 suites; no shared helper module.
- **G1 — God-module trajectory (INFO).** `photoUploadService.js` 942→1088 lines (+15.5%), already the largest file in `src/screens`; `processCompleteUpload` now 231 lines vs the repo's complexity-8 rule (unenforced, no CI).
- **P1 — `Error.code` field usage is unique to this change (INFO).** Repo otherwise classifies by message matching; R2's fix would extend that divergence unless a convention is agreed.

### Spec-to-implementation reconciliation

- **S1 — Stale plan notes (propose reconciliation).** Plan Implementation Notes still say `capturedAt … Int` (shipped: `Float!`) and "The app never re-verifies the record itself" (shipped: stale gate, commit `641ae1df`).
- **S2 — Backend prompt hard rule vs shipped refinement (accepted deviation).** Prompt says reject a seen nonce; shipped `_replayedPhoto` returns the same-device active photo (better: idempotent retry), documented in-code.
- **S3 — Migration `down` note claims reinstall recovery (spec reconciliation, WiSaw.cdk).** False on iOS (Keychain persists) — same root as R1's recovery profile.
- All frozen Intent constraints (capture-time signing, SecureStore-only, read-only in upload path, lazy registration, legacy compat, no attestation, surgical diffs, backend doesn't trust uuid) verified **held**.

## Behavior verification

Runtime behavior was NOT exercised against a live backend (no deploy authority; the feature intentionally fails closed until WiSaw.cdk `145ca00` deploys). Narrowed to what could run:

- App suite (`npx jest --watchman=false`, 2026-12-05): **188 passed / 1 failed** — the single failure is the pre-existing flaky `queueWriteLock` (baseline-confirmed during the build's review phase).
- Backend suite (`npx mocha tests/device-bound-capture.js`, 2026-12-05): **48 passing**, including write/no-write behavior on rejection paths.
- Cross-repo integration check re-run (2026-12-05): real app `signCaptureRecord` (via jest on mocked-native crypto) produced vectors; real backend `verifyCaptureHmac`/`canonicalCaptureBytes` accepted video and image records and rejected the cross-type presentation. Scratch files deleted; both trees clean afterwards.
- What remains unverified end-to-end: real SecureStore/Keychain lifecycle on devices (reinstall survival, corrupt-store recovery), offline queue durability across OS eviction, and deployed-backend behavior. Each needs a device + deploy; recorded here so "never checked" stays distinguishable from "checked and clean".

## Previous-retro follow-through

There was no previous retrospective file for this initiative — nothing to follow through on.

## Action items

_(filled in Phase 4)_

## Decision records

_(filled in Phase 4)_

## Acceptance verdict

_(filled in Phase 4)_

## Open questions

_(filled in Phase 5)_
