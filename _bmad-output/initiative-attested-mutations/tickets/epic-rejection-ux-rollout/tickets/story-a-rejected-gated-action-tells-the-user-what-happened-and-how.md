---
id: 1
type: story
title: "A rejected gated action tells the user what happened and how it recovers"
parent: epic-rejection-ux-rollout
covers: [E03-REQ-01, E03-REQ-03, E03-REQ-05]
okrs: [OKR-2]
invariants: [INV-3, INV-5]
context:
  - _bmad-output/initiative-attested-mutations/tickets/epic-rejection-ux-rollout/DESIGN.md
  - _bmad-output/initiative-attested-mutations/tickets/epic-rejection-ux-rollout/EXPERIENCE.md
  - src/utils/gatedMutationLink.js
  - src/utils/deviceAttestation.js
  - src/utils/showToast.js
  - src/screens/PhotosList/upload/photoUploadService.js
  - src/screens/PhotosList/upload/usePhotoUploader.js
after: []
refined: true
hitl: true
risk: medium
---

# A rejected gated action tells the user what happened and how it recovers

## Description

When a gated mutation is rejected with "Device attestation required", the user sees one error toast naming the action-not-saved state and the recovery, and the app auto-relaunches to re-run launch attestation. Queued offline uploads surface the rejection once and stay queued for replay after re-attestation. This is the user-facing half of story 2.1's error contract.

## Requirements

- **S-01 (E03-REQ-01, OKR-2) — Named toast:** WHEN a gated mutation rejects with `isAttestationRequiredError`, the app shall show the settled DESIGN.md toast naming the recovery.
- **S-02 (E03-REQ-05) — Episode relaunch:** IF the session has no failed relaunch cycle, THEN the app shall schedule one `Updates.reloadAsync()` 5s after the toast.
- **S-03 (E03-REQ-05) — Loop breaker:** IF a rejection follows a completed relaunch in-session, THEN the app shall show the still-blocked toast naming manual recoveries.
- **S-03b (E03-REQ-05) — No relaunch loop:** IF a session already burned its relaunch cycle, THEN the app shall not auto-relaunch again that session.
- **S-04 (E03-REQ-01) — Episode dedupe:** WHILE an episode is open, the app shall fire at most one toast and one relaunch across gated flows.
- **S-05 (E03-REQ-03) — Queue variant:** WHEN a queue replay is rejected for attestation, the app shall show the queue toast once and keep the item queued.
- **S-06 (E03-REQ-03) — Check placement:** IF a queue replay rejects for attestation, THEN the app shall recognize it before the generic retry catches fire.
- **S-07 (INV-3) — Loud, never silent:** IF an attestation rejection reaches any main-flow catch, THEN the episode toast shall still fire.

## Invariants & Boundaries

- Binding invariants: `INV-3` (rejection is loud — the app keys off `isAttestationRequiredError`), `INV-5` (launch attestation semantics unchanged: `attestAtLaunch`, challenge TTL, nonce, join grants; the relaunch only re-triggers the existing flow).
- Must not change: `gatedMutationLink.js`'s attachment behavior or the `ATTESTATION_REQUIRED_ERROR` contract (story 2.1, shipped); the error-detail bottom sheet (long-press carries the literal backend message); the queue's persistence format (`PENDING_UPLOADS_KEY`).
- Non-goal: what a revoked user does next beyond naming the recoveries (story 3.2 documents the paths).

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| [S-01] | Gated mutation (e.g. wave edit) rejects with "Device attestation required" (jest, mocked reject link) | Settled main-variant toast shown once; no generic-failure toast for the same rejection | Automated test on the handler |
| [S-02] | First rejection of the session | Exactly one `Updates.reloadAsync()` scheduled at +5s (fake timers) | Automated test |
| [S-03] | Rejection after a completed relaunch cycle in-session | Still-blocked variant shown; no further relaunch scheduled | Automated test |
| [S-04] | Two gated flows reject within one episode | One toast, one scheduled relaunch total | Automated test |
| [S-05] | Queue replay rejected (jest through the `processCompleteUpload` path) | Queue-variant toast once; item still in the `PENDING_UPLOADS_KEY` queue | Automated test through the queue path |
| [S-06] | Same as S-05, inspected | The attestation check runs before the generic retry-exhaustion catch | Code inspection + the S-05 test |
| [S-07] | Any main-flow catch path receives the rejection | Episode toast fires; the flow's own catch presents no success path | Code inspection of main catches + one automated test |
| [OKR-2] | Real device, gated backend, rejection forced (e.g. revoked row) | Toast A/B/C observed; recovery path completed; error-path count vs successful gated mutations within the Passable band | Manual/hitl — user-owned run |

Verify: `npx jest --watchman=false` covers rows S-01..S-07; the OKR-2 row is the user's real-device run after deploying the backend gate by hand.

## References

- parent — _bmad-output/initiative-attested-mutations/tickets/epic-rejection-ux-rollout/epic-rejection-ux-rollout.md, Requirements
- design — _bmad-output/initiative-attested-mutations/tickets/epic-rejection-ux-rollout/DESIGN.md (three toast variants), EXPERIENCE.md (episode contract, cadence, loop breaker, Settled Decisions)
- architecture — _bmad-output/initiative-attested-mutations/tickets/epic-attestation-gate/design-per-mutation-proof-mechanism.md (offline queue: row check at upload time; rejection UX is this epic's)
- source — src/utils/gatedMutationLink.js (`ATTESTATION_REQUIRED_ERROR`, `isAttestationRequiredError` — story 2.1's contract)
- source — src/screens/PhotosList/upload/photoUploadService.js (generic catches the check must precede), src/utils/showToast.js (toast API), src/components/ForceUpdateModal (`Updates.reloadAsync` precedent)

## Notes

- Decision 2026-12-12 (ux-epic pass): the episode model, 5s grace, one-relaunch bound, queue variant, and the three toast copies are settled in EXPERIENCE.md's Settled Decisions table — the builder implements, does not re-decide.
- Assumption: `Updates.reloadAsync()` from the installed `expo-updates ~58.0.22` behaves the same in dev and store builds; if the hitl run shows a difference, it is recorded there — the grace-period timer remains the fallback explanation either way.