---
tracker_id: ""
type: epic
title: "Backend refuses unattested state mutations"
parent: "initiative-attested-mutations"
covers: [CAP-1]
okrs: [OKR-1, OKR-3]
invariants: [INV-1, INV-2, INV-3, INV-5]
sources:
  - _bmad-output/initiative-attested-mutations/initiative-attested-mutations.md
companions: []
after: []
status: done
refined: true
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
| OKR-1 | State mutations from unattested devices reach the backend | 100% accepted | 0% accepted | 0% accepted | 0% accepted | Backend test suite + production log audit after rollout | 2 |
| OKR-3 | Legitimate attested device gate pass rate | N/A | > 95% | > 99% | 100% | Backend test suite + real-device acceptance | 2 |

## Invariants

- **INV-1 — Attestation gate is comprehensive:** The backend shall enforce the attestation gate on every state-changing GraphQL mutation, including `createContactForm` and `createAbuseReport`.
- **INV-2 — Sole exemption is the escape hatch:** The backend shall exempt `revokeDeviceAttestation` from the attestation gate unconditionally.
- **INV-3 — Rejection is loud, not silent:** IF a gated mutation is rejected for attestation reasons, THEN the backend SHALL return an error distinguishable from ordinary mutation failures.
- **INV-5 — Existing attestation semantics unchanged:** This initiative shall not change the challenge TTL, nonce single-use semantics, join-grant behaviour, or gate cases 1–4 in `assertAttestationJoiningAllowed`.

## Requirements

- **E01-REQ-01 — Gate covers every mutation:** WHEN a state-changing GraphQL mutation other than `revokeDeviceAttestation` arrives, THEN the backend shall verify a live device attestation proof before applying it.
- **E01-REQ-02 — Proof binds device to identity (OKR-1):** WHEN a mutation presents a proof, THEN the backend shall verify it binds the presenting device to the acting identity's live attestation record.
- **E01-REQ-03 — Mechanism is decided:** WHEN the proof mechanism is settled, THEN the design record shall pin the wire format, verification rule, freshness bound, and offline-queue behavior.
- **E01-REQ-04 (OKR-1) — Rejection is distinguishable:** IF a gated mutation lacks a valid proof, THEN the backend shall reject it with an error distinguishable from ordinary mutation failures.
- **E01-REQ-05 (OKR-3) — Attested devices pass:** WHEN an attested device presents a valid proof, THEN the backend shall accept its gated mutations.
- **E01-REQ-06 — Revoke stays callable:** The backend shall execute `revokeDeviceAttestation` regardless of the caller's attestation state.
- **E01-REQ-07 — Existing suites stay green:** WHEN gated mutations ship, THEN launch-attestation, join-grant, and gated-reset behavior shall stay compatible with the shipped suites.

## Story Coverage Matrix

| Story | Chunky Vertical Slice | Requirements Covered | Binding Invariants | OKRs Moved |
| --- | --- | --- | --- | --- |
| **1** | Spike — settled per-mutation proof mechanism (design record) | E01-REQ-03 | — | — |
| **2** | Backend enforces the gate on every gated mutation | E01-REQ-01, E01-REQ-02, E01-REQ-04, E01-REQ-05, E01-REQ-06, E01-REQ-07 | INV-1, INV-2, INV-3, INV-5 | OKR-1, OKR-3 |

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

- Decision 2026-12-11: branch `feat/attested-mutations` cut from each repo's current main; hard-fail enforcement, no log-only phase.
- Decision 2026-12-12: refined in this session (user chose in-session spike over a dedicated arch-epic chat); the proof-mechanism and offline-freshness questions are owned by spike 1 (E01-REQ-03) and no longer block refinement.