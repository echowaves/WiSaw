---
tracker_id: ""
type: epic
title: "Backend refuses unattested state mutations"
parent: "initiative-attested-mutations"
covers: [CAP-1]
okrs: [OKR-1, OKR-3]
invariants: [INV-1, INV-2, INV-3, INV-5]
sources: []
companions: []
after: []
refined: false
risk: high
---

# Backend refuses unattested state mutations

## Description

When this epic ships, the backend verifies a live device attestation for every state-changing GraphQL mutation except `revokeDeviceAttestation`, and rejects unproven requests with an error distinguishable from ordinary failures. The per-mutation proof mechanism itself (per-mutation assertion vs. post-attestation session ticket) is an open design question this epic settles first — see Notes.

## Outcome

Spoofed or tampered clients can no longer modify backend state: every gated mutation requires a proof bound to the acting identity's current `DeviceAttestations` record.

## OKRs

| ID | Measure | Baseline | Passable | Good | Excellent | How Measured | Owning Stories |
| --- | --- | --- | --- | --- | --- | --- | --- |
| OKR-1 | State mutations from unattested devices reach the backend | 100% accepted | 0% accepted | 0% accepted | 0% accepted | Backend test suite + production log audit after rollout | TBD |
| OKR-3 | Legitimate attested device gate pass rate | N/A | > 95% | > 99% | 100% | Backend test suite + real-device acceptance | TBD |

## Invariants

- **INV-1 — Attestation gate is comprehensive:** The backend shall enforce the attestation gate on every state-changing GraphQL mutation, including `createContactForm` and `createAbuseReport`.
- **INV-2 — Sole exemption is the escape hatch:** The backend shall exempt `revokeDeviceAttestation` from the attestation gate unconditionally.
- **INV-3 — Rejection is loud, not silent:** IF a gated mutation is rejected for attestation reasons, THEN the backend SHALL return an error distinguishable from ordinary mutation failures.
- **INV-5 — Existing attestation semantics unchanged:** This initiative shall not change the challenge TTL, nonce single-use semantics, join-grant behaviour, or gate cases 1–4 in `assertAttestationJoiningAllowed`.

## Requirements

<!-- Settled when refined: E01-REQ-xx for REQ-01, REQ-02, REQ-03, REQ-05, REQ-06 plus the mechanism's own failure paths. -->

## Done when

- The backend test suite proves every gated mutation rejects a proofless request, rejects a proof not matching the identity's live record, and accepts a valid proof; `revokeDeviceAttestation` passes with any attestation state (OKR-1 Passable, OKR-3 Good).
- The proof mechanism decision is recorded (ADR or plan) and the WiSaw.cdk `_bmad-output` carries this epic's backend plan.
- Launch attestation, join-grant, and gated-reset suites stay green untouched (INV-5).

## Boundaries

- Non-goal: app-side proof attachment — owned by epic-app-attaches-proofs.
- Non-goal: rejection UX — owned by epic-rejection-ux-rollout.
- Non-goal: changes to challenge TTL, nonce semantics, join grants, or `assertAttestationJoiningAllowed` cases 1–4.
- Touch point: `../WiSaw.cdk` — the gate implementation lands there, driven from the WiSaw session (user-authorized 2026-12-11); WiSaw.cdk's `_bmad-output` carries the repo-local execution plan for this epic's backend half.

## References

- parent — initiative-attested-mutations.md, sections Capabilities / Invariants / Done when
- source — ../WiSaw.cdk/lambda-fns/controllers/attestation/_attestation.ts
- source — ../WiSaw.cdk/lambda-fns/controllers/attestation/recordDeviceAttestation.ts, iOS publicKey storage
- source — ../WiSaw.cdk/migrations/20261206120001-create-device-attestations.js
- source — _bmad-output/initiative-feed-targeting-from-lists/plan-attestation-join-and-gated-reset.md, deferred boundary "No per-mutation deviceUUID enforcement — next initiative"
- incident — ../WiSaw.cdk/_bmad-output/incident-2026-12-11-launch-attestation-prod-outage.md

## Notes

- Open question (arch, spike candidate): per-mutation proof mechanism — iOS stores an App Attest publicKey enabling per-mutation assertions; Android holds no row credential and Play Integrity is point-in-time; a server-issued post-attestation session ticket unifies both. This decision gates app-side wiring and must be settled before the first gate story is built.
- Open question (arch): the offline photo upload queue posts photos captured earlier; any proof freshness bound must define what happens to queued uploads across re-attestation or revocation while offline.
- Decision 2026-12-11: branch `feat/attested-mutations` cut from each repo's current main; hard-fail enforcement, no log-only phase.