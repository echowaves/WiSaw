# Review log: device attestation at launch

Target: WiSaw 17c2e3c5 + WiSaw.cdk b4abcfd on feat/device-bound-capture (local, unpushed)

## 1 — setup — review opened

Session: 15a0e350-a486-4fd8-a658-9d119d41672f · Timestamp: 2026-12-06T13:34:00-05:00

- Action: Oriented on target (two local commits built this session via bmad-build); confirmed no ticket covers it; intent taken from plan frozen block.
- Result: Narrative created with 7 blocks (intent, broad strokes, 4 slices, periphery). Review in progress; no findings yet.
- Evidence: [plan-device-attestation-at-launch.md](../plan-device-attestation-at-launch.md); commits WiSaw `17c2e3c5`, WiSaw.cdk `b4abcfd`.
- Open: All blocks unaccepted. Draw move (attestation handshake sequence diagram) offered to user.

## 2 — whole change — Draw move executed

Session: 15a0e350-a486-4fd8-a658-9d119d41672f · Timestamp: 2026-12-06T15:00:00-05:00

- Action: Drew the Stage-B launch attestation handshake as a mermaid sequence diagram (9 participants, alt/else for platform branches and verify outcome); marked all arrows new, noted Stage A deletion and the three review-patch deltas.
- Result: Source saved and rendered in chat (host mermaid) + VS Code markdown preview available. No findings from the draw itself.
- Evidence: [draw-attestation-handshake.md](draw-attestation-handshake.md)
- Open: Block 1 still current — awaiting user acceptance.

## 3 — whole change — Formal review executed (bmad-code-review)

Session: 15a0e350-a486-4fd8-a658-9d119d41672f · Timestamp: 2026-12-06T16:40:00-05:00

- Action: Ran the full 4-lens code review (blind-hunter, edge-case-hunter, verification-gap, intent-alignment) on the branch-vs-main code-only diff (1,601 lines) per the user's Formal-review move. User scoped the target: compare against main, skip the revert and BMad config changes.
- Result: 25 raw findings → 9 grouped (F1-F9) → 0 decision-needed, 7 patch (all applied by user's choice: four test pins, nonce-binding WHERE, comment/record corrections, uuid-bound record, Platform.OS restore, Android pre-flight reorder, order-proof contract test), 2 defer (entitlement-value TestFlight check; missing behavior spec), 11 rejected. Also found and fixed a latent test-harness bug: patch() restores ran FIFO, leaking stubs when a test double-patched (now LIFO). Backend 451 passing / 6 pre-existing failing; WiSaw 174 passing / 1 pre-existing failing; tsc clean; lint at baseline.
- Evidence: review section in [plan-device-attestation-at-launch.md](../plan-device-attestation-at-launch.md); triage temp file $TMPDIR/cr-device-attestation-triage.md; commits WiSaw a887bebb, WiSaw.cdk d4104bc + da6c718 (user's migration removal, preserved on top).
- Open: IA#1 confirmed the user deleted the drop migration deliberately (881d95a → now da6c718); records updated to say so. Block 1 still unaccepted.

## 4 — Block 1 — accepted

Session: 15a0e350-a486-4fd8-a658-9d119d41672f · Timestamp: 2026-12-06T16:43:30-05:00

- Action: User accepted Block 1 (intent) after the Draw and Formal-review moves.
- Result: Block 1 checked in narrative; Block 2 (broad strokes) presented. Tree note: walkthrough folder untracked; commits await user's call.
- Open: Blocks 2-7 unaccepted.

## 5 — branch sync — divergence resolved

Session: 15a0e350-a486-4fd8-a658-9d119d41672f · Timestamp: 2026-12-06T16:47:00-05:00

- Action: Walkthrough artifacts committed (ad2bf096). Both repos had diverged from origin/feat/device-bound-capture because the review patches amended already-pushed commits (remote held pre-review snapshots 17c2e3c5 / b4abcfd+881d95a). Verified remote tips held no unique content (diff = exactly the review patches), then force-pushed with lease per user's choice.
- Result: Both branches in sync — WiSaw ad2bf096, WiSaw.cdk d4104bc+da6c718. User's migration-removal commit re-materialized as da6c718 (same content/message, new hash); original 881d95a remains reachable via GitHub PR refs if ever needed.
- Open: Blocks 2-7 unaccepted; Block 2 current.

## 6 — Block 2 — accepted

Session: 15a0e350-a486-4fd8-a658-9d119d41672f · Timestamp: 2026-12-06T16:49:00-05:00

- Action: User accepted Block 2 (broad strokes) without moves.
- Result: Block 2 checked; Block 3 (Slice A: the rollback) presented. Tree clean, both repos in sync with origin.
- Open: Blocks 3-7 unaccepted.

## 7 — Block 3 — Test move executed

Session: 15a0e350-a486-4fd8-a658-9d119d41672f · Timestamp: 2026-12-06T16:52:00-05:00

- Action: Rollback check set: reverted-files-vs-main diffs, Option-A residue greps in both repos, old-migration absence, both test suites, INV-1 contract pin.
- Result: All green. Residue = 0 functional refs (2 historical comments in new migrations only). cdk 451/6-pre-existing, WiSaw 174/1-pre-existing (queueWriteLock fails on clean main too). Block 3 unaccepted yet — awaiting user.
- Open: Blocks 3-7.

## 8 — Block 3 — accepted

Session: 15a0e350-a486-4fd8-a658-9d119d41672f · Timestamp: 2026-12-06T16:53:00-05:00

- Action: User accepted Block 3 after the Test move confirmed rollback completeness.
- Result: Block 3 checked; Block 4 (app-side attestation) presented. Tree clean.
- Open: Blocks 4-7.

## 9 — Block 4 — Demo move executed

Session: 15a0e350-a486-4fd8-a658-9d119d41672f · Timestamp: 2026-12-06T16:57:00-05:00

- Action: Ran the 16 app-side attestation tests under a fake TTY; captured the app's runtime console output per matrix path; saved a mapped transcript.
- Result: 16/16 passed. Transcript: demo-app-tests.txt (linked from log). All app-side matrix rows (B-1…B-5 + reset edge) executed green this session. Block 4 unaccepted yet.
- Open: Blocks 4-7.

## 10 — Block 4 — accepted

Session: 15a0e350-a486-4fd8-a658-9d119d41672f · Timestamp: 2026-12-06T16:58:30-05:00

- Action: User accepted Block 4 after the Demo move.
- Result: Block 4 checked; walkthrough demo artifacts committed (1fa3b9d2, local, unpushed); Block 5 (server slice) presented.
- Open: Blocks 5-7. Push pending at wrap-up.

## 11 — Block 5 — Second opinion executed

Session: 15a0e350-a486-4fd8-a658-9d119d41672f · Timestamp: 2026-12-06T17:06:00-05:00

- Action: Fresh-context subagent audited the server slice against the six stated guarantees (single-use/bound challenges, concurrency-safe replay, platform verification, secret hygiene, additivity, fail-open client).
- Result: No high/medium findings. Core guarantees verified sound, including DB-level UNIQUE on (uuid,platform) backing the upsert, node-app-attest chain/nonce/keyId checks, Google verdict+echo+freshness enforcement, and additive-only surface. 7 low/informational findings: keyId stored unvalidated/unbounded (actionable), nonce burn parity with rest of API (known), prune-on-issuance only (documented trade-off), APP_ATTEST_ALLOW_DEVELOPMENT prod foot-gun (documented), non-constant-time base64Equals (operands not attacker-steerable), skew>TTL (known, non-exploitable), nonce-field echo alt spelling (intentional). Block 5 unaccepted yet.
- Open: Blocks 5-7; keyId-cap hardening offered to user.

## 12 — Block 5 — keyId hardening applied (user: "apply")

Session: 15a0e350-a486-4fd8-a658-9d119d41672f · Timestamp: 2026-12-06T17:17:00-05:00

- Action: Applied second-opinion finding 1: ATTESTATION_KEY_ID_RE (base64url, ≤128) enforced at the mutation entry BEFORE consumeChallenge, so a malformed keyId can't burn the nonce; new test pins reject-before-consume. Suite 452/6-pre-existing, tsc clean, lint clean.
- Result: Committed 476b588 and pushed (fast-forward). Plan Implementation Notes + cdk record updated. Finding 2 (ALLOW_DEVELOPMENT guard) left as-is per user's single "apply" covering the offered patch.
- Open: Blocks 5-7; block 5 unaccepted.

## 13 — Block 5 — accepted

Session: 15a0e350-a486-4fd8-a658-9d119d41672f · Timestamp: 2026-12-06T17:18:30-05:00

- Action: User accepted Block 5 after the second opinion and keyId hardening (476b588).
- Result: Block 5 checked; Block 6 (review patch pass) presented. WiSaw docs commit 2528cad4 local, unpushed.
- Open: Blocks 6-7.

## 14 — Block 6 — presented

Session: 15a0e350-a486-4fd8-a658-9d119d41672f · Timestamp: 2026-12-06T17:19:00-05:00

- Action: Presented the review patch pass as a historical slice: would-have-broken (Android JWT encoding, lockfile, nonce burn, test-gap + LIFO harness fix), would-have-hurt-later (publicKey persistence, uuid-bound record, pre-flight ordering), deferred items.
- Result: Awaiting user verdict on block 6.
- Open: Blocks 6-7.

## 15 — Block 6 — both deferred items resolved (user: "can we fix it now?")

Session: 15a0e350-a486-4fd8-a658-9d119d41672f · Timestamp: 2026-12-06T17:23:00-05:00

- Action: (1) Ran the attestation suite under Node 22.23.5 (npx node@22): require('node-app-attest') resolves; 23/23 pass incl. the real-require env-guard smoke test. (2) Fetched Apple's entitlement reference: distributed builds ignore the appattest-environment value and use production — the plugin's unconditional 'development' is safe; no TestFlight canary needed.
- Result: deferred-work.md entries marked RESOLVED; plugin comment and both records updated; committed WiSaw 0e813bfd + cdk docs commit, both pushed. Block 6 still unaccepted.
- Open: Blocks 6-7.

## 16 — Block 6 — accepted; Block 7 presented

Session: 15a0e350-a486-4fd8-a658-9d119d41672f · Timestamp: 2026-12-06T17:24:30-05:00

- Action: User accepted Block 6. Verified periphery: env samples both repos, Lambda env spread (...config in lambdas.ts:53), console-setup doc, app.config.js extra+plugin registration, dependency pins.
- Result: Block 7 (periphery) presented. Awaiting verdict; wrap-up next if accepted.
- Open: Block 7.

## 17 — Block 7 — accepted; all blocks complete

Session: 15a0e350-a486-4fd8-a658-9d119d41672f · Timestamp: 2026-12-06T17:26:30-05:00

- Action: User accepted Block 7 (periphery). All 7 blocks accepted. Checked PR state: WiSaw #65 and WiSaw.cdk #19 are open on this branch with the stale "Feat/device bound capture" title and (per research) empty bodies — they now carry the rollback+attestation state after the force-push.
- Result: Narrative marked blocks-complete; Wrap-up move offered: update both PR titles/bodies to describe the actual change. Awaiting user's go.
- Open: wrap-up (PR updates) pending user decision.

## 18 — Wrap-up — PRs updated; review complete

Session: 15a0e350-a486-4fd8-a658-9d119d41672f · Timestamp: 2026-12-06T17:32:00-05:00

- Action: Retitled and re-bodied both open PRs per user's go: WiSaw #65 and WiSaw.cdk #19 → "Device attestation at launch (replaces the device-bound capture gate)", bodies written from the plan's frozen intent, Code Review ledger, and both records. No merges (manual per policy).
- Result: Review complete — all 7 blocks accepted, narrative status complete. Branch state: WiSaw ad2bf096..0e813bfd pushed (plus walkthrough doc commits), WiSaw.cdk 476b588..78da1b6 pushed; both PRs carry current state.
- Open: none from this review. Follow-up epic (binding mutations to attestation) is the user's next planning step.
