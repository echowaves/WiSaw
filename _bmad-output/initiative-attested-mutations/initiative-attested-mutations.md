---
tracker_id: ""
type: initiative
title: "Every state-mutating backend call is provably from an attested device"
parent: ""
covers: []
okrs: []
sources:
  - _bmad-output/initiative-feed-targeting-from-lists/brainstorm-real-device-only-backend-requests/brainstorm.html
  - _bmad-output/initiative-feed-targeting-from-lists/plan-attestation-join-and-gated-reset.md
  - _bmad-output/initiative-feed-targeting-from-lists/plan-device-attestation-at-launch.md
companions: []
after: []
status: in-progress
# status: in-progress | done | dropped  (added when the first child starts)
risk: high
---

<!-- Container contract: hold only the reconciled contract — Outcome, OKRs, verbatim Capabilities (`INIT-01..`, `CAP-N`, `E01..`), EARS Invariants, `Done when`, Boundaries, typed `References`, and `Notes`. Keep full PRD prose, journeys, and architecture backlinked in `sources:` or `companions:`. -->

# Every state-mutating backend call is provably from an attested device

## Description

The app currently attests the device once per launch and stores the result in `DeviceAttestations`, but no state-changing GraphQL mutation checks that record — a stolen API key or a tampered fork can post, delete, comment, join, and register as any identity. This initiative binds every state-mutating backend call to the device's current attestation so that only calls originating from a legitimate, attested mobile device can modify backend state. The change spans both repos on one shared branch name; each repo's BMad history carries its own half.

## Outcome

The backend refuses every state mutation that does not carry a verifiable device attestation bound to the acting identity, so spoofed or tampered clients can no longer modify backend state.

## OKRs

| ID | Measure | Baseline | Passable | Good | Excellent | How Measured | Owning Children |
| --- | --- | --- | --- | --- | --- | --- | --- |
| OKR-1 | State mutations from unattested devices reach the backend | 100% accepted | 0% accepted | 0% accepted | 0% accepted | Backend test suite + production log audit after rollout | E01, E02, E03 |
| OKR-2 | User-visible actions lost to attestation rejection | Unmeasured | < 5% of gated actions | < 1% of gated actions | 0% | App error toast count vs. successful gated mutation count | E03 |
| OKR-3 | Legitimate attested device gate pass rate | N/A | > 95% | > 99% | 100% | Backend test suite + real-device acceptance | E01, E02 |

## Capabilities

| ID | Capability / Workstream | Owning Children | OKRs Moved |
| --- | --- | --- | --- |
| CAP-1 | Backend mutation gate — server-side enforcement binding every state mutation to a live attestation record | E01 | OKR-1, OKR-3 |
| CAP-2 | App-side proof attachment — device attaches its attestation proof to every outgoing mutation without user interaction | E02 | OKR-3 |
| CAP-3 | Rejection UX and operational safety — user-facing error handling and rollout safeguards for attestation-gated mutations | E03 | OKR-1, OKR-2 |

## Invariants

- **INV-1 — Attestation gate is comprehensive:** The backend shall enforce the attestation gate on every state-changing GraphQL mutation, including `createContactForm` and `createAbuseReport`.
- **INV-2 — Sole exemption is the escape hatch:** The backend shall exempt `revokeDeviceAttestation` from the attestation gate unconditionally.
- **INV-3 — Rejection is loud, not silent:** IF a gated mutation is rejected for attestation reasons, THEN the backend SHALL return an error distinguishable from ordinary mutation failures.
- **INV-4 — No user interaction for proof attachment:** The app shall attach the attestation proof to outgoing mutations without prompting the user.
- **INV-5 — Existing attestation semantics unchanged:** This initiative shall not change the challenge TTL, nonce single-use semantics, join-grant behaviour, or gate cases 1–4 in `assertAttestationJoiningAllowed`.

## Done when

- A backend test suite confirms that every state mutation in the schema rejects a request with no attestation proof, rejects a request whose proof does not match the acting identity's live `DeviceAttestations` row, and accepts a request carrying a valid proof (OKR-1 Passable, OKR-3 Good).
- `revokeDeviceAttestation` succeeds regardless of the caller's attestation state (backend test).
- The app attaches a proof to every gated mutation call site; jest tests confirm the proof field is present and correctly shaped on each mutation (OKR-3 Passable).
- A real-device run completes at least one gated mutation successfully and surfaces a clear error toast when the attestation record is absent or stale (OKR-2 Passable, INV-3, INV-4).
- Both repos carry a `feat/attested-mutations` branch with passing tests, no new lint findings above baseline, and their own BMad plan record.

## Boundaries

- Non-goal: changing the launch attestation flow, challenge TTL, nonce semantics, or join-grant behaviour — those are unchanged and tested separately.
- Non-goal: hardware attestation upgrade (App Attest / Play Integrity as a stronger gate layer) — this initiative binds existing attestation records to mutations; the proof-exchange mechanism for per-mutation assertions is a design decision within CAP-1/CAP-2, not a new attestation standard.
- Non-goal: `updateSecret` rotation semantics — the existing attestation-preserving rotation is unchanged.
- Non-goal: vendored `src/zxcvbn.js`, `ios/`, `android/`, or any deploy command.
- Touch point: `../WiSaw.cdk` — backend gate implemented in the WiSaw.cdk session (user-authorized from this session on 2026-12-11, same precedent as `plan-attestation-reset-on-secret-change`); WiSaw.cdk carries its own BMad plan.

## References

- brainstorm — _bmad-output/initiative-feed-targeting-from-lists/brainstorm-real-device-only-backend-requests/brainstorm.html, 2026-12-03 real-device-only session
- plan — _bmad-output/initiative-feed-targeting-from-lists/plan-attestation-join-and-gated-reset.md, deferred boundary "No per-mutation deviceUUID enforcement — next initiative"
- plan — _bmad-output/initiative-feed-targeting-from-lists/plan-device-attestation-at-launch.md, launch attestation flow (unchanged)
- incident — ../WiSaw.cdk/_bmad-output/incident-2026-12-11-launch-attestation-prod-outage.md, prod attestation outage (rollout safety constraint)
- source — ../WiSaw.cdk/lambda-fns/controllers/attestation/_attestation.ts, gate and assertion helpers
- source — ../WiSaw.cdk/lambda-fns/controllers/attestation/recordDeviceAttestation.ts, iOS publicKey storage (per-mutation assertion candidate)
- source — ../WiSaw.cdk/migrations/20261206120001-create-device-attestations.js, DeviceAttestations table shape
- source — src/utils/deviceAttestation.js, app-side attestation util (launch flow; "binding existing mutations is a later epic")

## Notes

- Assumption: "attested" means an unrevoked current `DeviceAttestations` row matching the mutation's identity and deviceUUID, mirroring the existing `resetSecret` gate semantics; no new TTL introduced.
- Open question (UX, owner user/Sally): what the user experiences when a gated mutation is rejected — the action is lost, so silent-by-design launch attestation does not cover this path; toast vs. blocking CTA vs. auto-relaunch undecided.
- Open question (arch, spike candidate): per-mutation proof mechanism — iOS has a stored App Attest publicKey enabling per-mutation assertions; Android rows hold no credential and Play Integrity is point-in-time and network-bound; a server-issued post-attestation session ticket is the unifying alternative.
- Open question (arch): the offline photo upload queue posts photos captured earlier; any per-mutation proof freshness bound must define what happens to queued uploads on devices that re-attested or were revoked while offline.
- Decision 2026-12-11: scope = all mutations; sole exemption `revokeDeviceAttestation`; hard-fail enforcement (no log-only phase); branch `feat/attested-mutations` from each repo's current main in both repos.
- Decision 2026-12-11: backend work executed directly from this session (prompt-only default overridden, same precedent as `plan-attestation-reset-on-secret-change`); each repo carries its own BMad plan.