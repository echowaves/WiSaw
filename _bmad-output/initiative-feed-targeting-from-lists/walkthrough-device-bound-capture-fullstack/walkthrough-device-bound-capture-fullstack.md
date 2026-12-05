# Review: device-bound photo capture — both repos

Target, one feature across two checkouts, each on its own `feat/device-bound-capture` branch:

- **App** — [`WiSaw`](../../../) vs `main` (`ef0a1b74`): 10 source files, +1175/−29. Core: [deviceCredential.js](../../../src/utils/deviceCredential.js), [photoUploadService.js](../../../src/screens/PhotosList/upload/photoUploadService.js), [Secret/reducer.js](../../../src/screens/Secret/reducer.js).
- **Backend** — [`WiSaw.cdk`](../../../../WiSaw.cdk/) vs `main`: 8 source files, +559/−47. Core: [create.ts](../../../../WiSaw.cdk/lambda-fns/controllers/photos/create.ts), [captureRecord.ts](../../../../WiSaw.cdk/lambda-fns/utilities/captureRecord.ts), [registerDeviceSecret.ts](../../../../WiSaw.cdk/lambda-fns/controllers/devices/registerDeviceSecret.ts).

Ticket: [story-device-bound-photo-capture.md](../../../../WiSaw.cdk/_bmad-output/backlog/story-device-bound-photo-capture.md) · App plan: [plan-device-bound-photo-capture.md](../plan-device-bound-photo-capture.md)

Why a second pass: each half was walked through and closed on its own — [app walkthrough](../walkthrough-device-bound-capture/walkthrough-device-bound-capture.md) (8 blocks) and [backend walkthrough](../../../../WiSaw.cdk/_bmad-output/seo-indexing/walkthrough-device-bound-capture/walkthrough-device-bound-capture.md) (9 blocks). Neither branch's capture code has changed since. What neither pass could see was the seam: the two halves were reviewed against each other's *documentation*, not always against each other's *current source*. This pass walks the feature once, with the contract in the middle. Backend is read-only here by policy — a backend finding gets reported, not patched.

Walk it block by block. Say "done" when a block is accepted — nothing is accepted because I finished explaining it. Stop any time to inspect, edit, or run something.

## Blocks

- [x] **1 · Intent** — accepted
- [x] **2 · Broad strokes** — accepted (Draw move: the whole-feature sequence diagram lives in [device-bound-capture-flow.mmd](./device-bound-capture-flow.mmd))
- [x] **3 · The byte contract** — accepted (changed during review — F8 fix: sign the normalized `type`, uncommitted)
- [x] **4 · Signing at enqueue** *(app)* — accepted (changed during review — F9 orphan sweep, F2 documented; uncommitted)
- [x] **5 · Presenting and classifying the record** *(app)* — accepted (no changes)
- [x] **6 · The server gate** *(backend)* — accepted (no changes)
- [x] **7 · One statement, and replays** *(backend)* — accepted (changed during review — F10 anchor-loss self-heal; uncommitted)
- [x] **8 · Lifecycle across the two repos** — mint → register → anchor → reset / re-mint — accepted (changed during review — F12 flag binds the uuid; uncommitted)
- [x] **9 · What the gate does not reach, and the order it has to ship in** — accepted (backend follow-ups written to [backend-capture-followups-prompt.md](./backend-capture-followups-prompt.md))
- [x] **10 · Periphery** — schema, dispatcher, migrations, tests, records — accepted

---

## 1 · Intent — accepted

From the ticket's Description, which covers both halves and states this feature's intent. Verbatim:

> Every createPhoto now carries the capture record the app minted at capture time — nonce, capture timestamp, file hash, and the signature over all four — and the backend accepts the upload only when that signature comes from the secret that device registered. A caller that does not hold a registered secret cannot create photo rows, whatever device id it claims.
>
> This closes the hole where any client could post photos with no consequence attached to the device id it claims: before this change that id was a bare idempotency key, so a spoofer could fabricate photos and fake authorship. Registration happens lazily — a device registers its secret at its first upload, and re-registering replaces the anchor after a re-mint — so no enrollment step stands between a fresh install and its first photo.

And the ceiling on what it buys, also from the ticket, verbatim:

> What this does **not** buy is device authenticity. Registration asks for no proof of possession, and the API's only authorization is the key that ships inside the app bundle, so anyone holding that key can install or overwrite the anchor for any device id and then sign records that verify cleanly. Option A raises the cost of forging uploads from "trivial" to "deliberate"; it does not prove a real device with a real camera made the capture.

Where this came from: the ticket in `WiSaw.cdk`'s backlog is the only document that states the whole feature — the app plan covers only the app leg, and was written after its own code. The requirement underneath is the user's Option A brief: a device-held secret and signature, no hardware attestation, capture arguments required rather than optional. Nothing here was invented for this review.

One consequence worth holding for every block after this: **the two halves ship independently and the schema is the coupling point.** The app has been sending `captureNonce` / `captureCapturedAt` / `capturePhotoHash` / `captureHmac` since `445ea055`, and the backend now declares them `String!` / `Float!` required ([schema.graphql:405](../../../../WiSaw.cdk/graphql/schema.graphql#L405)). Neither side works against the other's *old* head. Block 9 is where that ordering bites.

## 2 · Broad strokes — accepted

Six places, in the order a reader should open them. The first three are the app's leg, the next three the backend's; blocks 3–8 then take the seams apart.

1. [src/utils/deviceCredential.js](../../../src/utils/deviceCredential.js) *(app)* — the whole client credential in one module: base64 and UTF-8 helpers, a hand-rolled HMAC-SHA256, the canonical record, sign/verify, secret minting, lazy registration.
2. [`queueFileForUpload`](../../../src/screens/PhotosList/upload/photoUploadService.js#L504) *(app)* — where the record is minted: hash the durable copy, nonce, `capturedAt`, sign, and ride it into the offline queue.
3. [`processCompleteUpload`](../../../src/screens/PhotosList/upload/photoUploadService.js#L912) *(app)* — what the upload pipeline demands before it will spend a network call, and how a dead item gets classified instead of looping.
4. [lambda-fns/controllers/photos/create.ts](../../../../WiSaw.cdk/lambda-fns/controllers/photos/create.ts) *(backend)* — the photo create path every upload runs through; verification sits ahead of every write.
5. [lambda-fns/utilities/captureRecord.ts](../../../../WiSaw.cdk/lambda-fns/utilities/captureRecord.ts) *(backend)* — the server's copy of the byte contract: canonical bytes, strict base64, wire validation, `timingSafeEqual`.
6. [lambda-fns/controllers/devices/registerDeviceSecret.ts](../../../../WiSaw.cdk/lambda-fns/controllers/devices/registerDeviceSecret.ts) *(backend)* — where a device's secret becomes the trust anchor, and the only way an anchor gets written.

Open them in that order and the mechanism is legible without reading anything else: the app mints a secret and a signed record at capture time, carries the record through the offline queue untouched, presents it at upload; the server looks up the anchor by claimed device id, rebuilds the same bytes, compares, and only then writes — photo row and nonce in one statement.

## 3 · The byte contract — accepted

The feature is only as strong as this agreement, and it is maintained by hand in two languages. Five things have to match; a mismatch is not a soft failure, it makes a capture *permanently* unverifiable.

| Contract point | App | Server |
|---|---|---|
| Canonical bytes | [`canonicalRecordBytes`](../../../src/utils/deviceCredential.js#L142) — `JSON.stringify` over a fixed key-order literal | [`canonicalCaptureBytes`](../../../../WiSaw.cdk/lambda-fns/utilities/captureRecord.ts#L44) — `JSON.stringify` over a destructured literal |
| Signed field set | `{ photoId, nonce, capturedAt, photoHash, type }` | same five, same order |
| `type` derivation | `video ? 'video' : 'image'` at [sign time](../../../src/screens/PhotosList/upload/photoUploadService.js#L539) and again at [present time](../../../src/screens/PhotosList/upload/photoUploadService.js#L747) | [`captureMediaType`](../../../../WiSaw.cdk/lambda-fns/utilities/captureRecord.ts#L50) — `video === true ? 'video' : 'image'` |
| HMAC | hand-rolled [RFC 2104](../../../src/utils/deviceCredential.js#L114) over `expo-crypto` SHA-256 | Node [`createHmac`](../../../../WiSaw.cdk/lambda-fns/utilities/captureRecord.ts#L94) |
| Wire encoding | `bytesToBase64` (padded), `base64ToBytes` [strips trailing `=`](../../../src/utils/deviceCredential.js#L49) | [`decodeBase64OrNull`](../../../../WiSaw.cdk/lambda-fns/utilities/captureRecord.ts#L58) — strict padded round-trip |

`capturedAt` is the digit that worries me most: it is a JS `Date.now()` integer sent as GraphQL `Float!` ([schema.graphql:406](../../../../WiSaw.cdk/graphql/schema.graphql#L406)) and re-emitted through `JSON.stringify` on both sides. A float that does not round-trip to the same integer digits produces different bytes and a silent mismatch. The ticket records this as *not proven by the suite, only by the live leg*, and the live leg is still owed.

The base64 asymmetry is the other: the app accepts unpadded input, the server refuses it. Both sides emit padded today, so it is latent — but it is a one-way trapdoor, and it is recorded deliberately in the ticket so nobody relaxes one side blind.

## 4 · Signing at enqueue — accepted

*(app — [`queueFileForUpload`](../../../src/screens/PhotosList/upload/photoUploadService.js#L504))*

The record is minted where the file exists and nowhere else. Order matters: read the secret read-only and abort if absent ([#L515](../../../src/screens/PhotosList/upload/photoUploadService.js#L515)), copy the camera temp file to a durable `<photoId>.src` *before* anything is persisted ([#L529](../../../src/screens/PhotosList/upload/photoUploadService.js#L529)), then hash those durable bytes, mint a `uuidv4` nonce, stamp `Date.now()`, sign, and attach the record to the queue entry ([#L536](../../../src/screens/PhotosList/upload/photoUploadService.js#L536)). A failure inside that block deletes the durable copy and rethrows ([#L562](../../../src/screens/PhotosList/upload/photoUploadService.js#L562)), so no unverifiable photo is left at a durable path.

Two properties worth naming out loud: the secret is **read, never minted**, here — minting belongs to the Secret-init path; and the record is **immutable once written**, which is what lets it survive an arbitrarily long offline period.

## 5 · Presenting and classifying the record — accepted

*(app — [`generatePhoto`](../../../src/screens/PhotosList/upload/photoUploadService.js#L705) and [`processCompleteUpload`](../../../src/screens/PhotosList/upload/photoUploadService.js#L912))*

Two gates, deliberately duplicated. The pipeline checks the record's presence and `photoId` agreement before any network call and marks the item `unrecoverable / missing-capture-record` ([#L934](../../../src/screens/PhotosList/upload/photoUploadService.js#L934)); `generatePhoto` checks the same shape again, plus that the record verifies against the *current* secret, and throws `STALE_CAPTURE_RECORD` on mismatch ([#L749](../../../src/screens/PhotosList/upload/photoUploadService.js#L749)) so the caller can classify it `stale-capture-record` ([#L990](../../../src/screens/PhotosList/upload/photoUploadService.js#L990)) instead of retrying forever behind an item that can never succeed.

The distinction that matters: a **missing** secret is not staleness — that error stays untagged so the item stays queued. Registration is lazy and happens right before the create ([#L945](../../../src/screens/PhotosList/upload/photoUploadService.js#L945)).

This client-side re-verification is redundant with the server's job — the server would refuse a stale record anyway. It exists to keep the queue moving, not to add trust.

## 6 · The server gate — current

*(backend — [create.ts](../../../../WiSaw.cdk/lambda-fns/controllers/photos/create.ts))*

One line places it: [`_verifyCapture`](../../../../WiSaw.cdk/lambda-fns/controllers/photos/create.ts#L261) runs after `assertValidUuid` and `psql.connect()` and before the nonce pre-check, the abuse count, the geocoder, and every insert — so for a caller whose record never verified, nothing is written and no billed work happens.

The three pieces that produce a verdict:

- [`_lookupDeviceSecret`](../../../../WiSaw.cdk/lambda-fns/controllers/photos/create.ts#L65) — anchor bytes or null; a stored secret that will not decode *throws its own reason* rather than masquerading as "unregistered".
- [`buildCaptureRecord`](../../../../WiSaw.cdk/lambda-fns/utilities/captureRecord.ts#L104) — validates what came off the wire before any comparison: nonce charset and length, integer timestamp in range, hash length bounded so a caller cannot size our logs.
- [`verifyCaptureHmac`](../../../../WiSaw.cdk/lambda-fns/utilities/captureRecord.ts#L87) — Node's HMAC compared with `timingSafeEqual`; a non-base64 or wrong-length hmac is refused before comparison.

Nothing about a claimed uuid is trusted: it only selects a row, and a missing row is a rejection rather than a skip. Refusals log a reason and never the secret or the signature ([`_logOutcome`](../../../../WiSaw.cdk/lambda-fns/controllers/photos/create.ts#L216)).

## 7 · One statement, and replays — accepted

*(backend — [`_insertPhotoWithNonce`](../../../../WiSaw.cdk/lambda-fns/controllers/photos/create.ts#L155), [`_replayedPhoto`](../../../../WiSaw.cdk/lambda-fns/controllers/photos/create.ts#L116))*

The photo row and its nonce go out as two data-modifying CTEs of **one** statement, so neither can commit without the other. `BEGIN`/`COMMIT` is deliberately avoided: an early return would leave this warm container idle-in-transaction for the next invocation to inherit, which `psql.clean()` cannot reclaim. The comment at [#L144](../../../../WiSaw.cdk/lambda-fns/controllers/photos/create.ts#L144) is the long form; it is worth reading in place.

The honest-retry path is the part that keeps the offline queue draining. A nonce that was already recorded is not automatically a replay: if the row it bought exists, belongs to *this* uuid, and is still `active`, the existing photo is handed back unchanged. Otherwise it is refused. Both 23505 shapes — nonce and photo id — are classified by [`_uniqueViolationOn`](../../../../WiSaw.cdk/lambda-fns/controllers/photos/create.ts#L138) and routed to the same verdict.

The `"active" = true` filter is a decision, not a detail: a retry that races a soft delete now fails as an already-used capture rather than reporting success for a photo no feed will show.

## 8 · Lifecycle across the two repos — accepted

This is the seam neither single-repo pass could fully see. Walking one secret's whole life:

1. **Mint** — [`ensureDeviceSecret`](../../../src/utils/deviceCredential.js#L207) mints 32 random bytes into SecureStore beside the device uuid, called from the Secret screen's init ([`Secret/index.js:172`](../../../src/screens/Secret/index.js#L172), [`ensureDeviceCredential`](../../../src/screens/Secret/reducer.js#L180)). Never inside an upload.
2. **Register** — lazily at the first upload ([`ensureDeviceSecretRegistered`](../../../src/utils/deviceCredential.js#L236)), gated by a SecureStore flag holding the *fingerprint* (SHA-256) of the registered secret, not a bare `true` — so a re-mint provably mismatches and re-registers. Server side is an upsert on the device id ([`registerDeviceSecret.ts:36`](../../../../WiSaw.cdk/lambda-fns/controllers/devices/registerDeviceSecret.ts#L36)), returning only the uuid.
3. **Anchor** — `DeviceSecrets.uuid` is TEXT PK; lookups are case-folded on both the write and the read path so casing drift cannot strand a device, while `Photos.uuid` keeps whatever the client sent.
4. **Reset** — identity reset deletes the *registration flag* but keeps the *secret* ([`Secret/reducer.js:125`](../../../src/screens/Secret/reducer.js#L125)). So a reset re-registers the same secret under a fresh uuid; it does **not** stale queued records. (An earlier commit message claimed otherwise; the correction is [2b63ea6d](../../../).)
5. **Re-mint** — the real source of stale records: a corrupt or unreadable SecureStore entry makes `getStoredDeviceSecret` return null and a fresh secret get minted, orphaning anything already queued. Block 5's stale gate is what absorbs that.

The gap that survives all of this: iOS Keychain survives uninstall, so a sold-and-un-erased device inherits both uuid and anchor; and nothing anywhere revokes an anchor.

## 9 · What the gate does not reach, and the order it has to ship in — accepted

Not findings against this change — boundaries the ticket already records, listed here so the reviewer can re-decide any of them with the whole feature in view.

- **It gates the row, not the bytes.** `generateUploadUrl` presigns a PUT for any client-chosen key with no capture argument, and the `.upload` suffix trigger runs thumbnails, webp, `Recognitions` rows and SEO sidecars with no record in existence yet.
- **It does not bind place or content.** `lat`/`lon` are outside the signed set, and `photoHash` is never re-checked against the stored object — the server has no bytes. F2 sharpens this: the hash describes the *original capture*, not the uploaded WebP, so the deferred proposal to compare the stored object against `photoHash` cannot work as the pipeline stands.
- **It does not cap volume.** Free-form nonce, no freshness bound on `capturedAt`, no throttle on create or registration.
- **It does not authenticate the caller.** Authorization is the bundle-shipped API key alone, so an anchor can be installed or overwritten by anyone holding it. This is Option A's accepted ceiling, and the reason Block 1's second quote matters.
- **Nothing prunes nonces, and nothing revokes devices.** Both recorded as deferred work.
- **Ship order.** The capture args are required, so the moment the backend deploys, every installed app build older than `445ea055` fails every `createPhoto`. That is Option A's intent, not a regression — but it makes the deploy a user-visible event, and the app release has to be out (or soon out) before or with it. Migrations and deploys are run by a person, never from here. Note also that those old builds fail **AppSync argument validation** and never reach the Lambda, so expected over-rejection produces no server log line at all — see the backend prompt below.
- **The rollback is asymmetric.** Rolling the *backend* back restores a `createPhoto` that ignores the capture args, so new app builds keep working. Rolling the *migration* back is the destructive direction: `DeviceSecrets.down()` is a plain drop that strands every installed device, which its own comment documents.

## 10 · Periphery — accepted

- [graphql/schema.graphql](../../../../WiSaw.cdk/graphql/schema.graphql#L405) *(backend)* — the four required capture args, plus `DeviceRegistration` and `registerDeviceSecret`; the comment block there is the contract's canonical prose.
- [lambda-fns/index.ts:261](../../../../WiSaw.cdk/lambda-fns/index.ts#L261) *(backend)* — the record travels as one object, not four positional args, so a missing field cannot shift what follows.
- [lib/resources/resolvers.ts:44](../../../../WiSaw.cdk/lib/resources/resolvers.ts#L44) *(backend)* — the line without which AppSync returns null silently and the Lambda is never invoked.
- [migrations/20261204120000-create-device-secrets.js](../../../../WiSaw.cdk/migrations/20261204120000-create-device-secrets.js) and [its sibling](../../../../WiSaw.cdk/migrations/20261204120001-create-capture-nonces.js) *(backend)* — TEXT PKs and BIGINT epoch-ms, both documented as deliberate departures; the first migration's `down()` is a plain drop with the stranding hazard stated in place.
- [tests/device-bound-capture.js](../../../../WiSaw.cdk/tests/device-bound-capture.js) *(backend)* — 48 cases, including the app's own construction transcribed to check our half against theirs. Run during this review: 48/48 pass; the repo suite is 477 pass / 6 fail, five of them the known `getSeasonBoundaries` ones and the sixth `edge-detail-truthfulness.js › names production when nothing is configured` — present unchanged on `main`, untouched by this branch, so unrelated to capture. The ticket's AC8 is written against "five known failures", a count that no longer holds (F13).
- App tests: [deviceCredential.test.js](../../../src/utils/__tests__/deviceCredential.test.js), [captureRecord.test.js](../../../src/screens/PhotosList/upload/__tests__/captureRecord.test.js), plus additions to the upload-service tests.
- [src/consts.js:36](../../../src/consts.js#L36) *(app)* — the two SecureStore keys.
- Records: [the ticket](../../../../WiSaw.cdk/_bmad-output/backlog/story-device-bound-photo-capture.md), [backend deferred work](../../../../WiSaw.cdk/_bmad-output/deferred-work.md), [app plan](../plan-device-bound-photo-capture.md) with its Plan Change Log.
- Owed to the backend workspace: [backend-capture-followups-prompt.md](./backend-capture-followups-prompt.md) — the two documentation corrections this review found there (F11's rationale, and the invalid `photoHash` comparison proposal).

---
Block status legend: `- [ ]` unvisited or current (the current one is labelled) · `- [x]` accepted. A block is accepted only when the reviewer says so; work done on a block does not accept it.
