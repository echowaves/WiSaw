---
tracker_id: ""
type: epic
title: "Users are told when attestation blocks them, and rollout is safe"
parent: "initiative-attested-mutations"
covers: [CAP-3]
okrs: [OKR-2]
invariants: [INV-3, INV-5]
sources: []
companions: []
after: ["epic-attestation-gate", "epic-app-attaches-proofs"]
refined: true
risk: medium
---

# Users are told when attestation blocks them, and rollout is safe

## Description

When this epic ships, an attestation rejection is no longer a lost action: the user gets the settled rejection experience (the deferred open question), and the rollout to production protects legitimate devices — including in-flight offline uploads and devices mid-identity-migration — after the 2026-12-11 prod attestation outage.

## Outcome

Users whose action is blocked by attestation understand what happened and what recovers it; the fleet-wide rollout does not repeat the outage's stranding failure mode.

## OKRs

| ID | Measure | Baseline | Passable | Good | Excellent | How Measured | Owning Stories |
| --- | --- | --- | --- | --- | --- | --- | --- |
| OKR-2 | User-visible actions lost to attestation rejection | Unmeasured | < 5% of gated actions | < 1% of gated actions | 0% | App error path count vs. successful gated mutation count | 1, 2 |

## Invariants

- **INV-3 — Rejection is loud, not silent:** IF a gated mutation is rejected for attestation reasons, THEN the backend SHALL return an error distinguishable from ordinary mutation failures.
- **INV-5 — Existing attestation semantics unchanged:** This initiative shall not change the challenge TTL, nonce single-use semantics, join-grant behaviour, or gate cases 1–4 in `assertAttestationJoiningAllowed`.

## Requirements

- **E03-REQ-01 (OKR-2) — Named rejection experience:** WHEN the app receives an attestation rejection, it shall show one error toast stating the action was not saved and naming the recovery path.
- **E03-REQ-02 — Deploy order:** The rollout plan shall sequence the backend gate after the proof-carrying app release, with stale-client handling written in.
- **E03-REQ-03 — Queue survives rejection:** WHEN a queued offline upload is rejected for attestation, the item shall remain queued and surface the rejection once.
- **E03-REQ-04 — Stranded-identity recovery documented:** The rollout plan shall name the recovery path for pre-attestation identities per the incident record.
- **E03-REQ-05 — Recovery relaunch:** IF a gated mutation is rejected for attestation, THEN the app shall auto-relaunch to re-run launch attestation.

## Done when

- A user whose gated action is rejected with "Device attestation required" sees one error toast naming the action-not-saved state and the recovery, and the app auto-relaunches to re-attest (jest + real-device hitl run; OKR-2 Passable).
- The rollout plan names the deploy order (app release before backend gate), the stale-client story, and the pre-attestation-identity recovery path (verifyIdentity / detach-and-re-attach), informed by the 2026-12-11 incident record.
- A queued offline upload rejected for attestation stays queued, surfaces one toast, and replays after re-attestation (jest through the queue path).

## Boundaries

- Non-goal: the backend gate and proof format — owned by epic-attestation-gate.
- Non-goal: silent launch attestation's fail-soft design — unchanged; this epic covers only the user-facing consequence of a blocked action.
- Touch point: deployment ordering — user-owned manual releases in both repos; this epic only writes the order into its plan.

## References

- parent — initiative-attested-mutations.md, sections Capabilities / Invariants / Done when
- incident — ../WiSaw.cdk/_bmad-output/incident-2026-12-11-launch-attestation-prod-outage.md, rollout safety constraint
- source — src/screens/PhotosList upload queue (offline-queued posts)

## Notes

- Open question (UX, owner user/Sally, deferred 2026-12-12 by user): what the user experiences when a gated mutation is rejected — the action is lost, so silent-by-design launch attestation does not cover this path; toast vs. blocking CTA vs. auto-relaunch. Settled inside this epic before its stories are planned.
- Decision 2026-12-12: the UX question stays open until this epic is taken up; it does not block slicing or E01/E02.
- Decision 2026-12-12 (user): rejection UX settled — error toast naming the recovery (action not saved + how it comes back) plus auto-relaunch to re-run launch attestation. Drives E03-REQ-01/-01b.
- Assumption: auto-relaunch reuses the existing silent launch-attestation flow (`src/utils/deviceAttestation.js`); its semantics stay unchanged (INV-5) — the relaunch is a recovery trigger, not a new attestation path.
- Assumption: OKR-2 measurement = error-path count vs. successful gated mutation count as written; no new instrumentation beyond what story 1's verification exercises — counted from the app's existing error toasts in the real-device run, not a telemetry build.
- Source conflict check: none — the incident record's rollout guidance and the design record's queued-upload row-check semantics agree with E03-REQ-02/-03; no Requirements line contradicts shipped code.