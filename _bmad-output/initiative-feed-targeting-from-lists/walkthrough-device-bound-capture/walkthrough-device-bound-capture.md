# Review: Device-bound photo capture (Option A)

Target: commit `445ea055` "feat: device-bound photo capture (Option A)" on `main` (13 files, +1294/−29), parent `ef0a1b74`.
Plan: [plan-device-bound-photo-capture.md](./plan-device-bound-photo-capture.md)

## Block 1 — Intent ✅

Photos could be posted by anyone who could evoke the `createPhoto` mutation — the only "identity" was a client-claimed `uuid` plus a shared API key, so a spoofer could fabricate photos and fake authorship. This change makes unauthenticated posting provably device-bound: the app mints a per-device secret in SecureStore and signs a canonical capture record (nonce, capturedAt, content hash, photoId) at take-photo time; the offline queue carries the signed record; the upload presents it; the backend verifies before creating the photo. No login introduced — the device credential *is* the identity.

Source: condensed from the plan's frozen Intent section.

## Block 2 — Broad strokes 🔄 in progress

Five entry points, in reading order:

- [deviceCredential.js](../../../src/utils/deviceCredential.js) — the new core module: device secret, HMAC-SHA256 primitive, canonical record, sign/verify, registration.
- [`queueFileForUpload`](../../../src/screens/PhotosList/upload/photoUploadService.js#L504) — capture-time signing: where the signed record is minted and put into the offline queue.
- [`generatePhoto`](../../../src/screens/PhotosList/upload/photoUploadService.js#L705) — upload presentation: validates the record locally and sends the four `capture*` mutation args.
- [`processCompleteUpload`](../../../src/screens/PhotosList/upload/photoUploadService.js#L800) — pipeline gate: rejects record-less items, lazily registers the secret.
- [backend prompt](./plan-device-bound-photo-capture-backend-prompt.md) — the copy-paste-ready change set for `../WiSaw.cdk` (never edited from this repo).

## Block 3 — Slice: the device credential module ✅

TBD in session.

## Block 4 — Slice: capture-time signing at enqueue ✅

TBD in session.

## Block 5 — Slice: upload presentation ✅ (changed during review — F7 fix, commit 641ae1df)

TBD in session.

## Block 6 — Slice: queue validation & legacy items ✅

TBD in session.

## Block 7 — Slice: credential lifecycle (startup, reset) ✅

TBD in session.

## Block 8 — Periphery ✅ (changed during review — N1/N2, commit eedb9a79)

TBD in session.

---
Block status legend: ✅ accepted · 🔄 in progress · ☐ unvisited/reopened. A block is accepted only when the reviewer says so.
