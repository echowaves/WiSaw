---
id: 2
type: story
title: "Backend enforces the gate on every gated mutation"
parent: epic-attestation-gate
covers: [E01-REQ-01, E01-REQ-02, E01-REQ-04, E01-REQ-05, E01-REQ-06, E01-REQ-07]
okrs: [OKR-1, OKR-3]
invariants: [INV-1, INV-2, INV-3, INV-5]
after: [1]
refined: true
hitl: false
risk: high
context:
  - _bmad-output/initiative-attested-mutations/tickets/epic-attestation-gate/design-per-mutation-proof-mechanism.md
---

# Backend enforces the gate on every gated mutation

## Description

Every state-changing mutation except `revokeDeviceAttestation` is verified against the settled proof mechanism: requests without a valid proof bound to the acting identity are rejected with a distinguishable error, and attested devices pass unchanged. Implements the mechanism spike 1 settles.

## Requirements

- **E01-REQ-01 — Gate covers every mutation:** WHEN a state-changing GraphQL mutation other than `revokeDeviceAttestation` arrives, THEN the backend shall verify a live device attestation proof before applying it.
- **E01-REQ-02 — Proof binds device to identity (OKR-1):** WHEN a mutation presents a proof, THEN the backend shall verify it binds the presenting device to the acting identity's live attestation record.
- **E01-REQ-04 (OKR-1) — Rejection is distinguishable:** IF a gated mutation lacks a valid proof, THEN the backend shall reject it with an error the app can distinguish from ordinary mutation failures.
- **E01-REQ-05 (OKR-3) — Attested devices pass:** WHEN an attested device presents a valid proof, THEN the backend shall accept its gated mutations.
- **E01-REQ-06 — Revoke stays callable:** The backend shall execute `revokeDeviceAttestation` regardless of the caller's attestation state.
- **E01-REQ-07 — Existing suites stay green:** WHEN gated mutations ship, THEN launch-attestation, join-grant, and gated-reset behavior shall stay compatible with the shipped suites.

## Invariants & Boundaries

- Binding invariants: `INV-1` (gate is comprehensive), `INV-2` (revoke is the sole exemption), `INV-3` (rejection is a distinguishable error), `INV-5` (existing attestation semantics unchanged).
- Must not change: challenge TTL, nonce single-use semantics, join-grant behaviour, `assertAttestationJoiningAllowed` cases 1–4, or any mutation's existing argument/payload contract beyond the added proof fields.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| [E01-REQ-01] | Each gated mutation called with no proof fields (mocha psql-stub suite) | Rejected before any state mutation; DB shows zero writes | Automated test per mutation family |
| [E01-REQ-02] | Proof for device A presented on a mutation acting as identity B | Rejected; no state change | Negative test |
| [E01-REQ-04] | Any gated-mutation rejection | Error carries the distinguishable attestation code, not a generic failure | Test asserts the error shape |
| [E01-REQ-05] | Attested device presents a valid proof on its gated mutation | Mutation applies normally | Automated test |
| [E01-REQ-06] | `revokeDeviceAttestation` with no proof, expired record, or revoked record | Executes (idempotent true), attestation state irrelevant | Test with each state |
| [E01-REQ-07] | Existing attestation suites run unchanged | `tests/device-attestation.js` and the secrets suites pass untouched | Full mocha suite run |

Verify: The backend mocha suite alone demonstrates all four rows of the epic's Done-when (proofless rejected, mismatch rejected, valid accepted, revoke exempt); a non-builder runs `npx mocha --exit --require @babel/register tests/device-attestation.js` in WiSaw.cdk.

## References

- parent — _bmad-output/initiative-attested-mutations/tickets/epic-attestation-gate/epic-attestation-gate.md, section Requirements
- architecture — spike 1's design record (path pinned in the spike's output; added to `context:` at pickup)
- source — ../WiSaw.cdk/lambda-fns/index.ts (resolver wiring; the gate's insertion point)
- source — ../WiSaw.cdk/graphql/schema.graphql (mutation arguments — proof fields ride here)
- source — ../WiSaw.cdk/tests/device-attestation.js (suite the new cases extend; INV-5's baseline)

## Notes

- Waits on spike 1 because: the wire format and verification rule are the story's implementation contract — settled 2026-12-12 (Option B, accepted); see References and the design record in `context:`.
- Decision 2026-12-12: the gate is one shared guard helper invoked by every gated resolver (complexity-8 discipline), not per-controller copies. Landed as a single dispatcher enforcement point in `lambda-fns/index.ts` (WiSaw.cdk `b17d5e1`) — resolver signatures untouched.
- Decision 2026-12-12: scope renegotiated with the user twice before building — final set 30 gated / 6 exempt of 36 (exemptions: revoke, both bootstrap attestation mutations, `_notifyPhotoUploadComplete`, `registerSecret`, `verifyIdentity`); `deleteFriendship` gained the missing `uuid: String!` (bug fix). Record of truth: `../WiSaw.cdk/_bmad-output/plan-attested-mutations-backend-gate.md` (Change Log).
