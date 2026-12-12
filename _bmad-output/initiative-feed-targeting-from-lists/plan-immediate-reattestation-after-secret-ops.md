---
title: 'Immediate device re-attestation after secret set, reset, and detach'
type: feature
ticket: ''
created: '2026-12-10'
status: built
baseline_revision: 'WiSaw 383413326459da681c811e67ef47be01b21bdf06; WiSaw.cdk 168f1749f9e982bfd39b3a7055207f5bec5dd8ba'
route: 'full'
route_source: 'auto'
risk: 'high'
review: 'quick'
review_source: 'pinned'
lenses_ran: ['quick']
review_loop_iteration: 0
context:
  - _bmad-output/initiative-feed-targeting-from-lists/plan-attestation-join-and-gated-reset.md
  - _bmad-output/initiative-feed-targeting-from-lists/plan-attestation-reset-on-secret-change.md
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Device attestation is re-issued only at app launch (`attestAtLaunch` is the sole trigger, called from `app/_layout.tsx`). After a secret operation the device stays unattested until the user restarts: register (set) clears the local record and waits for next launch — a joining device holds only a 24 h grant meanwhile; detach abandons the identity and waits for next launch under the fresh uuid; forgotten-secret reset keeps whatever row existed with no fresh proof.

**Approach (user decision 2026-12-10 — renegotiates decision 4 of plan-reset-secret-with-secret-param):** after a SUCCESSFUL `registerSecret`, `resetSecret`, or `detachIdentity`, the app immediately re-runs the silent attestation flow for the resulting identity in the same session. The existing backend contract is sufficient (challenge + record are callable any time; the join grant vouches a joining device; reset's gate is satisfied by the pre-existing row) — no backend change. Success signal: a passing secret op is followed by a recorded attestation (or a logged silent deferral) without an app restart.

## Boundaries & Constraints

**Always:**
- Re-attestation stays silent and fail-soft: never throws into the secret-op flow, never toasts, never blocks it; failure defers to next launch exactly as today.
- The re-issued attestation carries no nick/secret (decision 2026-12-10 stands); credentials travel only through the server-side join grant written at registerSecret.
- Launch-time attestation and its in-flight dedup stay unchanged; the immediate call reuses `attestAtLaunch` (same `inFlight` map dedups a concurrent launch retry).
- Backend repo untouched; this change is app-only on `feat/device-bound-capture` in both repo checkouts' app side.
- Max cyclomatic complexity 8; lint changed files against the baseline.

**Never:**
- No new GraphQL mutation, no backend schema/controller change, no new secure-store key.
- No change to `updateSecret` (rotation intentionally keeps the attestation — prior frozen decision).
- No change to the joining gate, challenge TTL, nonce semantics, or `revokeDeviceAttestation`.
- No credential re-prompt UX; no relaxing of any server gate for the immediate call.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| IMM-1 | Set (register) then re-attest | `registerSecret` succeeds (new or joined identity) | Local record already cleared; `attestAtLaunch(returnedUuid)` runs now — challenge→attest→record→save under the new identity | Failure logs + clears record; next launch retries (unchanged contract) |
| IMM-2 | Reset then re-attest | `resetSecret` returns true (identity kept) | Record cleared FIRST, then `attestAtLaunch(uuid)` re-issues a fresh proof; no revoke (row kept for authorization already spent) | Same fail-soft deferral as IMM-1 |
| IMM-3 | Detach then re-attest | `detachIdentity` completed (fresh uuid minted, record cleared, old uuid revoked) | `attestAtLaunch(freshUuid)` runs now under the fresh identity | Same fail-soft deferral as IMM-1 |
| IMM-4 | Failed secret op | Mutation rejected / gate aborts | No attestation call — the failed path changes nothing | Unchanged error toasts + rethrow |
| IMM-5 | Unsupported platform / no attestability | Simulator, or deviceUUID never persisted | `attestAtLaunch` skip guards handle it silently; secret op unaffected | Silent skip, logged |
| IMM-6 | Launch race | User restarts app while an immediate attestation is in flight | Same-uuid `inFlight` dedup shares one run; no double challenge burn | Unchanged |

</frozen-after-approval>

## Code Map

- `src/utils/deviceAttestation.js` — `attestAtLaunch(uuid)` is the exported silent flow with `inFlight` dedup; `clearStoredRecord` already exported; skip guards (`currentPlatform`, `hasCurrentRecord`, `isPlatformAttestationBlocked`) all live inside `attestOnce`. REUSE as-is; do not add a new export unless a second entry point appears.
- `src/screens/Secret/reducer.js` — `registerSecret` (~95: clears record after persisting identity), `resetSecret` (~230: keeps identity, clears record only on uuid mismatch), `detachIdentity` (~285: revoke + deletes + fresh uuid). All three success paths end just before their success toast — the hook goes there.
- `src/screens/Secret/index.js` — call sites (~118 reset, ~163 register, ~271 detach); unchanged — the trigger lives in the reducer per repo convention (logic in reducer, not the route/screen).
- `src/screens/Secret/testUtils/secretMocks.js` — mocks `../../../utils/deviceAttestation`; the mock object gains `attestAtLaunch: jest.fn()`. Its real `clearStoredRecord` mock delegates to mocked SecureStore — keep.
- `src/screens/Secret/__tests__/secretAttestation.test.js`, `resetSecret.test.js` — pin IMM-1/2/3/4/5; `deviceAttestation.test.js` launch-flow tests must stay green untouched.
- Backend `../WiSaw.cdk/lambda-fns/controllers/attestation/{getChallenge,recordDeviceAttestation}.ts` — evidence only: callable any time, grant-aware; no edits (policy).

## Tasks & Acceptance

**Execution:**
- [x] `src/screens/Secret/reducer.js` — after each successful `registerSecret`/`resetSecret`/`detachIdentity`, call `attestAtLaunch` with the resulting uuid in a `.catch(() => {})` fire-and-forget; in `resetSecret` clear the record unconditionally BEFORE the call (the old record binds the old proof; a fresh issuance must not be skipped by it) -- rationale: IMM-1..3, decision 4 renegotiated
- [x] `src/screens/Secret/testUtils/secretMocks.js` — add `attestAtLaunch: jest.fn()` to the deviceAttestation mock -- rationale: three suites assert the trigger
- [x] `src/screens/Secret/__tests__/secretAttestation.test.js` + `resetSecret.test.js` — pin: register calls `attestAtLaunch` with the returned uuid after success and NOT on mutation failure (IMM-1/4); reset clears the record then calls `attestAtLaunch(uuid)` and never calls revoke (IMM-2); detach calls `attestAtLaunch` with the freshly minted uuid after the deletes (IMM-3); launch-flow suite untouched and green

**Acceptance Criteria:**
- IMM-1: WHEN registerSecret succeeds, the app shall run the silent attestation flow for the returned uuid within the same session, without waiting for the next launch.
- IMM-2: WHEN resetSecret returns true, the app shall clear the stored attestation record and re-run the silent attestation flow for the kept uuid, with no revocation call.
- IMM-3: WHEN detachIdentity completes, the app shall run the silent attestation flow for the freshly minted uuid.
- IMM-4: WHEN a secret operation fails at the server or the gate, the app shall not trigger attestation.
- IMM-5: WHEN the platform cannot attest, the immediate trigger shall no-op silently and the secret operation's outcome shall be unaffected.
- REG-1: WHEN the launch-attestation suite runs unmodified, all its tests shall pass.

## Implementation Notes

- 2026-12-10: Implemented directly (subagent not delegated per session instruction). `src/screens/Secret/reducer.js` gained a private `reattestNow(uuid)` helper (`attestAtLaunch(uuid).catch(() => {})`) called from the three success paths after all local mutations settle: registerSecret (IMM-1, after `clearStoredRecord`), resetSecret (IMM-2 — the record clear became UNCONDITIONAL before the call; the now-unused `readStoredRecord`/`recordMentionsOtherUuid` helpers and decision-4 keep-unchanged comments were removed), detachIdentity (IMM-3, after the fresh-uuid store). `updateSecret` untouched (frozen decision). `testUtils/secretMocks.js` mock gained `attestAtLaunch: jest.fn(async () => {})`.
- Test updates: new IMM-1 pin (register → `attestAtLaunch(returnedUuid)`) and IMM-4 pins (register mutation rejects, reset gate/server rejects → no trigger); updateSecret gained a "does NOT trigger" pin. resetSecret: the two condition-dependent record tests ("keeps record for same uuid", "keeps record when none stored") were replaced by the IMM-2 pin asserting the unconditional clear + `attestAtLaunch(uuid)` + no revoke call, and "nothing deleted" became "the only delete is the record clear" — direct consequence of the unconditional clear the plan mandates. detachIdentity gained the IMM-3 pin (trigger with the freshly minted uuid, with the mocked store reflecting the delete so `getUUID` mints). `src/utils/__tests__/deviceAttestation.test.js` untouched (REG-1).
- Verification: `npx jest --watchman=false src/screens/Secret/__tests__ src/utils/__tests__/deviceAttestation.test.js` — 42/42 pass. Full suite: 200/201 — the single failure (`PhotosList/upload/__tests__/queueWriteLock.test.js`) is the known pre-existing failure, untouched by this change. Lint: `HOME="$TMPDIR" npx ts-standard` on the changed files — clean (no findings at all, including pre-existing).

## Plan Change Log

## Review Triage Log

- Pass 1 (2026-12-10, lens: quick). Verdicts: 0 high / 0 medium / 0 low / 0 false / 0 maybe-false. No findings — the reviewer verified IMM-1..5 against the reducer triggers and fail-soft guards, confirmed no dangling references from the removed decision-4 helpers, confirmed updateSecret and the launch flow untouched, and confirmed the test pins' isolation (clearAllMocks in beforeEach).

## Design Notes

The immediate call reuses `attestAtLaunch` rather than a new function: it already encapsulates the skip guards, in-flight dedup, and fail-soft contract, and calling it with the just-resolved uuid is exactly the launch behavior minus the restart. Reset's record clear moves from conditional (uuid mismatch) to unconditional-before-re-attest: the stale record pins the old proof, and `hasCurrentRecord` would skip the fresh issuance when the record's uuid already matches the kept identity — the user's decision that reset re-issues supersedes decision 4's keep-unchanged posture. Detach keeps its existing record delete (already unconditional); the trigger simply follows it.

## Verification

**Commands:**
- `npx jest --watchman=false src/screens/Secret/__tests__ src/utils/__tests__/deviceAttestation.test.js` -- expected: all pass incl. new IMM pins and the untouched launch suite
- `HOME="$TMPDIR" npx ts-standard src/utils/deviceAttestation.js src/screens/Secret/reducer.js src/screens/Secret/testUtils/secretMocks.js src/screens/Secret/__tests__/` -- expected: no NEW findings vs baseline