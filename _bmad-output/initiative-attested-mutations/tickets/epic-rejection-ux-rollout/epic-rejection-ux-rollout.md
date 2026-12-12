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
refined: false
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
| OKR-2 | User-visible actions lost to attestation rejection | Unmeasured | < 5% of gated actions | < 1% of gated actions | 0% | App error path count vs. successful gated mutation count | TBD |

## Invariants

- **INV-3 — Rejection is loud, not silent:** IF a gated mutation is rejected for attestation reasons, THEN the backend SHALL return an error distinguishable from ordinary mutation failures.
- **INV-5 — Existing attestation semantics unchanged:** This initiative shall not change the challenge TTL, nonce single-use semantics, join-grant behaviour, or gate cases 1–4 in `assertAttestationJoiningAllowed`.

## Requirements

<!-- Settled when refined: E03-REQ-xx for REQ-07 plus the rollout guardrails (order of backend/app deploys, stale-client handling, offline queue behavior on rejection). -->

## Done when

- The rejection UX question is settled and implemented; a user whose gated action is rejected sees the settled experience and the action's recovery path is documented (OKR-2 Passable).
- The deploy order (backend gate live vs. app release) is written into the plan with the stale-client story answered, informed by the 2026-12-11 incident record.
- Queued offline uploads survive a rejection-and-reattestation cycle per the settled freshness rule.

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