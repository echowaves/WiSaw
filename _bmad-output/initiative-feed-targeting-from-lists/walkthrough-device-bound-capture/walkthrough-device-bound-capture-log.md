# Review log: walkthrough-device-bound-capture

Target: commit 445ea055 (branch main, parent ef0a1b74) — device-bound photo capture Option A; app-side only, backend lands via plan-device-bound-photo-capture-backend-prompt.md.

## 1 — orientation — session start

Session: 4191a220-fe2e-48b7-ae23-910cc0dd4e58 · Timestamp: 2026-12-04T09:04:58-05:00

- Action: Oriented review to commit 445ea055 (walkthrough invoked right after bmad-build step 5). Read plan intent; no ticket file covers this work. Created narrative with 8 blocks; Block 1 (Intent) current.
- Result: Target and intent confirmed from plan frozen Intent section. No findings yet.
- Evidence: _bmad-output/initiative-feed-targeting-from-lists/plan-device-bound-photo-capture.md (status built, review quick, lenses_ran [quick]).

## 2 — periphery/backend prompt — handoff

Session: 4191a220-fe2e-48b7-ae23-910cc0dd4e58 · Timestamp: 2026-12-04T09:09:00-05:00

- Action: Reviewer asked to hand the backend prompt to a WiSaw.cdk session. No suitable existing session; created independent session d3df334b-b258-4ce9-9e3a-c967d007f240 in workspace /Users/dmitry/hacks/wisaw/WiSaw.cdk (no worktree) with the full prompt embedded.
- Result: Backend implementation (schema args, device_secrets/capture_nonces migrations, atomic verification in create.ts) delegated there; app repo untouched per policy. Status was inProgress at handoff.
- Evidence: plan-device-bound-photo-capture-backend-prompt.md content sent verbatim plus pointer to ../WiSaw/src/utils/deviceCredential.js as ground truth.

## 3 — block 1 intent — accepted, moving on

Session: 4191a220-fe2e-48b7-ae23-910cc0dd4e58 · Timestamp: 2026-12-04T09:44:39-05:00

- Action: Reviewer said "continue the walk through" after viewing Block 1; treated as acceptance of Intent. Presented Block 2 (Broad strokes).
- Result: Block 1 accepted with no edits/findings. Block 2 current.

## 4 — backend parity — verification against WiSaw.cdk commit 145ca00

Session: 4191a220-fe2e-48b7-ae23-910cc0dd4e58 · Timestamp: 2026-12-04T15:35:00-05:00

- Action: Reviewer asked to verify backend implementation. Read WiSaw.cdk 145ca00 (schema, captureRecord.ts util, create.ts, registerDeviceSecret.ts, migrations, resolver wiring) + ran its mocha suite (21 passing). Ran independent cross-repo integration check: real app signCaptureRecord (jest scratch, since deleted) signed a vector; real backend verifyCaptureHmac/canonicalCaptureBytes verified video+image vectors, rejected cross-type.
- Result: Contract parity confirmed — canonical bytes key order, RFC HMAC (node createHmac vs app hand-rolled agree), capturedAt integer-in-Float!, uuidv4 nonce regex, strict base64 round-trip, timingSafeEqual (closes Block 3 finding #3 server-side), fail-closed on missing/corrupt secret, atomic photo+nonce CTE insert, retry-vs-replay handling, upsert registerDeviceSecret write-only. Backend deferred-work.md records: no nonce pruning yet, no device revocation path, Option B parked — consistent with plan scope.
- Open: Rollout ordering — createPhoto capture* args are REQUIRED now; app builds before 445ea055 will be rejected at the GraphQL layer once backend deploys (manual deploy per policy). Not a defect; deployment sequencing decision for the reviewer.

## 5 — block 3 credential module — thoughts findings

Session: 4191a220-fe2e-48b7-ae23-910cc0dd4e58 · Timestamp: 2026-12-04T15:40:00-05:00

- Action: Thoughts move on Block 3 (src/utils/deviceCredential.js).
- Result: F1 MED open — hashPhotoFile deviceCredential.js:225 loads whole file into memory at queue time; OOM risk for large videos; photoHash is forensic-only so a bounded-prefix hash is a cheap fix if reviewer wants it in this slice. F2 accepted as-is — symmetric secret stored recoverable server-side (inherent to Option A; Option B is the structural fix). F3 fixed — non-constant-time compare client-side is harmless; backend uses timingSafeEqual (confirmed in WiSaw.cdk 145ca00).
- Open: F1 disposition pending reviewer decision.

## 6 — block 3 F1 — disposition

Session: 4191a220-fe2e-48b7-ae23-910cc0dd4e58 · Timestamp: 2026-12-04T15:37:00-05:00

- Action: Reviewer noted videos are capped at 5s; checked enforcement.
- Result: F1 accepted as-is — videoMaxDuration: 5 enforced by OS picker (src/hooks/useCameraCapture.js:51), camera-only path into queueFileForUpload, worst realistic file ~tens of MB transient in memory. Revisit only if duration cap rises or library import is added.
- Open: none from F1.

## 7 — block 3 credential module — accepted

Session: 4191a220-fe2e-48b7-ae23-910cc0dd4e58 · Timestamp: 2026-12-04T15:38:00-05:00

- Action: Block 3 accepted after Thoughts move (findings F1/F2/F3 all dispositioned, see entries 5–6). Presented Block 4 (capture-time signing at enqueue).
- Result: No code changes made during Block 3 review. Block 4 current.

## 8 — block 4 enqueue signing — thoughts findings + dispositions

Session: 4191a220-fe2e-48b7-ae23-910cc0dd4e58 · Timestamp: 2026-12-04T15:51:32-05:00

- Action: Thoughts move on Block 4 (queueFileForUpload signing, photoUploadService.js:504-578).
- Result: F4 deferred — crash between durable copy (:529) and addToQueue (:560) orphans <photoId>.src; no orphan sweep exists (pattern predates 445ea055; signing widened the window). Deferred fix: app-start sweep deleting .src files with no matching photoId in persisted queue. F5 accepted as-is — capturedAt is enqueue-time device clock, informational only; nonce PK is the anti-replay gate per frozen Gate-2 decision. F6 accepted as-is — unexpected asset.type yields canonical mismatch → server rejects (fails loud). Verified addToQueue failure also deletes .src via inner catch (:562).
- Open: F4 deferred work item awaiting a future slice.

## 9 — block 4 enqueue signing — accepted

Session: 4191a220-fe2e-48b7-ae23-910cc0dd4e58 · Timestamp: 2026-12-04T15:55:16-05:00

- Action: Block 4 accepted; F4 deferred (entry 8), F5/F6 accepted as-is. Presented Block 5 (upload presentation, generatePhoto).
- Result: No code changes during Block 4 review. Block 5 current.

## 10 — block 5 upload presentation — F7 fixed in code

Session: 4191a220-fe2e-48b7-ae23-910cc0dd4e58 · Timestamp: 2026-12-04T16:10:00-05:00

- Action: Reviewer chose fix-now for F7 (stale record from superseded secret deadlocks queue[0]). Implemented in generatePhoto: verifyCaptureRecord against current secret (type rebuilt from video boolean, matching backend); mismatch throws code STALE_CAPTURE_RECORD; processCompleteUpload classifies unrecoverable 'stale-capture-record'; missing secret stays untagged (queued). 2 new tests in captureRecord.test.js; photoUploadService.test.js video-staging fixtures re-signed (stub hmac was unverifiable — correctly rejected by new gate). Plan Change Log entry added.
- Result: Commit 641ae1df. Full suite 188 pass / 1 pre-existing flaky (queueWriteLock); lint at baseline. Block 5 still current pending reviewer close.

## 11 — block 5 upload presentation — accepted

Session: 4191a220-fe2e-48b7-ae23-910cc0dd4e58 · Timestamp: 2026-12-04T16:16:41-05:00

- Action: Block 5 accepted. It changed during review (F7 fix + tests, commit 641ae1df). Presented Block 6 (queue validation & legacy items, processCompleteUpload at photoUploadService.js:826).
- Result: F7 closed via code change; F-shape checks noted as defense-in-depth. Block 6 current.

## 12 — block 6 queue validation — accepted, no findings

Session: 4191a220-fe2e-48b7-ae23-910cc0dd4e58 · Timestamp: 2026-12-04T18:03:03-05:00

- Action: Thoughts on Block 6 then accepted. Verified unrecoverable items are user-visible (UploadQueueModal badge :199, GlobalUploadBanner count :66) with Delete affordances; toasts bounded once per item; getPhotoById-before-validation nitpick noted (one wasted read per dead item), not worth changing.
- Result: No changes. Block 7 current. NOTE for Block 7: resetSecret (Secret/reducer.js:117) does NOT delete DEVICE_SECRET_KEY — identity reset keeps the same secret, re-registers it under the new uuid; F7's stated "identity reset" example in commit 641ae1df is wrong (stale records arise from corruption-driven re-mint instead). Correction pending.

## 13 — block 7 credential lifecycle — accepted + F7-example correction

Session: 4191a220-fe2e-48b7-ae23-910cc0dd4e58 · Timestamp: 2026-12-04T18:48:08-05:00

- Action: Thoughts on Block 7. Verified: iOS reinstall inherits uuid+secret+flag together (both in SecureStore) — no orphaned-uuid deadlock; startup ensure is non-blocking (_layout.tsx:216 try/catch); getUUID ephemeral fallback on SecureStore failure is pre-existing and harmless to verification; mint race theoretical, F7 mitigates. Correction landed (commit 2b63ea6d): resetSecret keeps DEVICE_SECRET_KEY, so identity resets do NOT stale queued records — real trigger is corrupt-store re-mint; comments/tests updated, commit message of 641ae1df left as history with this entry as the correction record.
- Result: Block 7 accepted; close of log-entry-12 NOTE. Security note recorded: iOS Keychain survives uninstall → device sold un-erased inherits identity+anchor (revocation gap, Option B territory). Block 8 current.

## 14 — block 8 periphery — N1/N2 applied

Session: 4191a220-fe2e-48b7-ae23-910cc0dd4e58 · Timestamp: 2026-12-04T19:05:00-05:00

- Action: Thoughts on Block 8 found two convention nits; reviewer approved fixes. N1: deviceCredential.test.js moved to src/utils/__tests__/ (repo's only test-layout convention), 3 relative require/mock paths updated. N2: backend prompt header now records APPLIED → WiSaw.cdk 145ca00; plan change log gained a provenance entry and the F7 entry's wrong "identity reset" example was corrected in place.
- Result: Commit eedb9a79. Full suite 188 pass / 1 pre-existing flaky (queueWriteLock). Noted for wrap-up: plan status still 'built' — flip to done at reviewer's discretion; queueWriteLock flakiness suggested as future hygiene slice.

## 15 — all blocks complete — wrap-up offered

Session: 4191a220-fe2e-48b7-ae23-910cc0dd4e58 · Timestamp: 2026-12-04T19:34:41-05:00

- Action: Block 8 accepted (N1/N2 applied). All 8 blocks visited; review complete pending reviewer's wrap-up decision.
- Result: Findings all dispositioned: F1/F2/F5/F6 accepted, F3 fixed server-side, F4 deferred (orphan sweep), F7 fixed (641ae1df) + corrected (2b63ea6d). Commits this review: c360eeed docs, 641ae1df fix, 2b63ea6d comment, eedb9a79 tidy. Wrap-up candidates offered: commit walkthrough files, flip plan status built→done, push origin/main (5 local commits), backend deploy sequencing reminder.
