# WiSaw.cdk follow-ups from the fullstack device-bound-capture walkthrough

Two documentation-only corrections in `../WiSaw.cdk`. No behaviour change, no schema change, no migration. Both were found by a cross-repo review of the app half (`../WiSaw`, branch `feat/device-bound-capture`) against this repo's `feat/device-bound-capture`.

Neither can be landed from the app workspace — `AGENTS.md` there forbids editing this repo.

---

## 1. The refusal-logging rationale is wrong (F11)

`lambda-fns/controllers/photos/create.ts`, the comment above `_logOutcome` (~line 210):

> Post-deploy, a refusal is the most common thing this controller does — every app build older than the capture change rejects on every upload. Without a reason in the logs there is no way to tell that expected over-rejection from forged records or a wiring bug, and the recorded Option B trigger depends on being able to see it.

The premise does not hold. An app build older than the capture change omits `captureNonce` / `captureCapturedAt` / `capturePhotoHash` / `captureHmac`, and those are non-null in `graphql/schema.graphql` (~line 405), so that build's `createPhoto` fails **AppSync argument validation** and the Lambda is never invoked. Expected over-rejection produces no log line here at all.

The logging is still worth keeping — for a different reason. What *does* reach this controller and get refused is: a registered device presenting a record signed with a superseded secret, a forged or altered record, a replay, and a wiring bug that drops an argument. Those are exactly the cases the Option B trigger and the "is this expected or forged?" question need answered, so keep the code and correct the justification.

Suggested replacement for the first sentence, adjust to taste:

```ts
/**
 * A refusal that reaches this controller is never the expected post-deploy case: app builds older
 * than the capture change fail AppSync argument validation and never get here. What does arrive and
 * get refused is a record signed with a superseded secret, a forged or altered record, a replay, or
 * a wiring bug that dropped an argument — and without a reason in the logs there is no way to tell
 * those apart, which is also what the recorded Option B trigger depends on seeing. Reason text only:
 * never the secret, never the hmac.
 */
```

Also worth checking while you are in there: `tests/device-bound-capture.js` may assert this rationale somewhere. If a test comment repeats "old builds reject on every upload", correct it too — the schema-level required-ness is the real mechanism, and the suite's wiring cases already say so.

## 2. `photoHash` cannot be compared to the stored object (consequence of F2)

`_bmad-output/deferred-work.md` — the entry about gating presigning proposes, among its options:

> …presign after presenting the record (the app already has it at capture time, so it could send nonce + hash to `generateUploadUrl`, and `processUploadedImage` could then compare the stored object against `photoHash`)…

That comparison can never succeed as the pipeline stands. The app hashes the **original capture** — the durable `<photoId>.src` copy taken at enqueue time — but the object that reaches S3 is the 3000px WebP recompression the app's pipeline produces afterwards (`../WiSaw/src/screens/PhotosList/upload/photoUploadService.js`: the hash at the `queueFileForUpload` sign site, the recompression in `processQueuedFile`, the PUT of `localImgUrl`). Different bytes by construction. The backend still cannot re-hash, having no bytes, so nothing breaks today — but the proposal is invalid as written and would waste someone's afternoon.

Two honest ways to close it, both app-side contract changes rather than tweaks here:

- add the uploaded object's hash as a **new** signed field beside `photoHash` (the byte contract changes in both repos), or
- record in this entry that comparing against `photoHash` is off the table, and that any future bytes-gating needs its own hash of the actual object.

The app repo has now documented the semantics at its sign site, so this is the only place still carrying the wrong assumption.

---

## Out of scope, deliberately

Not raised here, and not to be folded into these edits — all already recorded in this repo's `_bmad-output/deferred-work.md` or the ticket's Boundaries, each with a reason:

- nonce pruning and retention, no revocation path for a registered secret, Option B attestation parked
- unauthenticated `registerDeviceSecret` (needs an authenticated authorization mode, a platform change)
- ungated presigned PUT and the ungated `.upload` trigger
- no volume cap, no freshness bound on `capturedAt`, no throttle
- cleartext anchors in backups/replicas

## Verification

Both items are comment/doc text. Nothing to run beyond `npm test` staying at its current baseline (the five known `getSeasonBoundaries` failures). No migration, no deploy, no schema change — and per this repo's `AGENTS.md`, migrations and deploys stay with a person.
