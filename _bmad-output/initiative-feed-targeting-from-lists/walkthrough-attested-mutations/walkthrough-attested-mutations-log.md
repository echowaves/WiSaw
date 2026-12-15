# Review log: feat/attested-mutations walkthrough (WiSaw + WiSaw.cdk)

Target: feat/attested-mutations — WiSaw efb9c01d..679d5002; WiSaw.cdk b17d5e1, abaa8e1

## 1 — orientation — target survey

Session: e1156934-a5f7-4a85-ade7-aee775b1105f · Timestamp: 2026-12-12T17:45:00-05:00

- Action: Enumerated both branches; read backend gate implementation in full (_gate.ts, index.ts dispatcher diff, delete.ts diff, abaa8e1 hardening).
- Result: User's confirmation request answered — the gate IS a real implementation (dispatcher enforcement point + guard + deleteFriendship resolver fix), resolvers deliberately untouched per recorded deviation (WiSaw 823a94e6). No findings yet.
- Evidence: WiSaw.cdk lambda-fns/controllers/attestation/_gate.ts; lambda-fns/index.ts ~413; tests/mutation-attestation-gate.js 14/14 run on checkout.
- Open: User confirmation of Block 1.

## 2 — Block 1 — Second opinion move

Session: e1156934-a5f7-4a85-ade7-aee775b1105f · Timestamp: 2026-12-12T17:52:00-05:00

- Action: Fresh subagent (no session context) audited both repos against the implementation claim; host verified its two open caveats: CDK resolver mapping covers all 36 schema mutations (lib/resources/resolvers.ts, cross-checked against schema) and traceWrap rethrows.
- Result: Claim HOLDS on all 5 questions. Caveats surfaced, none blocking: (1) deleteFriendship uuid: String! breaks old deployed clients until app release — already the rollout plan's one-window rule; (2) psql.connect() failure inside the gate throws a raw connection error, not the distinguishable message (fail-closed); (3) enforcement completeness rests on the handler-set-vs-schema test pin + CDK mapping (both verified equal, 36/36). Disposition: recorded; no code changes from this move.
- Evidence: subagent report (file:line per question); lib/resources/resolvers.ts 36 Mutation mappings == schema 36; tests 14/14.
- Open: Block 1 user confirmation still pending.

## 3 — Block 2 — Draw move

Session: e1156934-a5f7-4a85-ade7-aee775b1105f · Timestamp: 2026-12-12T17:55:00-05:00

- Action: Drew a sequence diagram of one gated mutation across app links → AppSync → dispatcher guard → resolver, marking NEW/CHANGED/UNCHANGED; rendered in chat (mermaid) and saved as source.
- Result: No new findings; diagram reflects verified code (incl. abaa8e1 hardening). Disposition: informational.
- Evidence: walkthrough-attested-mutations/attested-mutations-sequence.md
- Open: Block 2 user confirmation.

## 4 — Block 2 — Second opinion (mechanism flow)

Session: e1156934-a5f7-4a85-ade7-aee775b1105f · Timestamp: 2026-12-12T18:05:00-05:00

- Action: Fresh subagent verified the 5-step mechanism, searched for bypass paths, carrier coverage, and the double-toast trap.
- Result: Steps accurate with detail corrections — link fires only main/blocked variants (C is queue-only); createPhoto owned by queue handler, not link; "live row" = existence-only (no TTL on DeviceAttestations by design, per initiative Assumption); no second mutation paths (single ApolloClient, all .mutate via gqlClient, only direct fetch is presigned S3 PUT). Q4: no double toast (episode flag set synchronously), BUT queue-origin addPhotoToWave rejections get main-flow copy ("Not saved") though the photo WAS uploaded — misleading wording; the site's variant:'queue' arg is inert there due to observer ordering. Disposition: mechanism description corrected in narrative; addPhotoToWave copy issue → candidate finding, pending user decision (fix or accept-and-record).
- Evidence: subagent report with file:line; photoUploadService.js:889-913; attestationRecovery.js:171-174,199,204.
- Open: user on the addPhotoToWave copy finding; Block 2 confirmation.

## 5 — Block 2 — Finding fix (deferredToast)

Session: e1156934-a5f7-4a85-ade7-aee775b1105f · Timestamp: 2026-12-12T18:15:00-05:00

- Action: User chose "fix". Patched attestationRecovery.js (deferredToast option, deduped a stray duplicated comment) + photoUploadService wave-add catch (keeps accurate info copy on attestation rejections) + 2 new handler tests + updated the S-07 site test; recorded in story 3.1 plan's Plan Change Log.
- Result: Disposition: fixed. Rationale for handler option over link skip: addPhotoToWave has 6 non-queue call sites (PhotoSelectionMode, UngroupedPhotosCard, usePhotoActions x2, WavesHub) needing link coverage. Verification: full suite 247/248 (pre-existing queueWriteLock failure only); lint clean on changed files.
- Evidence: src/utils/attestationRecovery.js:171; src/screens/PhotosList/upload/photoUploadService.js:902-916; tests in attestationRecovery.test.js and photoUploadService.test.js.
- Open: Block 2 confirmation.

## 6 — Block 2 — Formal review move (bmad-code-review, both repos)

Session: e1156934-a5f7-4a85-ade7-aee775b1105f · Timestamp: 2026-12-13T11:45:00-05:00

- Action: Full four-lens formal review of the combined branch diff (WiSaw code + WiSaw.cdk, review_mode no-plan; user picked no-plan at the step-01 checkpoint). 24 raw findings normalized/triaged; 6 dedup findings (3 medium, 3 low), 16 rejected with refutations.
- Result: User chose "apply every patch": F1 chain pin (src/utils/__tests__/gqlClientChain.test.js), F2 queue-variant copy tests, F4 string-carrier suppression, F5 getter-failure log, F6 rename — committed 2df0a9f3. F3 deferred (pre-existing deleteFriendship cleanup order) to deferred-work.md. Suite 252/253 (pre-existing baseline failure only); lint clean.
- Evidence: commit 2df0a9f3; triage temp file (cleaned post-commit); deferred-work.md entry.
- Open: Block 2 user confirmation.

## 7 — Block 2 accepted

Session: e1156934-a5f7-4a85-ade7-aee775b1105f · Timestamp: 2026-12-13T11:50:00-05:00

- Action: User confirmed Block 2 after the diagram, second opinion, and formal-review moves (patches 2df0a9f3 applied within it).
- Result: Block 2 checked in narrative; Block 3 presented. Trees clean at accept time.
- Open: Block 3 confirmation.

## 8 — Block 3 — Formal review move (backend-scoped)

Session: e1156934-a5f7-4a85-ade7-aee775b1105f · Timestamp: 2026-12-13T12:00:00-05:00

- Action: Four-lens formal review of the WiSaw.cdk branch diff only (no-plan mode, claims = backend commit messages). 15 raw -> 4 dedup findings (1 medium, 3 low); 11 rejected with refutations (verified trace.ts logging default, reset.ts connect idiom, app uuid already shipped in e9155f44, etc).
- Result: All surviving fixes live in ../WiSaw.cdk which AGENTS.md forbids editing from this session — route is a copy-paste-ready backend prompt, pending user choice. F4 (stale backend plan frontmatter) deferred to deferred-work.md. vg found no gaps; ia confirmed the diff implements the intent's strongest readings with only the recorded deviations.
- Evidence: triage temp file cr-backend-triage (cleaned post-session); deferred-work.md.
- Open: user choice on handling the backend prompt.

## 9 — Block 3 — Backend prompt generated

Session: e1156934-a5f7-4a85-ade7-aee775b1105f · Timestamp: 2026-12-13T12:25:00-05:00

- Action: User chose option 1. Emitted copy-paste prompt for the WiSaw.cdk workspace covering F1 (rejection logging), F2 (schema comment accuracy), F3 (two test pins), F4 (frontmatter cleanup as optional). Saved as tickets/epic-rejection-ux-rollout/prompt-backend-gate-review-patches.md; temp triage/diff/claims files cleaned.
- Result: Disposition: patches handed off (policy: this session never edits ../WiSaw.cdk). Nothing deferred beyond F4's deferred-work entry.
- Evidence: commit 6682d737; prompt file in the epic folder.
- Open: Block 3 user confirmation; backend prompt execution is user-side.

## 10 — Block 3 accepted

Session: e1156934-a5f7-4a85-ade7-aee775b1105f · Timestamp: 2026-12-13T12:35:00-05:00

- Action: User confirmed Block 3 after the backend-scoped formal review and prompt handoff (6682d737, bbf75f68).
- Result: Block 3 checked; Block 4 presented. Tree clean at accept.
- Open: Block 4 confirmation.

## 11 — Block 4 — Second opinion move

Session: e1156934-a5f7-4a85-ade7-aee775b1105f · Timestamp: 2026-12-13T12:45:00-05:00

- Action: Fresh subagent verified the attachment claim: link semantics, 30-name set equality vs schema (programmatic, both directions), cycle story, deleteFriendship callers (all 3 screens pass uuid; route wrappers thin), test honesty.
- Result: Holds on all five questions. Latent-only caveats (no live path): declared-but-unbound / fragment-root docs would merge variables invisibly (none exist — 57 gql literals AST-scanned); getStoredDeviceUUID never throws (link's catch is defensive belt); chain-pin test is a shallow tripwire, not a behavioral pin — all noted, no action taken. deleteFriendship uuid-String! required-ness was already covered by the rollout plan + backend prompt F2.
- Evidence: subagent report with file:line; no code changes.
- Open: Block 4 confirmation.

## 12 — Block 4 accepted

Session: e1156934-a5f7-4a85-ade7-aee775b1105f · Timestamp: 2026-12-13T12:50:00-05:00

- Action: User confirmed Block 4 after the second-opinion move (000c01f1).
- Result: Block 4 checked; Block 5 presented. Tree clean at accept.
- Open: Block 5 confirmation.

## 13 — Block 5 — Second opinion move + drift fixes

Session: e1156934-a5f7-4a85-ade7-aee775b1105f · Timestamp: 2026-12-13T13:10:00-05:00

- Action: Fresh subagent audited the rejection UX against DESIGN.md/EXPERIENCE.md. Q1/Q2/Q4/Q6 hold; Q3 holds-with-caveat (carry-all false-branch toasts rely on per-site rethrow); Q5 FAILS on two contract drifts.
- Result: Drift 1 (detail sheet shows "Unknown error" on the dominant link path — extractErrorReason read only .graphQLErrors, not Client 4's .errors carrier) FIXED in showErrorToast.js graphQLErrorsMessage. Drift 2 (queue-origin addPhotoToWave fired the link's wrong "Not saved" variant before the site's catch; deferredToast was dead) FIXED per user choice: link now skips addPhotoToWave too (QUEUE_OWNED_MUTATIONS = createPhoto + addPhotoToWave), the queue site owns the episode with the queue variant + its accurate copy. Accepted tradeoff recorded in code: non-queue wave-add callers keep their own error toasts and forgo auto-relaunch. Tests updated (skip test now covers both queue-owned mutations; S-07 asserts no deferredToast). Suite 252/253 (pre-existing baseline failure); lint clean.
- Evidence: src/utils/showErrorToast.js (graphQLErrorsMessage); src/utils/attestationRecovery.js (QUEUE_OWNED_MUTATIONS); src/screens/PhotosList/upload/photoUploadService.js (wave-add catch); updated tests.
- Open: Block 5 confirmation.

## 14 — Block 5 — Formal review move + patches

Session: e1156934-a5f7-4a85-ade7-aee775b1105f · Timestamp: 2026-12-13T15:20:00-05:00

- Action: Four-lens formal review of the app src/ diff since the story-3.1 baseline (no-plan mode; intent = story 3.1 EARS + DESIGN/EXPERIENCE contracts). 15 raw -> 4 dedup (1 high, 2 medium, 1 low), 8 rejected with evidence.
- Result: User chose apply-every-patch. F1 (high, regression from c558f389: false "Photo kept" toast on queue wave-add) fixed — site marks episode via deferredToast, accurate info copy only. F3 (medium: .errors carrier untested) fixed — showToast.test.js case added. F4 (low: stale comments/inverted assertion) fixed. F2 (medium: link-skip strips recovery from 5 non-queue wave-add callers) deferred to deferred-work.md per recommendation (a). Committed 3ef1459e. Suite 253/254 (pre-existing baseline failure); lint clean on touched files.
- Evidence: commit 3ef1459e; deferred-work.md entry.
- Open: Block 5 confirmation.

## 15 — Block 5 accepted

Session: e1156934-a5f7-4a85-ade7-aee775b1105f · Timestamp: 2026-12-13T15:25:00-05:00

- Action: User confirmed Block 5 after the formal-review move and patches (3ef1459e, 99a09a10); F2 deferred+tracked.
- Result: Block 5 checked; Block 6 (periphery, final) presented. Tree clean at accept.
- Open: Block 6 confirmation, then Wrap-up.
