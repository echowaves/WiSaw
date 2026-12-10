---
title: 'Attestation resets on every secret set/reset, locally and on the backend'
type: bugfix
ticket: ''
created: '2026-12-06'
status: built
baseline_revision: 'WiSaw ae9d1abf9a2837dbb20c7159f44a34af525dbc2d; WiSaw.cdk 78da1b667d362871b927c90fc507ddd561c637fe'
route: 'oneshot'
route_source: 'pinned'
risk: 'medium'
review: 'quick'
review_source: 'pinned'
lenses_ran: ['quick']
review_loop_iteration: 0
context:
  - '_bmad-output/initiative-feed-targeting-from-lists/plan-device-attestation-at-launch.md'
  - '_bmad-output/initiative-feed-targeting-from-lists/device-attestation-at-launch-record.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** The bmad-review of `feat/device-bound-capture` confirmed the caller's edge case: the directive "every time a secret is set or reset, the device attestation must reset — in local storage **and** in the backend" is unmet. Only `resetSecret` clears the local record; `registerSecret`/`updateSecret` do not, so a same-uuid re-registration or secret rotation silently keeps the old attestation (the uuid-bound skip check then suppresses re-attestation). No path reflects the reset in the backend: the schema has no revoke/reset mutation, so an abandoned identity's `DeviceAttestations` row stays valid forever. Two related defects surfaced in the same review: `recordDeviceAttestation`'s `Boolean!` response is never checked (a `false` is recorded locally as success → split-brain), and the launch trigger fires before the layout effect's `isCancelled` guard (duplicate challenges on fast remounts).

**Approach:** Client (WiSaw): clear `ATTESTATION_RECORD_KEY` on the `registerSecret`/`updateSecret` success paths; in `resetSecret`, read the old uuid and call a new `revokeDeviceAttestation(uuid)` mutation before deleting local keys (revocation failure is non-fatal — logged, local reset continues); throw unless `recordDeviceAttestation` returns `true`; move `triggerLaunchAttestation` after the `isCancelled` check; correct the misleading "skipped forever" comments in reducer/test to the true invariant (uuid-bound skip check; clearing makes set-path identity changes re-attest deterministically). Backend (WiSaw.cdk): add the additive `revokeDeviceAttestation(uuid: String!): Boolean!` mutation that deletes the uuid's rows from `DeviceAttestations` (idempotent true when nothing to delete), following the existing attestation wiring pattern (controller + lambda index + resolvers list + schema + tests).

## Boundaries & Constraints

**Always:**
- Additive backend change only — no existing mutation's parameters or payload changes (same rule as the original attestation plan).
- Reset failure UX stays silent-by-design on the attestation side: revocation failure logs and never blocks the local reset or toasts.
- `ATTESTATION_KEY_ID_KEY` still survives reset (enclave key outlives identity) — that decision is unchanged.
- Backend branch `feat/device-bound-capture` in WiSaw.cdk, matching the app branch (cross-skill branch-discipline rule).
- The user explicitly directed direct backend edits in WiSaw.cdk, overriding the usual "emit a prompt only" policy for this task; BMad records are kept in both repos.
- Max cyclomatic complexity 8; lint only changed files vs baseline (`HOME="$TMPDIR" npx ts-standard <files>`).

**Never:**
- No TTL/expiry re-attestation, no key-id rotation on reset, no isSupported-guard change for Android pre-flight (separate review findings — deferred, recorded in deferred-work.md).
- No change to `createPhoto` or any non-attestation API.
- No `.env` commits; no deploy commands.

</frozen-after-approval>

## Code Map

- `src/screens/Secret/reducer.js` -- registerSecret (~L40), updateSecret (~L78), resetSecret (~L114): the three set/reset paths; storeUUID/storeNickName helpers; misleading comment at L122-126.
- `src/utils/deviceAttestation.js` -- `recordOnServer` (~L160, ignores Boolean! result); `RECORD_DEVICE_ATTESTATION` gql literal (add REVOKE literal beside it or in reducer); `attestOnce` skip check (unchanged).
- `app/_layout.tsx` -- hydration effect ~L217: `triggerLaunchAttestation` call sits BEFORE `if (isCancelled) return`.
- `src/screens/Secret/__tests__/resetSecret.test.js` -- consts mock lacks `gqlClient`; comment L4-7 pins the wrong invariant; add newline at EOF.
- `src/utils/__tests__/deviceAttestation.test.js` -- `gqlClient.mutate` mock returns `{recordDeviceAttestation: true}`; add false-response case.
- `../WiSaw.cdk/graphql/schema.graphql` -- Mutation root attestation block ~L549-563.
- `../WiSaw.cdk/lambda-fns/controllers/attestation/` -- `_attestation.ts` (shared helpers), `recordDeviceAttestation.ts` (pattern to follow), new `revokeDeviceAttestation.ts`.
- `../WiSaw.cdk/lambda-fns/index.ts` -- resolver import + `resolvers` map (~L267-274, getArgs pattern).
- `../WiSaw.cdk/lib/resources/resolvers.ts` -- `fields` array ~L65-66 (AppSync resolver generation list).
- `../WiSaw.cdk/tests/device-attestation.js` -- mocha suite, stubbed psql; extend with revoke + wiring cases.
- `DeviceAttestations` table: PK/conflict target `(uuid, platform)`, uuid stored lower-cased.

## Tasks & Acceptance

**Execution:**
- [ ] `../WiSaw.cdk/lambda-fns/controllers/attestation/revokeDeviceAttestation.ts` -- new resolver: connect, assertValidUuid, `DELETE FROM "DeviceAttestations" WHERE "uuid" = $1` (lower-cased), return true always -- additive revoke per Intent.
- [ ] `../WiSaw.cdk/graphql/schema.graphql` -- add `revokeDeviceAttestation(uuid: String!): Boolean!` to Mutation attestation block with comment -- exposes the revoke.
- [ ] `../WiSaw.cdk/lambda-fns/index.ts` + `../WiSaw.cdk/lib/resources/resolvers.ts` -- import, resolvers-map entry with getArgs, fields-array entry -- AppSync wiring like the other two attestation mutations.
- [ ] `../WiSaw.cdk/tests/device-attestation.js` -- revoke deletes by lower-cased uuid, returns true, rejects invalid uuid, schema+wiring pins -- proves the mutation and its wiring.
- [ ] `src/utils/deviceAttestation.js` -- `recordOnServer`: throw unless `result?.data?.recordDeviceAttestation === true` -- kills the split-brain.
- [ ] `src/screens/Secret/reducer.js` -- add `REVOKE_DEVICE_ATTESTATION` gql + `revokeAttestation(uuid)` helper (best-effort, logs); `registerSecret`/`updateSecret`: after storeUUID/storeNickName, `await SecureStore.deleteItemAsync(CONST.ATTESTATION_RECORD_KEY)`; `resetSecret`: read old uuid via getItemAsync before deletion, call revoke helper, keep the three deletes + fresh-uuid mint; fix the L122-126 comment -- implements the directive on all three paths.
- [ ] `app/_layout.tsx` -- move `triggerLaunchAttestation(...)` below `if (isCancelled) return` -- no duplicate challenge on remount.
- [ ] `src/screens/Secret/__tests__/resetSecret.test.js` -- add `gqlClient.mutate` to consts mock; assert revoke called with the OLD uuid before deletes; correct comment; EOF newline -- pins reset contract.
- [ ] `src/utils/__tests__/deviceAttestation.test.js` -- recordDeviceAttestation:false → local record NOT saved (deferred to next launch) -- pins the Boolean check.
- [ ] New `src/screens/Secret/__tests__/secretAttestation.test.js` -- registerSecret/updateSecret clear ATTESTATION_RECORD_KEY (and still store uuid/nick) -- pins the set paths (the previously unguarded half of the directive).

**Acceptance Criteria:**
- WHEN registerSecret or updateSecret succeeds, the stored ATTESTATION_RECORD_KEY shall be deleted so the next launch re-attests.
- WHEN resetSecret runs and an old uuid exists, the client shall call revokeDeviceAttestation with the old (lower-cased-agnostic) uuid before deleting local keys, and shall complete the local reset even if the revoke call fails.
- WHEN recordDeviceAttestation resolves to anything other than true, attestAtLaunch shall not write the local record.
- WHEN revokeDeviceAttestation is called with a valid uuid, the backend shall delete all DeviceAttestations rows for that uuid and return true; an invalid uuid shall throw.
- WHEN the layout effect is cancelled, triggerLaunchAttestation shall not run.

## Implementation Notes

Oneshot route: the review that motivated this plan already supplies the code map and acceptance criteria in detail, so the template's thinner oneshot shape applies. Cross-repo by explicit user instruction.

- **WiSaw (client):** `reducer.js` gained `clearAttestationRecord()` (best-effort local delete), `revokeAttestation(uuid)` (gql mutation, best-effort, 10s timeout with cleared timer so no open handles), `REVOKE_DEVICE_ATTESTATION` gql literal; `registerSecret`/`updateSecret` clear the record after persisting identity (register keeps its success toast); `resetSecret` reads the old uuid, revokes, then deletes the three keys and mints a fresh uuid; misleading "skipped forever" comments corrected to the uuid-bound skip-check invariant. `deviceAttestation.js` `recordOnServer` now throws unless `recordDeviceAttestation === true`. `_layout.tsx` trigger moved below `if (isCancelled) return`. Tests: `resetSecret.test.js` (ordered revoke-before-delete log, timeout-resilient store mock), new `secretAttestation.test.js` (set paths clear record, still store uuid/nick, failed attach touches nothing), `deviceAttestation.test.js` (+false-soft-reject case).
- **WiSaw.cdk (backend):** new `lambda-fns/controllers/attestation/revokeDeviceAttestation.ts` (assertValidUuid, lower-cased DELETE keyed on uuid, idempotent true); schema Mutation addition; `lambda-fns/index.ts` import + handler entry; `lib/resources/resolvers.ts` fields entry; `tests/device-attestation.js` +3 resolver cases and strengthened wiring pins (revoke entry block match — a bare `getArgs: (args) => [args.uuid]` string is shared by 5 other handlers).
- Verification: client targeted suites 22/22, full suite 180/181 (the one failure, `queueWriteLock`, re-verified failing at the stashed baseline); backend `tests/device-attestation.js` 26/26; `tsc --noEmit` clean; lint of changed client files shows only pre-existing baseline findings; `audit:theme` gate passes.

## Plan Change Log

- 2026-12-06 (step-04 triage): a first implementation pass accidentally dropped `registerSecret`'s success toast while insert the record-clear — restored; the reducer task never authorized removing it. Avoids an unlogged user-visible UX change on the attach path.

## Review Triage Log

Quick lens (context-free reviewer, both repo diffs), 7 findings:

1. `registerSecret` success toast dropped — **high**, patch: restored the toast (see Plan Change Log). Evidence: diff vs plan task text; screen's own toast differs in text/type.
2. Revoke-before-delete ordering claimed but not asserted — **medium**, patch: shared ordered `events` log; `events[0] === 'revoke'` and index-ordering assertions vs the deletes.
3. Set-path tests miss the "still store uuid/nick" pin — **medium**, patch: `setItemAsync` assertions added to both tests in `secretAttestation.test.js`.
4. Backend wiring pin `getArgs: (args) => [args.uuid]` vacuous (string shared by 5 handlers) — **medium**, patch: anchor on the `revokeDeviceAttestation: {…}` block; verified the string co-occurs at index.ts L199/215/219/223/310.
5. Mirrored BMad record missing in WiSaw.cdk — **medium**, patch: `../WiSaw.cdk/_bmad-output/plan-attestation-reset-on-secret-change.md` written as part of record-keeping (this plan's Always constraint).
6. `revokeDeviceAttestation` unauthenticated deletion of any uuid — **low/deferred**: real (uuid is the sole credential) but consistent with every other attestation mutation's trust model and low-harm (revoking one's own attestation only forces re-attestation); an auth/proof design belongs to a dedicated pass. Deferred to deferred-work.md.
7. `resetSecret` awaits revoke with no timeout; a hung request blocks the local reset — **medium**, patch: 10s `Promise.race` timeout inside `revokeAttestation`, timer cleared in `finally` (also removes the jest open-handle warning the first patch attempt caused).

## Verification

**Commands:**
- `cd /Users/dmitry/hacks/wisaw/WiSaw && npx jest --watchman=false src/screens/Secret/__tests__ src/utils/__tests__/deviceAttestation.test.js` -- expected: all pass.
- `cd /Users/dmitry/hacks/wisaw/WiSaw.cdk && npx mocha --exit --require @babel/register tests/device-attestation.js --timeout 30000` -- expected: all pass.
- `HOME="$TMPDIR" npx ts-standard src/screens/Secret/reducer.js src/utils/deviceAttestation.js app/_layout.tsx src/screens/Secret/__tests__/*.js` -- expected: no findings beyond baseline.
- `npm run audit:theme` in WiSaw -- expected: exits 0 (no theme tokens touched, but cheap gate).
## Follow-up decision record (2026-12-09, backend branch walkthrough)

The deferred auth/proof item (finding 6 above) was resolved as a design decision during the `feat/device-bound-capture` walkthrough in WiSaw.cdk (Block 8; full model in `../WiSaw.cdk/_bmad-output/seo-indexing/walkthrough-device-attestation-verify/walkthrough-device-attestation-verify.md`). App-repo implications for the follow-up implementation task:

- A **per-device `deviceIdString`** is generated once at first launch (random), stored in SecureStore beside the uuid, and **never rotated** — unlike the uuid, which changes on reset/re-register. It is sent with all three attestation mutations (`getAttestationChallenge`, `recordDeviceAttestation`, `revokeDeviceAttestation`); the server stores a hash only.
- **Joining an existing uuid with a new deviceIdString requires that uuid's registered nick+secret** (the restore/carry-over path). A brand-new uuid attests anonymously; an existing-but-unregistered uuid cannot be joined. Anonymous identities are therefore device-bound — registration is what makes an identity portable.
- The client's local skip check stays per-device (record carries uuid+platform); the server now keys rows on the deviceIdString, so same-platform devices coexist instead of superseding each other.
- `updateSecret` (secret rotation) does **not** revoke attestations — only `registerSecret` with a different uuid and `resetSecret` do. No client change needed for that; it corrects prior documentation.

PR #19 was reverted to pure additive attestation on 2026-12-09 (WiSaw.cdk `31b7033`/`3fde6b7`); the deviceIdString model is a follow-up implementation task across both repos, paired with this plan.

**Supersession (2026-12-09):** the follow-up is now implemented (`../WiSaw.cdk/_bmad-output/seo-indexing/plan-device-id-string-attestation.md`), and two acceptance criteria above are superseded by it — do not treat them as current requirements:

- "WHEN registerSecret or updateSecret succeeds, the stored ATTESTATION_RECORD_KEY shall be deleted" — `updateSecret` (secret rotation) no longer clears the record; only `registerSecret` with a different uuid and `resetSecret` do.
- "WHEN revokeDeviceAttestation is called with a valid uuid … delete all DeviceAttestations rows for that uuid" — revoke is now per-device: it deletes the row keyed by (uuid, platform, deviceIdStringHash), not every row for the uuid.

The remaining three ACs (Boolean! check, resetSecret's best-effort revoke-before-delete, cancelled layout effect) still hold.
