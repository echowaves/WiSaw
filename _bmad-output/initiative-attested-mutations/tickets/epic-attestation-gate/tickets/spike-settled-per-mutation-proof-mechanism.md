---
id: 1
type: spike
title: "Settled per-mutation proof mechanism"
parent: epic-attestation-gate
covers: [E01-REQ-03]
after: []
refined: true
hitl: true
risk: medium
---

# Settled per-mutation proof mechanism

## Description

Teams know exactly what proof the app attaches to a mutation and how the backend verifies it, written as one design record ready to code against.

## Requirements

- **E01-REQ-03 — Mechanism is decided:** WHEN the proof mechanism is settled, THEN the design record shall pin the wire format, verification rule, freshness bound, and offline-queue behavior.

## Invariants & Boundaries

- Binding invariants: none directly; the record must not conflict with `INV-5` (existing attestation semantics unchanged).
- Must not change: the launch attestation flow, challenge TTL, nonce single-use semantics, or join-grant behaviour — the spike only decides what rides on ordinary mutations.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| [E01-REQ-03] | Spike run to completion | A design record file exists naming: (a) the wire format (field(s) carrying proof + deviceUUID on gated mutations), (b) the server verification rule against current storage, (c) the freshness bound and its effect on the offline upload queue, (d) the Android story (no row-side credential) — and the user accepted the record | Artifact review; the record lives under `_bmad-output/initiative-attested-mutations/` and story 2 cites it in `context:` |

Verify: A non-builder can read the design record and state exactly what the app sends and what the backend checks, with no remaining "or" choices.

## References

- parent — _bmad-output/initiative-attested-mutations/tickets/epic-attestation-gate/epic-attestation-gate.md, section Requirements
- source — ../WiSaw.cdk/lambda-fns/controllers/attestation/recordDeviceAttestation.ts (iOS publicKey storage; the per-mutation assertion candidate)
- source — ../WiSaw.cdk/lambda-fns/controllers/attestation/_attestation.ts (gate helpers, row-check patterns the verification rule would reuse)
- source — ../WiSaw.cdk/migrations/20261206120001-create-device-attestations.js (DeviceAttestations shape)
- source — src/screens/PhotosList upload queue (offline-queued photo posts the freshness bound must cover)

## Notes

- Decision 2026-12-12: spike runs in-session (user chose in-session refinement over a dedicated arch-epic chat); the options to weigh are per-mutation platform assertions (iOS stored-publicKey assertion; Android re-check) vs. a server-issued post-attestation session ticket bound to deviceUUID.
- The record must state which identity fields a mutation's proof authorizes (acting uuid, target-resource ownership) so story 2's rejection cases are derivable.
