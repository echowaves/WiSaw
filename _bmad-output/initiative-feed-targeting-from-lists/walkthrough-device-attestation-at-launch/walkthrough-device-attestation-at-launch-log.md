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
