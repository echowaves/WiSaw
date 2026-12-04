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

- Action: Block 3 accepted after Thoughts move on Block 3 (findings F1/F2/F3 all dispositioned, see entries 5–6). Presented Block 4 (capture-time signing at enqueue).
- Result: No code changes made during Block 3 review. Block 4 current.
