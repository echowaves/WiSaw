---
tracker_id: ""
type: epic
title: "App carries its attestation proof on every mutation"
parent: "initiative-attested-mutations"
covers: [CAP-2]
okrs: [OKR-3]
invariants: [INV-3, INV-4]
sources: []
companions: []
after: ["epic-attestation-gate"]
refined: false
risk: medium
---

# App carries its attestation proof on every mutation

## Description

When this epic ships, every gated mutation the app issues carries its device attestation proof — attached centrally (one hook on the shared Apollo link or client) rather than at ~30 call sites — without prompting the user, so a legitimate attested device passes the backend gate on every action.

## Outcome

Legitimate users never notice the gate: their photos, waves, comments, friendships, and identity operations all carry a valid proof and succeed unchanged (OKR-3 Good).

## OKRs

| ID | Measure | Baseline | Passable | Good | Excellent | How Measured | Owning Stories |
| --- | --- | --- | --- | --- | --- | --- | --- |
| OKR-3 | Legitimate attested device gate pass rate | N/A | > 95% | > 99% | 100% | Backend test suite + real-device acceptance | TBD |

## Invariants

- **INV-3 — Rejection is loud, not silent:** IF a gated mutation is rejected for attestation reasons, THEN the backend SHALL return an error distinguishable from ordinary mutation failures.
- **INV-4 — No user interaction for proof attachment:** The app shall attach the attestation proof to outgoing mutations without prompting the user.

## Requirements

<!-- Settled when refined: E02-REQ-xx for REQ-04 plus the proof lifecycle (acquisition, refresh, absent-proof behavior on unsupported platforms). -->

## Done when

- Jest tests confirm the proof field is attached and correctly shaped on every gated mutation the app issues, including the offline photo upload queue path.
- A real-device run completes gated mutations end to end against the gated backend (OKR-3 Passable).
- Unsupported platforms (simulator/web) degrade per the settled rule without crashing or silently dropping actions.
- Lint on changed files shows no new findings vs. baseline.

## Boundaries

- Non-goal: the proof mechanism itself — settled by epic-attestation-gate; this epic consumes its wire format.
- Non-goal: what the user sees on rejection — owned by epic-rejection-ux-rollout (this epic only guarantees the error is distinguishable and not silently swallowed).
- Non-goal: per-call-site refactors of the ~30 mutation call sites; the attachment point must be central.

## References

- parent — initiative-attested-mutations.md, sections Capabilities / Invariants / Done when
- source — src/consts.js, central gqlClient with authLink/httpLink (attachment point candidate)
- source — src/utils/deviceAttestation.js, launch attestation flow and stored record
- source — src/screens/PhotosList upload queue (offline-queued photo posts)

## Notes

- Waits on epic-attestation-gate because: the proof wire format and verification rule decide what the app attaches.
- Decision 2026-12-12: attachment must be central (one link/client hook), not per call site — recorded to keep the ~30 existing reducers untouched.