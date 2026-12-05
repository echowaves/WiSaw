# Review log: walkthrough-device-bound-capture-fullstack

Target: device-bound photo capture (Option A) as one feature across two repos — `WiSaw` `feat/device-bound-capture` vs `main` (`ef0a1b74`, 10 src files +1175/−29) and `WiSaw.cdk` `feat/device-bound-capture` vs `main` (8 src files +559/−47). Re-review; each half was already walked through and closed separately.

## 1 — orientation — target and framing confirmed

Session: 2ff21315-213d-4f81-b9dc-0e1029e68611 · Timestamp: 2026-12-05T11:35:00-05:00

- Action: Oriented from the WiSaw.cdk backlog ticket (only doc covering both legs), the app plan, and both prior walkthroughs. Reviewed source in both repos: app deviceCredential.js / photoUploadService.js / Secret reducer; backend create.ts / captureRecord.ts / registerDeviceSecret.ts / schema / dispatch / migrations.
- Result: Reviewer chose target = both branches vs main (whole feature, contract included), artifact = new combined narrative in this repo, and WiSaw.cdk read-only (backend findings reported, not patched, per AGENTS.md). No prior findings carried in; both earlier reviews are closed with all findings dispositioned.
- Evidence: _bmad-output/initiative-feed-targeting-from-lists/plan-device-bound-photo-capture.md; ../../WiSaw.cdk/_bmad-output/backlog/story-device-bound-photo-capture.md; prior narratives in walkthrough-device-bound-capture/ and WiSaw.cdk _bmad-output/seo-indexing/walkthrough-device-bound-capture/.
- Open: none.

## 2 — block 1 — second opinion on the intent claims

Session: 2ff21315-213d-4f81-b9dc-0e1029e68611 · Timestamp: 2026-12-05T11:52:00-05:00

- Action: Fresh subagent (no review context, read-only, no review skills) checked 14 intent/boundary claims against both repos' source. Verdicts I then re-verified myself: 11 VERIFIED, 2 PARTLY (claims 3 and 14 — both about `type`), 0 WRONG.
- Result: Two findings, both app-side, both to be folded into later blocks (not Block 1's shape):
  - F1 LOW-MED open — `type` is signed raw but re-derived on verify, so an asset type that is neither 'video' nor derivable makes a capture permanently unpublishable, and the app's own stale gate mislabels it. Sign site uses the raw picker asset type (photoUploadService.js:539 ← useCameraCapture.js:80, `assets[0].type`, union includes 'livePhoto'/'pairedVideo'/null per expo-image-picker ImagePicker.types.d.ts:263); verify site re-derives `video ? 'video' : 'image'` (photoUploadService.js:747) and the backend does the same (captureRecord.ts:50). `type` is NOT stored on the captureRecord (:540). Consequence for type=null (documented as possible from some Android ContentProviders): canonical bytes say `"type":null`, both verifiers rebuild `"image"` → STALE_CAPTURE_RECORD → item marked unrecoverable with a "superseded device secret" reason that is false. Backend half of this is already an accepted boundary in the ticket; the app self-reject and the wrong label are new. Fix is the app-side pin the ticket already asks for: normalize at sign time to the same derivation.
  - F2 LOW open — `photoHash` hashes bytes that are never uploaded. Hash is taken over the durable original `<photoId>.src` (photoUploadService.js:536); the object actually PUT is the 3000px WebP recompression at `localImgUrl` (:421-438, :688-694). No functional break (hash is forensic-only), but it makes the field name misleading and it invalidates the deferred-work proposal that `processUploadedImage` could compare the stored object against `photoHash` — that comparison could never match as the pipeline stands.
- Rejected as already-recorded, not new: nonce pruning absent, no revocation path, unauthenticated anchor overwrite, ungated presigned PUT, no volume cap, cleartext anchors in backups, 365-day API key expiry (pre-existing, not this change). All are in WiSaw.cdk/_bmad-output/deferred-work.md or the ticket's Boundaries.
- Noted, not raised: the app logs the whole queue entry including `hmac` and `photoHash` (photoUploadService.js:559) while the backend deliberately never logs the hmac (create.ts:336). The hmac is bound to one record and travels to the server anyway, so no forgery value; asymmetry only.
- Evidence: subagent report in this session; spot-checked useCameraCapture.js:44-83, photoUploadService.js:413-445/504-580/688-694, captureRecord.ts:44-52, app-sync.ts:16-22, deferred-work.md.
- Open: F1 and F2 dispositions belong to Blocks 3/4 and 9 respectively. Block 1 still current, no edits made.

## 3 — block 1 — accepted; block 2 current

Session: 2ff21315-213d-4f81-b9dc-0e1029e68611 · Timestamp: 2026-12-05T12:10:00-05:00

- Action: Reviewer said "done" on Block 1 after the second opinion; treated as acceptance of Intent. Presented Block 2 (Broad strokes).
- Result: Block 1 accepted with no edits — the second opinion's F1/F2 are app-side contract findings, not intent defects, and are parked for Blocks 3/4 and 9. Block 2 current. Tree dirty: the two new walkthrough files are untracked; asked whether to commit before continuing.
- Open: commit decision on the walkthrough folder.

## 4 — block 2 — Draw move; diagram source saved

Session: 2ff21315-213d-4f81-b9dc-0e1029e68611 · Timestamp: 2026-12-05T12:12:00-05:00

- Action: Reviewer chose Draw on Block 2 and declined to commit the walkthrough folder. Wrote a sequence diagram of the whole feature across both repos in three phases (mint, sign at capture, verify-then-write), marking every NEW component. Source: device-bound-capture-flow.mmd in this folder.
- Result: Diagram presented in-session as a rendered mermaid block, since the host renders mermaid. Raster/SVG export was not possible: mermaid-cli needs to launch Chrome and the sandbox refuses it (`sandbox_extension_issue_file_to_process failed for /Applications/Google Chrome.app`, then Crashpad xattr denied under ~/Library). Not retried through another route. Reviewer declined the commit, so the folder stays untracked.
- Open: if a committed image is ever wanted, it has to be rendered outside the sandbox.

## 5 — block 2 — accepted; block 3 current

Session: 2ff21315-213d-4f81-b9dc-0e1029e68611 · Timestamp: 2026-12-05T12:15:00-05:00

- Action: Block 2 accepted after the Draw move. Presented Block 3 (the byte contract), leading with the second opinion's F1.
- Result: Narrative now links the diagram from Block 2's checklist line. Walkthrough folder still untracked by the reviewer's choice. Block 3 current.
- Open: F1 (type signed raw, re-derived on verify) and F2 (photoHash covers bytes never uploaded) are the live items for this block and Block 9.

## 6 — block 3 — F8 fixed in code (the second opinion's F1)

Session: 2ff21315-213d-4f81-b9dc-0e1029e68611 · Timestamp: 2026-12-05T12:20:00-05:00

- Action: Reviewer chose fix-now, app side, "your call" on the mechanism. Chose normalize-at-sign over store-and-read-back: storing `type` on the record would NOT fix it, because the backend rebuilds `type` from the `video` boolean (captureRecord.ts:50) and would still refuse; only making the signed value equal that derivation closes the loop without a backend deploy. Implemented at photoUploadService.js:541-546 (`signedType`), with the reasoning in a comment at the sign site. Plan Change Log entry F8 added.
- Result: 1 new test in captureRecord.test.js ("signs the type both verifiers rebuild, never the raw picker asset type") — signed enqueues with `type: 'livePhoto'`, asserts the hmac verifies against the rebuilt `type: 'image'` and NOT against the raw value. Proven to pin behaviour: reverting the source line makes it fail (Expected true / Received false), restoring it makes it pass. captureRecord.test.js 11/11 pass.
- Full suite: 189 pass / 1 fail. The failure is `queueWriteLock > keeps the write lock usable after a throwing mutation`, and it is NOT the flaky one the previous walkthrough recorded: it fails deterministically here (3/3 runs in isolation) and fails identically with my changes stashed, so it is pre-existing on this branch and unrelated to capture. Worth its own hygiene slice — an earlier log entry calling it "flaky" is now wrong.
- Lint: `HOME="$TMPDIR" npx ts-standard` on both changed files reports only pre-existing findings (unused `alert`, dot-notation on mockState keys, class-member spacing); none on the new lines. Baseline count unchanged.
- Not changed: the `STALE_CAPTURE_RECORD` message still says "superseded device secret". With F8 fixed, a mismatch now genuinely means a superseded secret or a corrupt record, so the wording is accurate again; the misleading-label half of F1 is resolved by the cause no longer arising.
- Open: F2 (photoHash covers bytes never uploaded) still for Block 9. Block 3 still current pending reviewer close. Nothing committed — reviewer declined commits earlier; source changes sit in the working tree.

## 7 — block 3 — accepted; block 4 current

Session: 2ff21315-213d-4f81-b9dc-0e1029e68611 · Timestamp: 2026-12-05T12:24:00-05:00

- Action: Block 3 accepted; it changed during review (F8 fix + test, uncommitted in the working tree). Presented Block 4 (capture-time signing at enqueue).
- Result: Narrative Block 3 line now notes the mid-review change. Block 4 current.
- Open: F2 for Block 9. Working tree carries the F8 source change plus the untracked walkthrough folder and the plan change-log edit.

## 8 — block 4 — F9 fixed, F2 documented; deferred register seeded

Session: 2ff21315-213d-4f81-b9dc-0e1029e68611 · Timestamp: 2026-12-05T12:32:00-05:00

- Action: Reviewer said "fix both". F9 (orphan `.src` sweep, the 2026-12-04 review's F4): implemented in `initPendingUploads` — three small helpers (`findOrphanedSourceCopies`, `removeOrphanedSourceCopies`, `SOURCE_SUFFIX`) plus a guarded sweep call, so a listing failure cannot stop startup. Claimed copies are matched by basename against every queue entry's `originalCameraUrl`; only `*.src` is ever a candidate.
- F2 (photoHash vs uploaded bytes): did NOT change the hashing. Making the signed hash cover the upload means signing after recompression, i.e. inside the upload step — which the capture record is designed never to do, and the server cannot validate either hash. So F2 is fixed as a documentation defect: the sign site now states that the hash covers the original capture and why. Told the reviewer this is a deliberate limitation of what "fix" can mean here.
- Result: Both findings also promoted into `_bmad-output/deferred-work.md`, which had NO capture entry before — F4/F2 and the queueWriteLock failure. Plan Change Log gained F9 and F2 entries. Two new tests in captureRecord.test.js; proven to pin behaviour by disabling the sweep (`Expected number of calls: 1 / Received: 0`).
- Suite: 191 pass / 1 fail — the fail is the pre-existing deterministic `queueWriteLock` case (see the new deferred-work entry; the earlier "flaky" label is corrected there). Lint: no findings on any new line.
- Open: Block 4 still current pending reviewer close. Everything from this review remains uncommitted at the reviewer's standing choice.

## 9 — block 4 — accepted; block 5 current

Session: 2ff21315-213d-4f81-b9dc-0e1029e68611 · Timestamp: 2026-12-05T12:35:00-05:00

- Action: Block 4 accepted; it changed during review (F9 sweep + F2 documentation, plus the deferred-work register seeded). Presented Block 5 (presenting and classifying the record).
- Result: Block 5 current. Working tree still carries every change from this review, uncommitted by the reviewer's standing choice.
- Open: none new.

## 10 — block 5 — accepted unchanged; block 6 current

Session: 2ff21315-213d-4f81-b9dc-0e1029e68611 · Timestamp: 2026-12-05T12:37:00-05:00

- Action: Reviewer declined a move and confirmed acceptance of Block 5 after the explanation. Presented Block 6 (the server gate).
- Result: No code changes in Block 5. Two points recorded as understood rather than as findings: the client-side re-verification is queue hygiene, not a trust boundary; and registration runs before the stale check by necessity — reordering it would break a fresh device's first upload, which has no anchor yet.
- Open: none.

## 11 — block 6 — accepted unchanged; block 7 current

Session: 2ff21315-213d-4f81-b9dc-0e1029e68611 · Timestamp: 2026-12-05T12:40:00-05:00

- Action: Reviewer declined a move; Block 6 accepted. Verified the gate's ordering myself against create.ts:254-296 (assertValidUuid → connect → _verifyCapture → nonce pre-check → abuse count → reverseGeocode → insert), so a record that never verifies costs one anchor lookup and no billed work. Presented Block 7.
- Result: No findings, no changes. Noted structurally: `photoId` is not one of the four capture args because the server rebuilds the signed bytes from the *argument*, so a tampered photoId breaks the hmac by construction instead of needing its own equality check.
- Open: none from Block 6.

## 12 — block 7 — F10 fixed app-side, F11 noted for the backend workspace

Session: 2ff21315-213d-4f81-b9dc-0e1029e68611 · Timestamp: 2026-12-05T12:48:00-05:00

- Action: F10 — a server refusal the app cannot classify retries forever, and the anchor-loss case is permanently self-locking because DEVICE_SECRET_REGISTERED_KEY is the only thing suppressing re-registration. Fixed on the app side: new `clearDeviceSecretRegistration()` in deviceCredential.js, called from processCompleteUpload's photo-error catch when the refusal names an unregistered device. The item is deliberately NOT marked unrecoverable — unlike a stale record it can become valid, and marking it would throw away a photo the user took. A wrong clear costs one registerDeviceSecret round-trip; a wrong keep costs the whole queue head-of-line. Matching is on the refusal's reason text (lowercased `includes`), which is the fragile part and is stated as such in the code comment; the GraphQL transport gives no error code to match on.
- F11 — the backend's justification for its refusal logging ("every app build older than the capture change rejects on every upload") does not hold: those builds fail AppSync argument validation and never reach the Lambda, so over-rejection is invisible in Lambda logs. Reviewed as NOTE only; backend is read-only from here per AGENTS.md. Needs landing in WiSaw.cdk as a comment correction — carried into the wrap-up as a backend prompt.
- Result: 2 new tests in captureRecord.test.js; proven to pin behaviour by disabling the branch (first test then sees the flag still set). Suite 193 pass / 1 fail — the fail is the pre-existing deterministic queueWriteLock case. Lint: the only new findings are dot-notation on `mockState['wisaw_device_secret_registered']`, matching the existing convention in that file (4 prior instances); left as-is for consistency.
- Open: F11 needs a WiSaw.cdk edit by a person or a delegated session.

## 13 — block 7 — accepted; block 8 current

Session: 2ff21315-213d-4f81-b9dc-0e1029e68611 · Timestamp: 2026-12-05T12:49:00-05:00

- Action: Block 7 accepted; it changed during review (F10 self-heal + 2 tests, uncommitted). Presented Block 8 (credential lifecycle across the two repos).
- Result: Block 8 current. F11 still owed as a WiSaw.cdk edit — carried to the wrap-up as a backend prompt.
- Open: F11.

## 14 — block 8 — F12 fixed at the root, not patched

Session: 2ff21315-213d-4f81-b9dc-0e1029e68611 · Timestamp: 2026-12-05T12:58:00-05:00

- Action: Reviewer chose fix. Root cause is that DEVICE_SECRET_REGISTERED_KEY recorded only the secret's SHA-256 fingerprint, so nothing tied a registration to a uuid: resetSecret keeps the secret and replaces the uuid, and the surviving flag keeps matching while the new uuid never registers. Fixed by binding the uuid into the flag (`registrationMarker` = `uuid:fingerprint`) in ensureDeviceSecretRegistered — the same trick the fingerprint already uses for a re-minted secret. resetSecret's flag delete is left as-is: it is now belt-and-braces, not load-bearing. Chosen over reordering the deletes because ordering cannot make a multi-key SecureStore write atomic and would still leave a window.
- Result: Migration is free — a bare-fingerprint flag from an older build simply mismatches, costing one re-register that upserts. 2 new tests in deviceCredential.test.js plus an updated assertion on the flag's shape; 3 tests fail against fully reverted pre-fix sources (I first proved it with only the comparison reverted, which passed for the wrong reason because the STORED format already differed — re-ran with both halves reverted before claiming the tests pin it). Suite 195 pass / 1 fail (pre-existing queueWriteLock). Lint: only the file's existing dot-notation convention on new lines; deviceCredential.js itself clean. Plan Change Log entry F10/F12 added.
- Open: F11 still owed in WiSaw.cdk. Block 8 still current pending reviewer close.

## 15 — block 8 — accepted; block 9 current

Session: 2ff21315-213d-4f81-b9dc-0e1029e68611 · Timestamp: 2026-12-05T12:59:00-05:00

- Action: Block 8 accepted; it changed during review (F12 uuid-bound registration flag + tests + plan entry, uncommitted). Presented Block 9 (what the gate does not reach, and ship order).
- Result: Block 9 current. F2's cross-repo consequence and F11 both belong to this block's discussion.
- Open: F11 owed in WiSaw.cdk; F2's invalid-comparison proposal recorded for that workspace.

## 16 — block 9 — boundaries verified; backend follow-up prompt emitted

Session: 2ff21315-213d-4f81-b9dc-0e1029e68611 · Timestamp: 2026-12-05T13:05:00-05:00

- Action: Reviewer chose the backend-prompt move. Verified every Block 9 boundary against source rather than the ticket: generateUploadUrl.ts:6-29 presigns for any caller-chosen key with no capture arg; buckets.ts:56 fires processUploadedImage on the .upload suffix, which derives photoId from the key and runs webp/thumb/dimensions/_activatePhoto/SEO sidecar/grouping with no record in existence; app-sync.ts:16-22 is API_KEY-only with a 365-day expiry. Wrote backend-capture-followups-prompt.md in this folder covering F11 and F2's consequence, with an explicit out-of-scope list so the deferred items are not folded in.
- Result: Two additions to the narrative: F2's sharpened consequence in the "does not bind place or content" bullet, and a new bullet recording that the rollback is ASYMMETRIC — reverting the backend is safe for new builds, reverting the migration strands every installed device. Periphery now links the backend prompt.
- Open: The prompt is a document, not a landed change — someone has to run it in the WiSaw.cdk workspace (or delegate a session there). Block 9 still current pending reviewer close.

## 17 — block 10 — accepted; all ten blocks closed

Session: 2ff21315-213d-4f81-b9dc-0e1029e68611 · Timestamp: 2026-12-05T13:10:00-05:00

- Action: Reviewed periphery against source and ran the backend suite (reviewer chose wrap-up next). `npx mocha tests/device-bound-capture.js` 48/48; `npm test` 477 pass / 6 fail.
- Result: F13 (periphery, not a defect in the change) — the ticket's AC8 says npm test should show no failures beyond the five known getSeasonBoundaries ones; there are six. The sixth is tests/edge-detail-truthfulness.js › "names production when nothing is configured", which exists byte-identically on main, sits in a file this branch never touches, and whose only test-file addition on the branch is device-bound-capture.js. Unrelated to capture and probably environmental (WISAW_IMG_BUCKET / fallback-warning state), but AC8's count is now wrong and whoever verifies it live will trip. Recorded in the narrative rather than chased, since it is out of this feature's scope.
- Review complete: all ten blocks accepted. Findings this review: F1/F8 fixed (normalized signed type), F2 documented, F4/F9 fixed (orphan .src sweep), F10 fixed (anchor-loss self-heal), F11 noted for WiSaw.cdk, F12 fixed (uuid-bound registration flag), F13 recorded. Suite 195 pass / 1 fail, the fail being the pre-existing deterministic queueWriteLock case now written into deferred-work.md.
- Open: everything uncommitted on feat/device-bound-capture (6 modified files + the new walkthrough folder); the WiSaw.cdk prompt is a document, not a landed change; Block 9's live-leg items (migrations, deploy, real-app create/replay/refusal) remain the operator's.
