import { useEffect, useRef } from 'react'

/** Server-side page size for feedForWave / feedForFriend — both controllers use limit 100. */
export const FEED_PAGE_SIZE = 100

// The feeds are sorted by updatedAt DESC, so activity on an earlier photo can shift the
// target off the page its strip index predicted. Linear paging covers that, but it must end.
const MAX_FALLBACK_PAGES = 5

// A deep tap can need many pages; batching them keeps it quick, but each batch is capped by
// the loader and the number of batches is capped here, so a bad hint cannot hammer the API.
export const MAX_JUMP_BATCHES = 6

/** Ids are GraphQL String! while route params are always strings — compare textually. */
const findTarget = (photosList, targetPhotoId) => {
  const target = String(targetPhotoId)
  return photosList.find((photo) => String(photo.id) === target)
}

/** Which feed page a strip index lands on, or null when there is no usable hint. */
const pageForIndex = (index) =>
  Number.isFinite(index) ? Math.floor(index / FEED_PAGE_SIZE) : null

/** True once the loader has settled enough for the jump to make a safe decision. */
const isSettledForJump = ({ targetPhotoId, loading, photoCount, stopLoading }) => {
  if (targetPhotoId == null || targetPhotoId === '') return false
  if (loading) return false
  // On mount the initial fetch has not set `loading` yet; paging from here races it for page 0.
  return photoCount > 0 || stopLoading
}

/**
 * Pure next step for one settled effect pass. `stalled` means the previous batch fetched
 * nothing new, so repeating the same range would only burn requests — page linearly instead.
 */
export const planJump = ({ found, neededPage, pageNumber, batchesUsed, stopLoading, stalled, fallbackPages }) => {
  if (found) return 'expand'
  // Exhausted data outranks the hint: no page beyond what we hold can contain the target.
  if (stopLoading) return 'giveup'
  if (!stalled && neededPage != null && neededPage > pageNumber && batchesUsed < MAX_JUMP_BATCHES) return 'batch'
  if (fallbackPages >= MAX_FALLBACK_PAGES) return 'giveup'
  return 'fallback'
}

/**
 * Drives "jump to this photo" for the wave and friend feeds: page until the target is in
 * `photosList`, then expand it — expo-masonry-layout's autoScrollOnExpand does the scrolling.
 *
 * The tapped thumbnail comes from a card strip that pages the very same query in the very
 * same order, so its index inside the strip is its index in the feed: that turns "page
 * until found" into one concurrent batch instead of a page-at-a-time crawl.
 *
 * Acts only when nothing is in flight, so the initial page is never fetched twice. When the
 * screen unmounts the effect stops re-running, so paging cannot continue without it.
 *
 * Actions are read through a ref so callers may pass inline callbacks: an unstable identity
 * must not re-run the effect and fire duplicate page requests.
 */
export default function useJumpToPhoto ({
  targetPhotoId,
  targetPhotoIndex,
  photosList,
  loading,
  stopLoading,
  pageNumber,
  loadPagesUpTo,
  loadMore,
  expandPhoto,
  onNotFound = null,
  onConsumed = null
}) {
  const batchesUsedRef = useRef(0)
  const fallbackPagesRef = useRef(0)
  const lastPageNumberRef = useRef(pageNumber)
  // Feed position observed when the most recent batch was dispatched; if nothing has grown
  // since, that batch went nowhere and repeating the same range is pointless.
  const batchWatchRef = useRef(null)
  const actionsRef = useRef(null)
  actionsRef.current = { loadPagesUpTo, loadMore, expandPhoto, onNotFound, onConsumed }

  // A new target restarts the jump.
  useEffect(() => {
    batchesUsedRef.current = 0
    fallbackPagesRef.current = 0
  }, [targetPhotoId, targetPhotoIndex])

  useEffect(() => {
    // A reload (pull-to-refresh, connection flip) aborts an in-flight batch and rewinds the
    // feed, so progress latched against the old pages is void — start over.
    if (pageNumber < lastPageNumberRef.current) {
      batchesUsedRef.current = 0
      fallbackPagesRef.current = 0
      batchWatchRef.current = null
    }
    lastPageNumberRef.current = pageNumber

    const settled = isSettledForJump({ targetPhotoId, loading, photoCount: photosList.length, stopLoading })
    if (!settled) return
    const actions = actionsRef.current
    const neededPage = pageForIndex(targetPhotoIndex)
    const match = findTarget(photosList, targetPhotoId)

    const watched = batchWatchRef.current
    const stalled = watched != null &&
      pageNumber <= watched.pageNumber && photosList.length <= watched.photoCount

    const step = planJump({
      found: match != null,
      neededPage,
      pageNumber,
      batchesUsed: batchesUsedRef.current,
      stopLoading,
      stalled,
      fallbackPages: fallbackPagesRef.current
    })

    if (step === 'expand') {
      // Expand with the id exactly as the feed carries it, so the list matches its own item.
      actions.expandPhoto(match.id)
      actions.onConsumed?.()
    } else if (step === 'batch') {
      batchesUsedRef.current += 1
      batchWatchRef.current = { pageNumber, photoCount: photosList.length }
      actions.loadPagesUpTo(neededPage)
    } else if (step === 'giveup') {
      actions.onNotFound?.()
      actions.onConsumed?.()
    } else {
      fallbackPagesRef.current += 1
      actions.loadMore()
    }
  }, [targetPhotoId, targetPhotoIndex, photosList, loading, stopLoading, pageNumber])
}
