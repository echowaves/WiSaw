# Deferred work

- source_plan: `_bmad-output/initiative-feed-targeting-from-lists/plan-device-attestation-at-launch.md`
  summary: RESOLVED 2026-12-06 — confirmed: `require('node-app-attest')` resolves on Node v22.23.5 and the full attestation suite (23 tests, incl. the real-require env-guard smoke test) passes under `npx node@22`. The `engines: >=24` declaration is over-conservative; no action needed.
  evidence: The package declares `engines.node >=24` and is ESM-only (`require`d lazily from CommonJS), while every resolver Lambda runs `NODEJS_22_X` (lib/resources/lambdas.ts). Indirect evidence says it works — its deps (asn1js, pkijs, cbor2) all declare `>=22.12`/`>=22`, there is no top-level await in its src, `require(esm)` is unflagged since Node 22.12, and it uses only `node:crypto` APIs present on 22 — but nothing was run on Node 22 (local node is 24). Settling it: run `npm test` (or just tests/device-attestation.js) under Node 22 via nvm/docker, or canary-deploy one Lambda and check the lazy `require` resolves; if it fails, pin an older node-app-attest or raise the Lambda runtime.
## Deferred from: code review of plan-device-attestation-at-launch (2026-12-06)

- ~~The iOS App Attest entitlement plugin writes `development` unconditionally~~ — RESOLVED 2026-12-06: Apple's entitlement reference (com.apple.developer.devicecheck.appattest-environment) states distributed builds ignore the entitlement and use production; the unconditional `development` value is safe. No canary needed.
- No `docs/specs/<feature>/spec.md` behavior spec exists for device attestation (challenge TTL, single-use semantics, silent-failure contract, base64 wire encoding, entitlement pairing). Pre-existing convention gap, not caused by this change.

## Deferred from: bmad-build review of plan-attestation-reset-on-secret-change (2026-12-06)

- source_plan: `_bmad-output/initiative-feed-targeting-from-lists/plan-attestation-reset-on-secret-change.md`
  summary: `revokeDeviceAttestation` deletes any uuid's attestation rows with the uuid as the sole credential (no device proof or auth); consistent with the existing attestation mutations' trust model, but a dedicated auth/proof design pass should revisit all three mutations together.
  evidence: `../WiSaw.cdk/lambda-fns/controllers/attestation/revokeDeviceAttestation.ts` validates only uuid format; any caller knowing a uuid can revoke its attestation. Low harm today (forces re-attestation, none of the mutations are yet bound to anything else), deferred rather than patched because the fix (proof-of-device or auth on a destructive mutation) is a design decision beyond this change's scope.
- source_plan: `_bmad-output/initiative-feed-targeting-from-lists/plan-attestation-reset-on-secret-change.md`
  summary: From the motivating bmad-review, unfixed by design: write-once attestation record has no expiry/re-validation (a later-degraded device skips forever), no `isSupported` guard on the Android pre-flight, hand-rolled base64url/UTF-8 encoders untested against the backend decoder for edge inputs, enclave-key-id linkability across reset is undocumented, `PLAY_CLOUD_PROJECT_NUMBER` falsy-default can silently disable Android attestation in unsourced builds.
  evidence: adversarial/edge-case-hunter findings 5-14 of the 2026-12-06 review of `feat/device-bound-capture`; each is a real behavior gap but orthogonal to the set/reset directive this plan implemented, and several are deliberate silent-by-design trade-offs from the original plan.

## Deferred from: bmad-build review of plan-attestation-join-and-gated-reset (2026-12-10)

- source_plan: `_bmad-output/initiative-feed-targeting-from-lists/plan-attestation-join-and-gated-reset.md`
  summary: AGENTS.md `bmad:context` block still describes secret reset without the new server-side `resetSecret` attestation gate; refresh it (via bmad-project-context) once the backend half of plan-attestation-join-and-gated-reset lands in WiSaw.cdk.
  evidence: Quick-lens review pass 1, deferred per step-04 rules (fix edits an agent-context file, and the block is refresh-managed); the gate is only authoritative once the backend `resetSecret` mutation ships, so the app-side note would describe a half-shipped invariant until then.

## Deferred from: code review (2026-12-13)

- deleteFriendship (src/screens/FriendsList/friends_helper.js) cleans the local contact store BEFORE the network call, so an attestation-rejected (or any failed) delete leaves the friend removed locally while the server keeps the friendship. Pre-existing ordering, not caused by feat/attested-mutations; the gate makes rejections more frequent only for stale clients. Fix idea: move local cleanup after the confirmed server delete, or compensate on failure. Source: branch-level code review of feat/attested-mutations (triage F3).

## Deferred from: backend gate formal review (2026-12-13)

- WiSaw.cdk `_bmad-output/plan-attested-mutations-backend-gate.md` frontmatter is stale (`review: 'pending'`, `lenses_ran: []`) while the same file records a completed four-lens review — status-driven tooling could misread it. Fix: update the frontmatter when the backend prompt below is applied. Source: backend-scoped code review triage F4.

## Deferred from: rejection-UX formal review (2026-12-13)

- The recovery link skips addPhotoToWave (QUEUE_OWNED_MUTATIONS), so the 5 non-queue wave-add call sites (PhotoSelectionMode/index.js:134, UngroupedPhotosCard/index.js:109, hooks/usePhotoActions.js:170 and :226, WavesHub) get no episode toast and no auto-relaunch on an attestation rejection — they keep their own generic error toast only. Accepted tradeoff (restoring coverage needs call-context the link lacks); revisit if the hitl forced-rejection run shows users stranded on those flows. Triage ref F2.

## Deferred from: code review of plan-fix-comment-refresh-ui (2026-12-15)

- source_plan: `_bmad-output/initiative-feed-targeting-from-lists/plan-fix-comment-refresh-ui.md`
  summary: useFeedLoader photo-refresh handler has no per-photoId sequencing guard — two rapid same-photo refresh events (e.g. add then quick delete) can resolve out of order and leave the thumb with stale lastComment/commentsCount/watchersCount until the next refresh.
  evidence: Found by the Block-4 formal review lenses blind-hunter+edge-case-hunter (triage F1, verdict medium); the race predates commit 233e3d96 (identical concurrent chain shape) and was not caused or exposed by it, so it was deferred rather than patched in that change. Reachable per the reviewers' trace: two emitPhotoRefresh events within one round-trip.

## Deferred from: bmad-build review of plan-hide-fabs-during-comment-edit (2026-12-15)

- source_plan: `_bmad-output/initiative-feed-targeting-from-lists/plan-hide-fabs-during-comment-edit.md`
  summary: The screen-level single `isCommentEditing` flag can bring both feed FABs back while another photo's comment input is still open — open A's input, blur it empty, open B's input, close B → both FABs return with A's row still open.
  evidence: Quick-lens finding 1, verdict low; reachability verified (Photo/index.js:1346 renders the add-comment row on every card; :958 empty-blur early return keeps A's input open; PhotosList/index.js:183 one boolean flag). Pre-existing since the single-flag design — SearchFab behaved identically before this change — so deferred rather than patched; a refcount or "any input open" state would fix it.
