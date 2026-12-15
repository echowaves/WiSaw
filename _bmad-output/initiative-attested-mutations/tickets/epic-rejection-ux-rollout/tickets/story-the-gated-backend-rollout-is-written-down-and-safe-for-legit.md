---
id: 2
type: story
title: "The gated-backend rollout is written down and safe for legitimate devices"
parent: epic-rejection-ux-rollout
covers: [E03-REQ-02, E03-REQ-04]
okrs: []
invariants: [INV-5]
context:
  - ../WiSaw.cdk/_bmad-output/incident-2026-12-11-launch-attestation-prod-outage.md
  - _bmad-output/initiative-attested-mutations/tickets/epic-attestation-gate/design-per-mutation-proof-mechanism.md
  - _bmad-output/initiative-attested-mutations/tickets/epic-app-attaches-proofs/epic-app-attaches-proofs.md
after: []
refined: true
hitl: true
risk: low
---

# The gated-backend rollout is written down and safe for legitimate devices

## Description

The rollout plan sequences the backend gate after the proof-carrying app release, answers what happens to stale clients during the gap, and names the recovery path for pre-attestation identities — all from the 2026-12-11 incident evidence. The plan is a document; the releases themselves stay user-owned.

## Requirements

- **S-01 (E03-REQ-02) — Deploy order:** The plan shall state the backend gate deploys only after the proof-carrying app release ships.
- **S-01b (E03-REQ-02) — Order reason:** The plan shall record why: the gate hard-fails proofless requests, so gate-first strands every current client.
- **S-02 (E03-REQ-02) — Half-shipped behavior:** The plan shall describe every half-shipped combination: updated app on old backend (AppSync validation errors) and old app on new backend (distinguishable rejections).
- **S-03 (E03-REQ-02) — Both-halves verification:** The plan shall state that attestation works only with both halves shipped, correcting the incident's inert shorthand against the schema facts.
- **S-04 (E03-REQ-04) — Stranded recovery named:** The plan shall name both recoveries for pre-attestation identities: Re-verify Identity, or detach-and-re-attach.
- **S-04b (E03-REQ-04) — Residual named:** The plan shall name the forgotten-secret residual (old identity unreadable; new identity available).
- **S-05 (INV-5) — No semantics drift:** The plan shall assert no attestation semantics change (TTL, nonce, grants, gate cases 1–4).

## Invariants & Boundaries

- Binding invariants: `INV-5` (existing attestation semantics unchanged).
- Must not change: any code; any deploy. Releases are user-owned manual actions in both repos (AGENTS.md policy) — this story only writes the order down.
- Non-goal: re-testing the backend gate (epic-attestation-gate, done) and the app's attachment (epic-app-attaches-proofs, story 2.1).

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| [S-01] | Plan document read | Deploy order stated with the hard-fail reason | Inspection of the plan |
| [S-02] | Plan document read | Both half-shipped combinations' behavior stated | Inspection |
| [S-03] | Plan document read | Works-only-with-both statement present, incident shorthand corrected | Inspection |
| [S-04] | Plan document read | Both recovery paths + forgotten-secret residual named | Inspection |
| [S-05] | Plan document read | Explicit no-semantics-change assertion | Inspection |
| [hitl] | User performs the rollout | Order followed; no stranding observed on the user's devices; OKR-2 measurement inputs collected | Manual — user-owned |

Verify: the plan exists at `_bmad-output/initiative-attested-mutations/tickets/epic-rejection-ux-rollout/plan-gated-backend-rollout.md` (written by `bmad-build` for this story) and contains S-01..S-05; the rollout itself is the user's.

## References

- parent — _bmad-output/initiative-attested-mutations/tickets/epic-rejection-ux-rollout/epic-rejection-ux-rollout.md, Requirements
- incident — ../WiSaw.cdk/_bmad-output/incident-2026-12-11-launch-attestation-prod-outage.md (resolution path `verifyIdentity`; deploy note; stranded-identity scope; forgotten-secret residual)
- architecture — _bmad-output/initiative-attested-mutations/tickets/epic-attestation-gate/design-per-mutation-proof-mechanism.md (hard-fail decision 2026-12-11: no log-only phase)
- source — src/screens/Secret (Re-verify Identity action landed in `c5b442e2`; detach path)

## Notes

- Decision 2026-12-12: the plan is the deliverable; executing the rollout is a dated user activity, recorded here when it happens.
- Decision 2026-12-12 (build-time correction): the schema facts falsified the original head-start assumption — the pre-gate schema lacks the 30 gated `deviceUUID` declarations and WiSaw.cdk `b17d5e1` ships arguments + guard together, so neither half can soak against the other; app and gate deploy as one window, app first by minutes. S-02/S-03 lines and the plan's order rationale corrected accordingly.
- Assumption: OTA/app-store release timing bounds exposure; the residual old-app tail after the gate deploys sees distinguishable rejections, recoverable by updating — acceptable, and the plan says so.