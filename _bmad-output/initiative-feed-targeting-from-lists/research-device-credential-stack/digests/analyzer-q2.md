# Digest Q2 — what touches the device uuid / capture record @ 7266cfbf

## Load-bearing senders

1. **(load-bearing) Signed capture record — sole sender:** `src/screens/PhotosList/upload/photoUploadService.js:772-827 (generatePhoto)` sends the `createPhoto` mutation carrying `uuid` plus `captureNonce`, `captureCapturedAt`, `capturePhotoHash`, `captureHmac` taken from the queue item's `captureRecord` (`:812-822`). No other file sends these fields at 7266cfbf.
2. **(load-bearing) Device secret — sole sender:** `src/utils/deviceCredential.js:284-293 (ensureDeviceSecretRegistered)` sends `registerDeviceSecret(uuid, secret)`. Invoked lazily from exactly one production call site, `photoUploadService.js:960 (processCompleteUpload)`, before each `generatePhoto`.
3. **(load-bearing) Record minting at queue time:** `(queueFileForUpload) src/screens/PhotosList/upload/photoUploadService.js:504-595` reads the secret read-only (`:515`), hashes the durable copy (`:543`), signs (`:554`), and persists `captureRecord` in the queue entry (`:555,571`) — never signed inside the upload step.

## Bare-uuid senders (no secret, no signature — uuid is an identity variable only)

Every site passes the device uuid (`SecureStore` `UUID_KEY`, via app state or route params) as a plain GraphQL variable:

- `src/screens/Waves/reducer.js` — 20 operations at 7266cfbf, not 17: listWaves `:12`, createWave `:61`, getWave `:94`, updateWave `:139`, deleteWave `:172`, addPhotoToWave `:192`, removePhotoFromWave `:213`, autoGroupPhotosIntoWaves `:240`, mergeWaves `:280`, getUngroupedPhotosCount `:305`, getWavesCount `:323`, getWatchedCount `:341`, feedForUngrouped `:358`, joinOpenWave `:418`, joinWaveByInvite `:437`, createWaveInvite `:460`, revokeWaveInvite `:486`, listWaveInvites `:503`, listWaveMembers `:533`, assignFacilitator `:555`.
- `src/components/Photo/reducer.js` — watchPhoto `:45`, unwatchPhoto `:73`, createAbuseReport `:101`, deletePhoto `:128`, createComment `:172`, getPhotoDetails `:217`, deleteComment `:287` (7 sites, digest said 6).
- `src/screens/FriendsList/friends_helper.js` — acceptFriendshipRequest `:132`, getFriendshipsList `:220`.
- `src/screens/FriendsList/reducer.js` — createFriendship `:48`.
- `src/screens/Secret/reducer.js:41 (registerSecret, :48)` and `:79 (updateSecret, :90)` — send uuid plus the user-supplied *nick-name secret* (a different credential from the device secret) `:56-58,96-101`.
- `src/screens/PhotosList/upload/photoUploadService.js` — getPhotoById `:41-59` (ownership check, called from the three-state detection `:889-895`), createPhoto `:776` (uuid alongside the record), addPhotoToWave `:1055-1063`.
- `src/screens/Feedback/index.js:99` — createContactForm.
- `src/screens/ModalInputText/index.js:144-149` — passes `uuid` from route params into `Photo/reducer.js` submitComment (indirect sender, not a gql call).
- `src/screens/PhotosList/index.js:256,496` — passes uuid to a helper/prop; not a network sender.
- **Digest claim refuted:** `src/utils/photoListHelpers.js` contains zero occurrences of "uuid" (case-insensitive) at 7266cfbf; the cited 2 bare-uuid sites do not exist there.

## Failure modes

- **Missing secret at queue:** `queueFileForUpload @ photoUploadService.js:515-517` throws before any copy/persist; enqueue aborts, capture retryable. The secret is only ever minted at app start (`app/_layout.tsx:217`, `src/screens/Secret/index.js:172` → `Secret/reducer.js:180-192 (ensureDeviceCredential)` → `deviceCredential.js:207-220 (ensureDeviceSecret)`); a mint failure toasts "Photos will not upload until it is restored" (`Secret/reducer.js:185-189`).
- **Sign failure cleanup:** `photoUploadService.js:577-586` — best-effort delete of the durable `.src` copy, then rethrow; no unverifiable queue entry is persisted.
- **Missing record at upload:** refused twice — pre-check `photoUploadService.js:929-953` marks the item `unrecoverable: 'missing-capture-record'` with a toast and skips it; `generatePhoto :729-738` also throws for any incomplete record.
- **Missing secret at upload:** `:750-752` throws an untagged "Device credential unavailable"; item stays queued (deliberately not classified stale).
- **Stale record (signed with superseded secret):** verify fails against current secret `:764-767`, throws `STALE_CAPTURE_RECORD`; the caller `:1005-1011` marks the item `unrecoverable: 'stale-capture-record'` and skips rather than looping.
- **Unregistered device:** server refusal is matched by message `:1026-1029`, which calls `clearDeviceSecretRegistration @ deviceCredential.js:229-237` (deletes the flag); the item is kept and the next pass re-registers (upsert). Deliberately not marked unrecoverable.
- **Registration guard:** the flag holds `uuid:fingerprint` (`deviceCredential.js:260 (registrationMarker)`, compared `:280`), so both a re-minted secret and a new uuid force exactly one re-registration; ensureDeviceSecretRegistered throws before any network call on missing uuid `:263-265` or missing secret `:267-269`; a rejected `registerDeviceSecret` mutation propagates to the processCompleteUpload catch (`:999-1031`): toast shown, item stays queued.
- **Identity reset:** `Secret/reducer.js:117-136 (resetSecret)` deletes `UUID_KEY`, `NICK_NAME_KEY`, and the registration flag but **keeps the device secret**, then mints a fresh uuid (`getUUID :149-174`); `Secret/index.js:218-231 (handleReset)` then emits identity change (`src/events/identityChangeBus.js:15-23`), which screens (PhotosList, WavesHub, FriendsList, UngroupedPhotosCard) subscribe to (`identityChangeBus.js:3`). Because the registration marker binds uuid, the new uuid re-registers the kept secret at the next upload — the `deviceCredential.js:254-259` comment states this state is kept unreachable.
- **Queue gating during identity churn:** `usePhotoUploader.js:63-73 (resolveUuid)` + `:113-121 (processQueue)` — with no uuid hydrated, a queue pass returns silently without processing; the queue is left intact and no error toast is shown.

## Searched, not found (at 7266cfbf)

- No capture-record fields (`captureNonce`/`captureHmac`/etc.) and no device secret outside `photoUploadService.js` and `deviceCredential.js` (verified by `git grep` over `src` and `app`); no signing anywhere in `Waves`, `Photo`, `FriendsList`, `Feedback`, `Secret` reducers.
- No production caller of `ensureDeviceSecretRegistered` besides `photoUploadService.js:960` (others are `__tests__`).
- No uuid occurrences at all in `src/utils/photoListHelpers.js`, contradicting the locator digest (2 sites).
- No retry/backoff specific to `registerDeviceSecret` failures beyond the general queue-loop re-pass; no path deletes a queue item on an untagged credential error (`photoUploadService.js:1080-1083` forbids it).