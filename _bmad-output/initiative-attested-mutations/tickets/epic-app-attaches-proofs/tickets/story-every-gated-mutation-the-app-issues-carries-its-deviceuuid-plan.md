---
title: 'Every gated mutation the app issues carries its deviceUUID'
type: feature
ticket: 1
created: '2026-12-12'
status: built
baseline_revision: d4f1cac101a43d35bdb9c16ae3c50d6928e3adb8
route: full
route_source: auto
risk: medium
review: quick
review_source: pinned
lenses_ran: []
review_loop_iteration: 1
context:
  - src/consts.js
  - src/utils/deviceAttestation.js
  - src/screens/FriendsList/friends_helper.js
  - src/screens/PhotosList/upload/photoUploadService.js
  - _bmad-output/initiative-attested-mutations/tickets/epic-attestation-gate/design-per-mutation-proof-mechanism.md
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** E02-REQ-01, E02-REQ-02, E02-REQ-03, E02-REQ-04, E02-REQ-05, E02-REQ-06 / INV-3, INV-4 / OKR-3

**Problem:** The backend gate (epic-attestation-gate, shipped) rejects every gated mutation without a deviceUUID bound to a live DeviceAttestations row, but the app attaches none — every gated mutation currently fails with "Device attestation required".

**Approach:** One central ApolloLink on `gqlClient` rewrites `operation.variables` to add the SecureStore-held deviceUUID to exactly the 30 gated mutation names (all app mutations are named operations); `friends_helper.deleteFriendship` additionally sends the acting identity `uuid`; rejections propagate as distinguishable errors, never swallowed; missing deviceUUID degrades to an unattached request.

## Boundaries & Constraints

**Always:** INV-3 (rejection is a distinguishable error keyed off `Device attestation required`), INV-4 (attachment needs no user interaction). One named gated-name constant with a pointer comment to `../WiSaw.cdk/graphql/schema.graphql` so a backend gate change has exactly one app-side place to update.

**Never:** Do not touch the launch attestation flow in `src/utils/deviceAttestation.js` (`getStoredDeviceUUID` stays a read-only consumer); do not attach to queries/subscriptions; do not attach, strip, or override `deviceUUID` at the six exempt call sites (`revokeDeviceAttestation`, `getAttestationChallenge`, `recordDeviceAttestation`, `_notifyPhotoUploadComplete`, `registerSecret`, `verifyIdentity` — those already carry their own `deviceUUID` where the schema allows it); no per-call-site refactors of the ~30 reducers; rejection UX (what the user sees) is epic-rejection-ux-rollout's job — this change only guarantees distinguishable propagation; no deploy/eas.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| E02-REQ-01 | HAPPY_PATH | Gated mutation (e.g. `createPhoto`) through the real link chain, deviceUUID stored | Outgoing operation variables carry `deviceUUID` = stored value; no user prompt | No error expected |
| E02-REQ-02 | NEGATIVE | Exempt mutation (`registerSecret`, `revokeDeviceAttestation`) and any query through the chain | Variables byte-identical — no `deviceUUID` added, existing value never overwritten | No error expected |
| E02-REQ-03 | QUEUE_PARITY | Offline-queued upload replayed via `photoUploadService.generatePhoto` on a client built from the same link | `createPhoto` carries `deviceUUID` via the link | — |
| E02-REQ-04 | HAPPY_PATH | `friendsHelper.deleteFriendship({ friendshipUuid, uuid })` | Mutation variables send `friendshipUuid` AND acting `uuid`; both FriendsList and FriendDetail callers pass it | Server non-`OK` still throws |
| INV-3 | ERROR_CASE | Link chain returns GraphQL error "Device attestation required" | Caller's `mutate` promise rejects with an ApolloError whose `graphQLErrors` carry that message; `isAttestationRequiredError` recognizes it | Never swallowed by the link |
| E02-REQ-06 | DEGRADE | No stored deviceUUID (null from store / unreadable) | Mutation issued unattached; server's rejection propagates; no crash, action not silently dropped | Getter failure treated as "no UUID" |
| E02-REQ-01 | ANONYMOUS | Anonymous mutation operation (no name) | Left unattached (cannot match gated set); no crash | — |

</frozen-after-approval>

## Code Map

- [consts.js](/Users/dmitry/hacks/wisaw/WiSaw/src/consts.js) — builds `gqlClient = new ApolloClient({ link: authLink.concat(httpLink) })`; insertion point is between `authLink` and `httpLink`. `DEVICE_UUID_KEY` defined here.
- New `src/utils/gatedMutationLink.js` — the central link + gated-name constant. Must NOT import consts.js at top level (deviceAttestation.js imports consts.js → cycle); takes the stored-UUID getter as a constructor-style argument.
- **Wire constraint (review loopback 1):** AppSync binds only variables the operation document declares and the selection set passes; the backend gate reads `event.arguments.deviceUUID` (`../WiSaw.cdk/lambda-fns/index.ts:421`). The link must rewrite the parsed document — inject the `$deviceUUID: String` variable definition on the OperationDefinition and add `deviceUUID: $deviceUUID` to the root field's argument set of the single mutation — AND set `operation.variables.deviceUUID`. gql documents live in the call-site reducers and are not to be touched (epic boundary: no per-call-site refactors), so document rewriting happens in the link at operation level. Parse with `parse`/`print` from `graphql` (a dependency of @apollo/client, already used by tests) or `@graphql-typed-document-node`-free direct AST manipulation; keep each helper under complexity 8.
- Tests must assert the serialized wire shape at the terminal link (the printed document contains the declaration + binding), not just the client-side variables map — the pass-1 suites stubbed the terminal and missed the gap.
- [deviceAttestation.js](/Users/dmitry/hacks/wisaw/WiSaw/src/utils/deviceAttestation.js) — `getStoredDeviceUUID()` (line ~119) is the read-only source; already returns `null` on unreadable store. MUST STAY UNTOUCHED.
- [friends_helper.js](/Users/dmitry/hacks/wisaw/WiSaw/src/screens/FriendsList/friends_helper.js) — `deleteFriendship({ friendshipUuid })` sends only friendshipUuid; sibling `confirmFriendship` already sends `uuid`. Schema now requires `uuid: String!` on deleteFriendship (backend bug fix 2026-12-12).
- [FriendsList/index.js](/Users/dmitry/hacks/wisaw/WiSaw/src/screens/FriendsList/index.js) (~line 150) — calls `friendsHelper.removeFriend({ uuid, friendshipUuid })`; `removeFriend` (in friends_helper.js) drops the uuid before calling `deleteFriendship`. FriendsList already has `const [uuid] = useAtom(STATE.uuid)`; failure path already shows an error toast (both success-false and throw paths).
- [FriendDetail/index.js](/Users/dmitry/hacks/wisaw/WiSaw/src/screens/FriendDetail/index.js) (~line 159) — calls `friendsHelper.deleteFriendship({ friendshipUuid })` directly; screen has `const [uuid] = useAtom(STATE.uuid)` at line 48; catch already shows error toast.
- [photoUploadService.js](/Users/dmitry/hacks/wisaw/WiSaw/src/screens/PhotosList/upload/photoUploadService.js) — `generatePhoto` (line ~672) replays queue items via `CONST.gqlClient.mutate` (named op `createPhoto`); parity is structural once the link is on `gqlClient`. Failure path (`processCompleteUpload` photoGenError catch) already toasts and keeps the item queued — do not change.
- `../WiSaw.cdk/graphql/schema.graphql` (read-only) — Mutation type comment documents the gate; the 30 gated names and 6 exempt names are listed there.
- Test patterns: [photoUploadService.test.js](/Users/dmitry/hacks/wisaw/WiSaw/src/screens/PhotosList/upload/__tests__/photoUploadService.test.js) mocks `@apollo/client` as `gql` identity and replaces `consts.gqlClient`; a link-parity test needs the REAL `ApolloLink`/`ApolloClient` with a stubbed terminal link instead.

## Tasks & Acceptance

**Execution:**
- [x] `src/utils/gatedMutationLink.js` -- create: export `GATED_MUTATION_NAMES` (Set of the 30 names, pointer comment to ../WiSaw.cdk/graphql/schema.graphql), `ATTESTATION_REQUIRED_ERROR = 'Device attestation required'`, `isAttestationRequiredError(error)`, and `createDeviceUUIDLink(getStoredDeviceUUID)` — an ApolloLink that, for named mutation ops in the gated set, awaits the getter and (a) rewrites `operation.query` so the single OperationDefinition declares `$deviceUUID: String` and the mutation's root field binds `deviceUUID: $deviceUUID`, then (b) merges `deviceUUID` into `operation.variables` when absent; everything else passes through untouched (document included). Idempotence: if the document already declares `$deviceUUID`, inject neither declaration nor binding (still set the variable if absent). -- E02-REQ-01/02/06, INV-4
- [x] `src/consts.js` -- wire the link between authLink and httpLink; supply the getter via lazy `require('./utils/deviceAttestation')` inside the callback to avoid the consts↔deviceAttestation import cycle -- E02-REQ-01
- [x] `src/screens/FriendsList/friends_helper.js` -- `deleteFriendship` accepts and sends `uuid` (add `$uuid: String!` to the op); `removeFriend` forwards its `uuid` -- E02-REQ-04
- [x] `src/screens/FriendDetail/index.js` -- caller passes the acting `uuid` from the existing `STATE.uuid` atom (FriendsList/index.js already forwards uuid to removeFriend — verify, no change expected) -- E02-REQ-04
- [x] `src/utils/__tests__/gatedMutationLink.test.js` -- new tests on the REAL ApolloClient chain: matrix rows E02-REQ-01 (assert terminal-captured variables carry deviceUUID AND the printed document declares+binds it — wire shape, loopback 1), -02 (document+variables byte-identical for exempt/query), INV-3, E02-REQ-06, anonymous-op row, never-overwrite, gated-set membership (30 names, excludes the 6 exempt). NO direct `require('rxjs')` (undeclared) — build one-shot/error streams via the `Observable` re-export from `@apollo/client/utilities` -- all link rows
- [x] `src/screens/PhotosList/upload/__tests__/` (new test file) -- queue-parity test: `generatePhoto` runs against a real ApolloClient wired with the link and a document-capturing terminal link; replayed createPhoto carries deviceUUID in variables AND in the serialized document -- E02-REQ-03
- [x] `src/screens/FriendsList/__tests__/` friends_helper test -- deleteFriendship sends friendshipUuid + uuid -- E02-REQ-04
- [x] Catch-path inspection (photoUploadService, FriendsList, FriendDetail, Waves reducer): confirm every main-flow catch either rethrows or surfaces a toast; record findings in Implementation Notes -- E02-REQ-05

**Acceptance Criteria:**
- E02-REQ-05: WHEN the server responds "Device attestation required", the calling promise rejects with that message in `error.graphQLErrors`, and no main-flow catch converts the rejection into a success path.
- OKR-3: WHEN a device with a live attestation row issues any gated mutation, it passes the gate unchanged (measured by the user's real-device hitl run after they deploy the backend gate by hand — not attempted here).

## Implementation Notes

- **Apollo Client 4 error shape (INV-3, discovered during implementation):** this repo is on `@apollo/client` 4.3.8, where `client.mutate` rejects with `CombinedGraphQLErrors` carrying the per-error list on `errors` — there is **no `graphQLErrors` property** (that is the v3 `ApolloError` shape the plan text assumed). `isAttestationRequiredError` therefore checks `error.errors`, `error.graphQLErrors` (both carriers), and the aggregated `error.message`, so it recognizes the rejection under either API generation. Link tests assert the real v4 shape (`caught.errors`).
- Link uses rxjs `Observable` re-exported from `@apollo/client/utilities` (v4 links must return rxjs Observables; `setContext` can't touch variables). Terminal errors propagate via `subscriber`; getter failures normalize to `null` → unattached request (E02-REQ-06).
- Gated set verified 1:1 against `../WiSaw.cdk/graphql/schema.graphql` `type Mutation` block (36 mutations − 6 exempt = 30).
- `FriendsList/index.js` needed **no change**: `handleRemoveFriend` already passes `{ uuid, friendshipUuid }` to `removeFriend`; only `friends_helper.removeFriend` → `deleteFriendship` forwarding and the `FriendDetail` call site changed.
- **E02-REQ-05 catch-path inspection findings** (all rethrow or surface a toast; none converts rejection into success):
  - `photoUploadService.generatePhoto` rethrows (after remapping timeout/network messages).
  - `processCompleteUpload` `photoGenError` catch: error toast + returns `null`; `usePhotoUploader` treats `null` as failure — item stays queued, retried with backoff. The post-upload `addPhotoToWave` catch logs + info toast (wave membership skipped, photo already uploaded) — a surfaced failure, not a success path.
  - `friends_helper.deleteFriendship` throws on non-`OK`; `removeFriend` catches → returns `false`; both FriendsList (`handleRemoveFriend` success-false and throw paths) and FriendDetail (`handleRemoveFriend` catch) show error toasts.
  - `Waves/reducer.js`: every mutation wrapper follows `catch → console.error → throw`; `PhotosList/reducer.js` imports `generatePhoto` but never calls it.
- Pre-existing, untouched: `src/screens/PhotosList/upload/__tests__/queueWriteLock.test.js` has 1 failing test ("keeps the write lock usable after a throwing mutation") that also fails on the pristine baseline revision (verified via `git stash`) — contradicting the plan's "baseline is green today" assumption; not caused by this change.
- Lint: the only findings on touched files are two pre-existing unused imports (`MaterialCommunityIcons` in FriendsList/index.js, `useSetAtom` in FriendDetail/index.js) — both predate this change and are out of scope.

### Re-derivation after loopback 1 (2026-12-12, second pass)

- Implemented per the amended (document-rewriting) plan on branch `feat/attested-mutations`: `src/utils/gatedMutationLink.js` new (30-name allowlist with schema pointer comment, `ATTESTATION_REQUIRED_ERROR`, `isAttestationRequiredError` checking `errors` + `graphQLErrors` + aggregated message, `createDeviceUUIDLink` as an `ApolloLink` over the `Observable` re-export from `@apollo/client/utilities`); wired in `consts.js` as `authLink.concat(deviceUUIDLink).concat(httpLink)` with the getter via function-scoped `require('./utils/deviceAttestation')`; `friends_helper.deleteFriendship` now takes+sends `uuid` (`$uuid: String!` on the op), `removeFriend` forwards it, `FriendDetail/index.js` passes the `STATE.uuid` atom. `FriendsList/index.js` needed no change (already forwards uuid — verified at the call site).
- Document rewrite is in-place AST surgery on the parsed gql document (declare `$deviceUUID: String` on the single OperationDefinition + bind `deviceUUID: $deviceUUID` on the one root Field); idempotent (skips when the variable is already declared or the argument already bound) and leaves any document that is not exactly one named gated mutation with a single non-fragment root selection untouched.
- **Test discovery (new, not in earlier notes):** ApolloClient 4.3.8 itself injects `__typename` fields into every outgoing document regardless of fetchPolicy — a pre-existing client transform, not the link's doing. The byte-identity assertions for the pass-through rows (E02-REQ-02, E02-REQ-06, anonymous) therefore compare the captured document against the call-site document minus `__typename` lines, and additionally assert the printed document contains no `deviceUUID` token at all. The HAPPY_PATH/parity rows assert the real wire shape: printed document contains `$deviceUUID: String` and `deviceUUID: $deviceUUID` bound on the root field, plus the variables-map key — at a document-capturing terminal `ApolloLink`, with zero `require('rxjs')` in tests (only `@apollo/client/utilities`' `Observable`).
- **Verification run:** `npx jest --watchman=false src/utils/__tests__/gatedMutationLink.test.js` → 9/9 pass. `npx jest --watchman=false src/screens/PhotosList/upload src/screens/FriendsList` → 27/28 pass; the single failure is `queueWriteLock.test.js` "keeps the write lock usable after a throwing mutation", re-confirmed pre-existing by `git stash -u` + re-run at baseline d4f1cac (1 failed there too), then `git stash pop`. Full suite: 219/220 pass, same one baseline failure. Targeted lint (`HOME="$TMPDIR" npx ts-standard` over all touched/new files): zero new findings — only the two pre-existing unused imports named above.
- Catch-path inspection (task 8) re-verified against current code rather than copied from pass 1: `Waves/reducer.js` wrappers are `catch → console.error → throw`; `photoUploadService` `photoGenError` catch (line ~848) toasts + classifies (never returns success); `generatePhoto` rethrows; FriendsList `handleRemoveFriend` toasts on both success-false and throw; FriendDetail catches + error toast. No main-flow catch converts a rejection into success (E02-REQ-05).

## Plan Change Log

- 2026-12-12: `isAttestationRequiredError` extended to also read `error.errors` (Apollo Client 4 `CombinedGraphQLErrors` has no `graphQLErrors`); plan's INV-3 wording named the v3 shape only. Behavior intent (recognize the gate rejection off a rejected `mutate`) unchanged.
- 2026-12-12 (re-derivation): pass-through-row "byte-identical" assertions amended to `__typename`-insensitive comparison — ApolloClient 4.3.8 injects `__typename` into every outgoing document itself (verified via failing first-run diffs), so exact-document equality against the call-site doc is unachievable at the terminal for ANY link and the assertion would test the client, not the link. Intent unchanged: exempt/query/anonymous docs get no `deviceUUID` declaration, binding, or variable from the link (asserted by the absence-of-token + variables-equality checks alongside).
- 2026-12-12 (review loopback 1, bad_plan): quick-lens finding — variables-only injection is invisible to the backend gate (`event.arguments` binds only declared+bound variables; `index.ts:421` reads `arguments.deviceUUID`). Amended: the link must ALSO rewrite the operation document (inject `$deviceUUID: String` variable definition and bind `deviceUUID: $deviceUUID` on the mutation root field) alongside setting the variable; tests must drive the REAL ApolloClient so the wire shape is asserted end-to-end to a document-capturing terminal. Amended also: no direct `require('rxjs')` in tests (undeclared dependency). Known-bad state avoided: shipping a link that passes client-side tests yet leaves every gated mutation rejected in production. KEEP from pass 1: the gated-name allowlist + exempt-exclusion tests, `ATTESTATION_REQUIRED_ERROR`/`isAttestationRequiredError` (both-carrier check per earlier change-log entry), cycle-free getter injection with lazy require, friends_helper `uuid` change + both caller updates, the catch-path inspection findings, and the three new test suites' coverage shape.

## Review Triage Log

- Pass 1 (quick lens), finding 1 — variables-only injection never reaches the backend gate (E02-REQ-01/OKR-3): verdict **high**. Verified: none of the 30 gated op documents declare `$deviceUUID` (grep over `src/` — only the exempt docs `deviceAttestation.js` and `Secret/reducer.js` do), and `../WiSaw.cdk/lambda-fns/index.ts:421` gates on `event.arguments?.deviceUUID`; AppSync binds arguments from the operation's selection set only, so an undeclared variables-map key is ignored server-side. Every jest test passed because they stub the terminal link client-side. Route: **bad_plan** — the non-frozen Code Map/Design Notes specified `operation.variables` rewriting as the whole mechanism; investigation did not check the wire/document constraint. Loopback 1: code reverted, non-frozen sections amended (document rewriting), re-derived.
- Pass 1 (quick lens), finding 2 — new tests `require('rxjs')` directly though rxjs is not a declared dependency (only hoisted from Apollo 4's tree, 7.8.2): verdict **low** — developer-only; package.json has no `rxjs` entry (verified); photoUploadParity.test.js and gatedMutationLink.test.js would fail at require time if hoisting changes. Route: **patch** (trivial), subsumed by the bad_plan loopback per cascade order — the amended plan carries the constraint into re-derivation.
- Pass 2 (quick lens, post-loopback): zero findings. Reviewer enumerated all 35 named mutation docs and the schema's gated set 1:1, verified the wire-shape fix reaches `event.arguments`, the idempotence guard, the no-fragment single-root shape assumption, dual-carrier INV-3 helper, and rules compliance (no cycle, complexity, no direct rxjs, feature branch only).

## Design Notes

- **Link shape** (setContext cannot modify variables — per the story): a custom `ApolloLink` returning an `Observable` that awaits the getter, rewrites `operation.query` (inject `$deviceUUID: String` on the OperationDefinition + `deviceUUID: $deviceUUID` argument on the mutation root field), sets `operation.variables.deviceUUID`, then `forward(operation)`. The document rewrite is what makes the proof reach `event.arguments` server-side (loopback 1); rewriting variables alone is invisible on the wire. Getter injection keeps the module testable and cycle-free. Keep AST surgery in small helpers (complexity ≤ 8); a document that does not match the expected single-mutation shape is left untouched.
- **No direct rxjs in tests**: rxjs is not a declared dependency (only hoisted under @apollo/client 4.3.8). Build one-shot/error terminal-link streams from the `Observable` re-exported by `@apollo/client/utilities`; do not add rxjs to package.json for tests.
- **Match by operation name**: all 38 mutation call sites in the app are named (`grep`-verified); unnamed mutations are left unattached (documented degrade row).
- **Gated set is an allowlist, not a denylist**: the 6 exempt mutations keep whatever variables their call sites already build; the link is a no-op on them. The 30 gated names (from the schema): createContactForm, createAbuseReport, createPhoto, watchPhoto, unwatchPhoto, deletePhoto, createComment, deleteComment, updateSecret, resetSecret, createFriendship, acceptFriendshipRequest, deleteFriendship, deleteWave, createWave, updateWave, removePhotoFromWave, autoGroupPhotosIntoWaves, addPhotoToWave, mergeWaves, createWaveInvite, revokeWaveInvite, joinWaveByInvite, joinOpenWave, assignFacilitator, removeFacilitator, removeUserFromWave, reportWavePhoto, dismissWaveReport, banUserFromWave.
- **Cycle avoidance**: consts.js → gatedMutationLink.js is a clean top-level import; the deviceUUID getter uses a function-scoped `require('./utils/deviceAttestation')` (deviceAttestation.js imports consts.js at top level).
- **`uuid` vs `deviceUUID` in deleteFriendship**: `uuid` is the acting identity (Jotai `STATE.uuid`, what sibling screens send to `acceptFriendshipRequest`); `deviceUUID` is the device proof the link attaches. They are different identifiers — the helper must not conflate them.

## Verification

**Commands:**
- `npx jest --watchman=false src/utils/__tests__/gatedMutationLink.test.js` -- expected: all link tests pass (matrix rows).
- `npx jest --watchman=false src/screens/PhotosList/upload src/screens/FriendsList` -- expected: new parity/helper tests pass, existing tests still green.
- `npx jest --watchman=false` -- expected: full suite green except the ONE pre-existing failure in `src/screens/PhotosList/upload/__tests__/queueWriteLock.test.js` ("keeps the write lock usable after a throwing mutation"), reproduced on the pristine baseline revision d4f1cac — not this change's to fix.
- `HOME="$TMPDIR" npx ts-standard src/utils/gatedMutationLink.js src/consts.js src/screens/FriendsList/friends_helper.js src/screens/FriendsList/index.js src/screens/FriendDetail/index.js src/utils/__tests__/gatedMutationLink.test.js` -- expected: no findings beyond the ~600-finding pre-existing baseline.