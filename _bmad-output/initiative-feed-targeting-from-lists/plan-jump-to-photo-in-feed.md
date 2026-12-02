---
title: 'Tap a photo in a wave or friend list → open its feed, expand it, scroll to it'
type: 'feature'
ticket: ''
created: '2026-12-01'
status: 'built'
baseline_revision: 'ad30f5cd42cbf524bc4636d99ae8e59edc551177'
route: 'full'
route_source: 'pinned'
risk: 'medium'
review: 'quick'
review_source: 'pinned'
lenses_ran: ['quick']
review_loop_iteration: 2
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Tapping a photo thumbnail inside a wave card (WavesHub) or a friend card (FriendsList) just opens the feed at the top, exactly like tapping the card body. The user has to hunt for the photo they were looking at. It should land on that photo: open the corresponding feed, expand it inline, scrolled into view.

**Approach:** Carry the tapped photo's id **and its index inside the card strip** as route params (`targetPhotoId`, `targetPhotoIndex`) into WaveDetail / FriendDetail. The strip pages the *same* feed query in the *same* order, so that index is also the photo's feed index: compute the pages needed and fetch them as one concurrent batch appended in page order, then expand — `expo-masonry-layout`'s existing `autoScrollOnExpand` does the scrolling. If ordering drifted and the photo isn't where it should be, fall back to linear paging, bounded.

## Boundaries & Constraints

**Always:**
- Scope is the two card strips: wave cards in WavesHub and friend cards in FriendsList. Both are `WavePhotoStrip`, both page the same query their feed uses (`limit 100`, `ORDER BY "updatedAt" DESC`), so **strip array index == feed index** and `pagesNeeded = floor(index / 100) + 1`.
- Jump-load that many pages concurrently and append them in page order. Paging is silent (existing footer spinner only); if the photo still isn't there — ordering drifts, since a comment bumps `updatedAt` — fall back to linear paging for at most 5 more pages, then give up with an info toast.
- Consume `targetPhotoId` exactly once per navigation, then clear it so refresh/back/re-render cannot re-trigger the jump.
- Reuse existing machinery: `useFeedLoader`'s fetch/batch/abort plumbing and its `handleLoadMore` for the fallback, `usePhotoExpansion`, the masonry's `autoScrollOnExpand`. No new scroll math in app code.
- The jump must abort if the screen unmounts or the target changes mid-paging.

**Never:**
- No backend changes in `../WiSaw.cdk` — `PhotoFeed` carries no total/position field, so an exact server-side index would need one; if that ever looks worth doing, emit a prompt for that workspace instead of editing it.
- Scope excludes `UngroupedPhotosCard`'s thumbs and the main feed's search/selection modes.
- Do not change `expo-masonry-layout`, `WavePhotoStrip`'s paging/rendering, the pinch route, or the `/photos/[photoId]` deep-link flow.
- No new feed state in Jotai; no rewriting `useFeedLoader`'s pagination model.
- Main feed (PhotosList) search/filter behaviour is out of scope.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Happy path | Tap a strip photo in page 0 of the feed | Feed opens, that photo expanded and scrolled into view; no extra pages fetched | No error expected |
| Deep target | Tap a thumb at strip index 240 (page 2) | Pages 0–2 fetched concurrently, appended in order, then expand + scroll once | No error expected |
| Ordering drift | `targetPhotoIndex` lands on the wrong page (a comment bumped `updatedAt`) | Linear paging continues up to 5 further pages until found; then expand + scroll | Give up after the fallback bound |
| Photo deleted / not in this feed | Fallback bound or `stopLoading` reached without finding id | Feed stays browsable at top; info toast that the photo is unavailable; target cleared | Non-blocking toast, no crash |
| Tap fires mid initial load | Page 0 still in flight when param lands | Wait for it, then resolve; expand exactly once | No duplicate expand/collapse |
| Card body tap (not a thumb) | No `targetPhotoId` | Existing behaviour unchanged: feed opens at top | No error expected |
| Selection mode | Wave card in multi-select | Thumb taps keep doing nothing (existing guard) | No error expected |

</frozen-after-approval>

## Code Map

- `src/components/WavePhotoStrip/index.js:14-30,86-105,140-160` — internal `photos` = the 5 seeded thumbs then page 0's remainder then page 1… (dedup on id), and `pageNumber` starts at `-1` so its first fetch is page 0. That is why its array index equals the feed index. Only change: `renderItem` must take `({ item, index })` and call `onPhotoPress(item, index)`. Shared with UngroupedPhotosCard, which passes no `onPhotoPress` — unaffected.
- `src/components/WaveCard/index.js:17-31,44-49` — `fetchFn` = `fetchWavePhotos`; `handlePress()` drops its args and calls `onPress(wave)`. Forward photo + index (`onPress(wave, photo, index)`), keep the `selectMode` guard.
- `src/screens/WavesHub/index.js:526-536` — `handleWavePress(wave)` pushes `/waves/${waveUuid}` with `waveUuid/waveName/myRole/isFrozen`. Add `targetPhotoId`/`targetPhotoIndex` when a photo is supplied.
- `src/components/FriendCard/index.js:19-28` — `fetchFn` = `fetchFriendPhotos`; `onPhotoPress={() => onPhotoPress(friend)}` throws the photo away. Forward both: `(photo, index) => (onPhotoPress ?? onPress)(friend, photo, index)`.
- `src/screens/FriendsList/index.js:366-376,386-393` — `handleFriendPress(friend)` resolves the friend uuid from `uuid1/uuid2` and pushes `/friendships/${uuid}`. Add the two params; `renderFriend` passes through unchanged.
- `src/screens/WaveDetail/index.js:48,75-96,155-193,470-489` — reads params via `useLocalSearchParams()`; `useFeedLoader(fetchFn)` returns `photosList/loading/stopLoading/reload/handleLoadMore`; `usePhotoExpansion()` gives `masonryRef/expandedItemIds/toggleExpand`; `handlePreviewSelect` (≈L170) is the existing "expand a photo that's already loaded" precedent.
- `src/screens/FriendDetail/index.js:36-95,89-94` — same shape as WaveDetail; identical seams.
- `src/hooks/usePhotoExpansion.js` — 41 lines, local state only, exposes `toggleExpand` (toggles off if already expanded). Add an idempotent `expandPhoto(id)`; keep the frozen `NO_EXPANDED_IDS` memo invariant (`__tests__/usePhotoExpansion.test.js` pins it).
- `src/hooks/useFeedLoader.js:106-176` — `load(fetchParams, searchTerm, signal, pageOverride)` already takes an explicit page number and guards on `batchRef` + abort; `handleLoadMore` is the linear fallback. Add **one** method here: `loadPagesUpTo(fetchParams, pageIndex)` → `Promise.all` over the not-yet-loaded pages via `fetchFnRef.current`, append the concatenated results in page order through the existing freeze/dedup path, set `stopLoading` if any page came back short (`noMoreData` is just `photos.length < 100`). Reuse its abort controller; don't restructure the rest.
- **Backend (read-only evidence, do not edit):** `../WiSaw.cdk/lambda-fns/controllers/photos/feedForWave.ts:20-35` and `controllers/friendships/feedForFriend.ts:48-61` — both `limit = 100`, `OFFSET pageNumber*100`, `ORDER BY p."updatedAt" DESC`; `utilities/paginatedPhotos.ts:30-40` returns `noMoreData = photos.length < batchSize`. `graphql/schema.graphql:54-59` `type PhotoFeed` has no total/position field.
- **New:** `src/hooks/useJumpToPhoto.js` + `src/hooks/__tests__/useJumpToPhoto.test.js` — shared compute-pages → jump-load → verify → expand logic (with fallback paging and not-found reporting) so both feeds stay under the complexity-8 limit.
- `node_modules/expo-masonry-layout/lib/ExpoMasonryLayout.js:95-181` — handle exposes `scrollToItem(id, {viewOffset})` and `scrollToOffset`; expanding an id in `expandedItemIds` fires `autoScrollOnExpand` (already `{animated:true, viewOffset:8}`) using layout offsets computed for *all* data, so it scrolls correctly to virtualised/offscreen items. This is why no manual `scrollToIndex`/`onScrollToIndexFailed` handling is needed.
- Do not touch: `src/components/UngroupedPhotosCard/index.js:198` (no `onPhotoPress`), `app/pinch.tsx`, `app/photos/[photoId].tsx`.

## Tasks & Acceptance

**Execution:**
- [ ] `src/hooks/useFeedLoader.js` — add `loadPagesUpTo(fetchParams, pageIndex)` (concurrent fetch, ordered append, honour batch token + abort + `stopLoading`).
- [ ] `src/hooks/useJumpToPhoto.js` — new hook: given `{ targetPhotoId, targetPhotoIndex, photosList, loading, stopLoading, loadPagesUpTo, loadMore, expandPhoto }`, wait for the initial page if it's still in flight, jump-load `floor(targetPhotoIndex/100)` pages when that page isn't loaded yet, verify membership, then `expandPhoto(id)`; else linear `loadMore()` fallback up to 5 pages; abort on unmount or param change; report not-found.
- [ ] `src/hooks/usePhotoExpansion.js` — add `expandPhoto(id)` (set, never toggle off) alongside `toggleExpand`.
- [ ] `src/screens/WaveDetail/index.js` / `src/screens/FriendDetail/index.js` — read both params, wire `useJumpToPhoto`, clear the params via `router.setParams` once consumed.
- [ ] `src/components/WavePhotoStrip/index.js` — pass the row `index` to `onPhotoPress`.
- [ ] `src/components/WaveCard/index.js` + `src/components/FriendCard/index.js` — forward photo + index to the list's press handler.
- [ ] `src/screens/WavesHub/index.js` + `src/screens/FriendsList/index.js` — add `targetPhotoId`/`targetPhotoIndex` to the pushed route params.
- [ ] `src/hooks/__tests__/useJumpToPhoto.test.js` — cover: target already in page 0 (no extra fetch), index→page computation and one batched jump-load, drift → fallback paging then expand, bound reached → not-found reported once, expand called exactly once.

**Acceptance Criteria:**
- Given a wave with >300 photos, when the user taps a strip thumb the strip had loaded at index ~240, then WaveDetail fetches at most 3 pages (not one-per-page serially) and ends with that photo expanded and any part of it visible.
- Given any tap site, when the jump completes, then `targetPhotoId` is no longer in the route params.
- Given the same feed opened from the card body, then behaviour is byte-identical to today (no paging beyond the first page).

## Implementation Notes

- **Page bookkeeping uses the loader's own counters, not `photosList.length / 100`.** The Design Notes sketch derived "pages in hand" from list length; a short or fully-deduplicated page would desync that arithmetic. `useFeedLoader` now keeps `pagesLoadedRef` (highest page index appended, reset by `reload`) and exposes the existing `pageNumber`, so `loadPagesUpTo` fetches exactly the gap and `useJumpToPhoto` can tell "already have that page" from "must jump".
- **`useJumpToPhoto` reads its callbacks through a ref.** The screens pass inline arrows for `onNotFound`/`onConsumed`; with those in the effect's dependency list, every parent render would re-run the paging decision and fire duplicate requests. Deps are now only the values that actually change the decision (`targetPhotoId/Index`, `photosList`, `loading`, `stopLoading`, `pageNumber`).
- **A failed page fails the whole batch.** `loadPagesUpTo` appends nothing if any concurrent page rejected or belongs to a superseded batch — appending the pages that did succeed would leave a hole in an offset-paginated list. The linear fallback then recovers, bounded by `MAX_FALLBACK_PAGES`.
- **Route params are cleared to `''`, not deleted.** `router.setParams` removal semantics vary across expo-router versions; both screens treat falsy as absent (`rawTargetPhotoId ? Number(...) : null`), so consumption is safe either way (the id stays text — see the id-type note below).
- **The strip change stays additive:** `renderItem` now reads `index` and passes it as a second argument to `onPhotoPress`. Its paging, dedup and rendering are untouched, and `UngroupedPhotosCard` (which passes no `onPhotoPress`) is unaffected — the frozen boundary holds.
- **Verification:** targeted suites (`useJumpToPhoto`, `useFeedLoader`, `WaveCard`) → 12 passed after the id-type fix, including the new regression test. Full suite → 145 passed, 1 failed: `src/screens/PhotosList/upload/__tests__/queueWriteLock.test.js`, which imports only `expo-storage` and `../photoUploadService` — neither in this change set; it is the pre-existing failure already recorded in `_bmad-output/plan-feed-list-perf.md`. `ts-standard` on touched + new files: no new findings; remaining findings (`useSetAtom`, `isUploading`, jsx-indent in WavesHub, …) are baseline in untouched lines.
- **Not verifiable from CLI:** the actual expand-and-scroll landing needs a device/simulator tap-through (manual checks below).

- **Device check caught an id-type defect (fixed).** `type Photo { id: String! }`, but the detail screens parsed the route param with `Number()`, so `"123" === 123` never matched: the jump paged to the end of the feed and reported the photo as missing. The screens now keep the id as text, and `useJumpToPhoto` compares `String(id)` on both sides and hands `expandPhoto` the id exactly as the feed carries it (so expansion matches the list's own item). Fixtures switched to string ids and a regression test added for the divide — the original suite used numeric ids, which is why it passed while the app failed.
- **Pre-existing expo-router warnings cleaned up on request** (out of the original plan's file list): dropped the stale `<Stack.Screen name='name'>` from `app/friendships/_layout.tsx` (no such route), and stopped repeating the dynamic segment in params at the two push sites (`pathname: '/waves/<uuid>'` already carries it; repeating it made expo-router warn and strip the segment).
- **Review state:** complete. The Quick lens ran twice as a context-free subagent (the earlier `400 The requested model is not supported` blocker had cleared, so the standalone reviewer prompt that was staged for a manual run was deleted unused). Findings and verdicts are in the Review Triage Log below; device check by the human confirmed the jump lands correctly on both feeds.

## Plan Change Log

## Review Triage Log

Quick lens run twice against the pinned baseline `ad30f5cd` (subagent reviewer, context-free). Verdicts with evidence; route = what happened to it.

| # | Finding | Verdict | Evidence / action | Route |
|---|---|---|---|---|
| 1 | A reload (pull-to-refresh, `netAvailable` flip) aborts an in-flight jump batch and rewinds the feed while the hook's latched progress stays spent → deep targets get a false "no longer available" toast (`useJumpToPhoto.js`, `useFeedLoader.reload`) | real (medium) | Confirmed: `reload` aborts the controller `loadPagesUpTo` claimed, and nothing observed the rewind. Hook now watches for `pageNumber` regression and re-arms both counters. Test: "re-plans instead of reporting not-found when a reload rewinds the feed mid-jump". | patch |
| 2 | `loadPagesUpTo` fans out an unbounded number of concurrent queries (deep strip index → dozens of Lambda queries at once) | real (medium) | Confirmed: no cap on either side. Loader caps a call at `MAX_PAGES_PER_JUMP_CALL = 5`; hook caps the sequence at `MAX_JUMP_BATCHES = 6`. Tests in both suites. | patch |
| 3 | Decision effect exceeded AGENTS.md's cyclomatic-complexity limit of 8 | real (policy) | Confirmed (~12 points). Extracted `findTarget` / `pageForIndex` / `isSettledForJump` / `planJump`; the effect only dispatches on the returned step. `eslint --rule '{"complexity":["error",8]}'` is clean on the file, and the extracted `planJump` is now directly unit-tested (6 matrix cases). | patch |
| 4 | Second pass: batching continued past end-of-data — `stopLoading` was checked after the batch branch, so an over-deep hint burned ~25 empty page queries before giving up. **Regression introduced by fix #2.** | real (medium) | Confirmed by reading `planJump` with `{neededPage: 20, pageNumber: 5, stopLoading: true}` → `batch`. `stopLoading` now outranks batching, an all-empty batch no longer advances `pagesLoadedRef`/`pageNumber`, and a batch that made no progress is not repeated (`stalled`). Tests: "never batches past exhausted data…", "does not re-batch a range that made no progress", "does not record an empty batch as progress". | patch |
| 5 | Second pass: `loadPagesUpTo` had no re-entrancy guard — the shared `loading` flag can be cleared by an unrelated page fetch, letting a scroll-driven load overlap a jump batch (redundant queries only; dedup prevents list corruption) | real (low) | Confirmed. Added `jumpBatchActiveRef`; a second call is dropped while one is in flight. Test: "ignores a second batch while one is already in flight". | patch |
| 6 | Six consecutive failing batches at page 0 leave the batch budget spent with no rewind to reset it | maybe-false (deferred) | Only reachable through six transport failures on the same range, i.e. the network is down; linear paging still works and a real reload re-arms the budget. Left as-is rather than adding another counter. | defer |
| 7 | Reviewer confirmations that pass-1 fixes #1 and #3 were sound, and that the `String!` id invariant holds end-to-end (no `Number()` on photo ids anywhere in the change set) | false (not findings) | Recorded as verification, no action. | — |

No intent gaps and no plan defects: every finding was a code-level defect inside the planned design, so nothing looped back to planning. After the pass-2 patches, `npx jest --watchman=false` → 158 passed, 1 pre-existing failure (`queueWriteLock.test.js`); `ts-standard` clean on all touched hook/test files.

## Design Notes

`useJumpToPhoto` shape (effect-driven; one ref counts fallback pages, no state machine). Only act once the initial page has settled, so page 0 is never fetched twice:

```js
if (!targetPhotoId || loading) return
if (photosList.length === 0 && !stopLoading) return                       // first page still in flight
const match = photosList.find(p => String(p.id) === String(targetPhotoId)) // ids are GraphQL String!
if (match) { expandPhoto(match.id); onConsumed(); return }                 // expand with the feed's own id
const needed = Math.floor(targetPhotoIndex / PAGE_SIZE)          // PAGE_SIZE = 100, server's limit
const have   = Math.floor(photosList.length / PAGE_SIZE)
if (needed > have && !jumpAttempted.current) {
  jumpAttempted.current = true
  loadPagesUpTo(fetchParams, needed)                             // one concurrent batch
} else if (stopLoading || fallbackPages++ > MAX_FALLBACK_PAGES) { onNotFound(); onConsumed() }
else loadMore(fetchParams)                                       // drift safety net
```

Why index-from-the-strip rather than a server-side lookup: `PhotoFeed` has no total/position field, and `getPhotoById`/`getPhotoDetails` prove existence but never position in the `updatedAt DESC` sequence. The strip already fetched the same pages in the same order, so its array index *is* the answer — free, no backend change. Drift is possible (a comment bumps `updatedAt`), which is exactly what the linear fallback covers.

## Verification

**Commands:**
- `npx jest --watchman=false src/hooks/__tests__` -- expected: new `useJumpToPhoto` tests pass, existing `usePhotoExpansion` identity test still passes.
- `HOME="$TMPDIR" npx ts-standard src/hooks/useJumpToPhoto.js src/hooks/useFeedLoader.js src/hooks/usePhotoExpansion.js src/components/WavePhotoStrip/index.js src/components/WaveCard/index.js src/components/FriendCard/index.js src/screens/WaveDetail/index.js src/screens/FriendDetail/index.js src/screens/WavesHub/index.js src/screens/FriendsList/index.js` -- expected: no *new* findings vs. baseline noise.

**Manual checks:**
- Tap a wave-card thumb → wave feed lands with that photo expanded; tap a friend-card thumb → same on the friend feed.
- Pull-to-refresh after landing does not re-jump. No theme tokens touched, so `npm run audit:theme` is not required.
