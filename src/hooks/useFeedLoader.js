import * as Crypto from 'expo-crypto'
import { useCallback, useEffect, useRef, useState } from 'react'

import { createFrozenPhoto } from '../utils/photoListHelpers'
import { subscribeToUploadComplete } from '../events/uploadBus'
import { subscribeToPhotoDeletion } from '../events/photoDeletionBus'
import { subscribeToPhotoRefresh } from '../events/photoRefreshBus'

/**
 * True when a photo carries usable dimensions (finite, positive numbers).
 * @param {object} photo
 * @returns {boolean}
 */
const hasValidDimensions = (photo) =>
  Number.isFinite(photo?.width) && Number.isFinite(photo.height) && photo.width > 0 && photo.height > 0

/** Pages fetched at once by loadPagesUpTo; deeper targets arrive in successive batches. */
export const MAX_PAGES_PER_JUMP_CALL = 5

/**
 * Merge concurrently fetched pages into one ordered append. Returns null when a page
 * failed or belongs to a superseded batch, so the caller can fall back to linear paging
 * rather than leaving a hole in the feed.
 */
const mergePages = (results, batch) => {
  const photos = []
  let ended = false
  for (const res of results) {
    if (res == null || res.error != null || res.batch !== batch) return null
    photos.push(...(res.photos || []))
    if (res.noMoreData) ended = true
  }
  return { photos, ended }
}

/** Append incoming photos that aren't already in the list, freezing each as it lands. */
const appendUnique = (currentList, incoming) => {
  const seen = new Set(currentList.map((p) => p?.id))
  const fresh = []
  for (const photo of incoming) {
    const frozen = createFrozenPhoto(photo)
    if (seen.has(frozen?.id)) continue
    seen.add(frozen?.id)
    fresh.push(frozen)
  }
  return [...currentList, ...fresh]
}

/**
 * Shared feed loading hook — manages photo list state, pagination,
 * abort control, freeze/dedup, and event subscriptions.
 *
 * @param {Function} fetchFn - async ({ uuid, pageNumber, batch, searchTerm, location, zeroMoment }) => { photos, batch, noMoreData, nextPage }
 * @param {Object} options
 * @param {boolean} options.subscribeToUploads - whether to listen to upload bus (default false)
 * @param {Function} options.setUngroupedPhotosCount - setter for ungrouped count (needed when subscribeToUploads is true)
 */
export default function useFeedLoader (fetchFn, {
  subscribeToUploads = false,
  setUngroupedPhotosCount = null
} = {}) {
  const [photosList, setPhotosList] = useState([])
  const [loading, setLoading] = useState(false)
  const [stopLoading, setStopLoading] = useState(false)
  const [pageNumber, setPageNumber] = useState(0)
  const [, setConsecutiveEmptyResponses] = useState(0)
  const abortControllerRef = useRef(null)
  const searchTermRef = useRef('')
  const fetchFnRef = useRef(fetchFn)
  // Per-instance batch token: each mounted feed instance gets its own token so
  // a reload in one instance cannot invalidate another instance's in-flight loads.
  const batchRef = useRef(Crypto.randomUUID())
  // Highest page index appended so far (-1 before the first page lands), so a
  // loadPagesUpTo batch never re-fetches pages already in state.
  const pagesLoadedRef = useRef(-1)
  // True while a jump-to-photo batch is in flight, so a scroll-triggered page load can't
  // stack a second fan-out on top of it.
  const jumpBatchActiveRef = useRef(false)
  fetchFnRef.current = fetchFn

  // Subscribe to upload completions (opt-in)
  useEffect(() => {
    if (!subscribeToUploads) return
    return subscribeToUploadComplete(({ photo, waveUuid }) => {
      setPhotosList((currentList) => {
        // A dimensionless incoming photo must not evict an existing entry with
        // the same id that has valid dimensions — keep the dimensioned entry.
        const existingEntry = currentList.find((p) => p.id === photo.id)
        if (existingEntry && hasValidDimensions(existingEntry) && !hasValidDimensions(photo)) {
          return currentList
        }

        const updatedList = [createFrozenPhoto(photo), ...currentList]
        const seen = new Set()
        return updatedList.filter((p) => {
          if (seen.has(p.id)) return false
          seen.add(p.id)
          return true
        })
      })
      if (!waveUuid && setUngroupedPhotosCount) {
        setUngroupedPhotosCount(prev => (prev ?? 0) + 1)
      }
    })
  }, [subscribeToUploads, setUngroupedPhotosCount])

  // Subscribe to cross-screen photo deletions (always)
  useEffect(() => {
    return subscribeToPhotoDeletion(({ photoId }) => {
      setPhotosList((currentList) => currentList.filter((p) => p.id !== photoId))
    })
  }, [])

  // Subscribe to photo refresh events (always)
  // When a comment is added/deleted, fetch updated photo data
  useEffect(() => {
    return subscribeToPhotoRefresh(({ photoId }) => {
      // Lazy require at call time: keeps the original deferred module resolution
      // (the module is always already bundled — Photo imports it statically),
      // and stays interceptable by jest.mock, which native import() is not.
      const { getPhotoDetails } = require('../components/Photo/reducer.js')
      const uuid = photosList.find(p => p.id === photoId)?.uuid
      if (uuid) {
        getPhotoDetails({ photoId, uuid }).then((updated) => {
          if (updated) {
            const comments = updated.comments || []
            // The backend returns comments oldest-first (ORDER BY "createdAt" ASC),
            // so the newest comment — the one the thumb shows — is the last one.
            const newestComment = comments[comments.length - 1]?.comment || null
            setPhotosList((currentList) =>
              currentList.map((p) =>
                p.id === photoId
                  ? createFrozenPhoto({
                    ...p,
                    commentsCount: comments.length,
                    // Keep the feed snapshot count when the details response
                    // omits watchersCount (pre-`PhotoDetails.watchersCount`)
                    watchersCount: updated.watchersCount ?? p.watchersCount ?? 0,
                    lastComment: newestComment
                  })
                  : p
              )
            )
          }
        })
      }
    })
  }, [photosList])

  const load = useCallback(async (fetchParams, searchTermOverride = null, signal = null, pageOverride = null) => {
    setLoading(true)

    const effectiveSearchTerm = searchTermOverride !== null ? searchTermOverride : (fetchParams.searchTerm || '')
    const effectivePage = pageOverride !== null ? pageOverride : pageNumber

    const { photos, batch, noMoreData, nextPage, error } = await fetchFnRef.current({
      ...fetchParams,
      searchTerm: effectiveSearchTerm,
      batch: batchRef.current,
      pageNumber: effectivePage
    })

    if (signal?.aborted) return

    // Transient fetch error: preserve the list, leave stopLoading false so the
    // next scroll/refresh retries the page. Do not count this as an empty response.
    if (error) {
      if (!signal?.aborted) setLoading(false)
      return
    }

    if (batch === batchRef.current) {
      if (!photos || photos.length === 0) {
        if (noMoreData) {
          setStopLoading(true)
        } else if (effectiveSearchTerm && effectiveSearchTerm.length > 0 && nextPage != null) {
          setPageNumber(nextPage)
          if (!signal?.aborted) {
            await load(fetchParams, effectiveSearchTerm, signal, nextPage)
          }
          return
        } else {
          setConsecutiveEmptyResponses((prev) => {
            const newCount = prev + 1
            setPhotosList((currentList) => {
              if (currentList.length === 0 || newCount >= 10) {
                setStopLoading(true)
              }
              return currentList
            })
            return newCount
          })
        }
      } else {
        setConsecutiveEmptyResponses(0)
        if (nextPage != null) {
          setPageNumber(nextPage)
        }
        setPhotosList((currentList) => {
          const frozenPhotos = photos.map((photo) => createFrozenPhoto(photo))
          const combinedList = [...currentList, ...frozenPhotos]
          const deduplicatedList = combinedList.filter(
            (obj, pos, arr) => arr.map((mapObj) => mapObj.id).indexOf(obj.id) === pos
          )
          return deduplicatedList
        })
        if (effectivePage > pagesLoadedRef.current) {
          pagesLoadedRef.current = effectivePage
        }
        // Auto-page in search mode: continue loading next pages without
        // waiting for onEndReached (which may not fire in column-mode masonry)
        if (effectiveSearchTerm && effectiveSearchTerm.length > 0 && !noMoreData && nextPage != null) {
          if (!signal?.aborted) {
            await load(fetchParams, effectiveSearchTerm, signal, nextPage)
          }
          return
        }
      }
    }

    if (!signal?.aborted) {
      setLoading(false)
    }
  }, []) // Note: load() always receives pageOverride, so it doesn't depend on pageNumber state

  const reload = useCallback(async (fetchParams, searchTermOverride = null) => {
    // Cancel any in-flight reload/load chain
    abortControllerRef.current?.abort()
    const controller = new AbortController()
    abortControllerRef.current = controller
    const { signal } = controller

    batchRef.current = Crypto.randomUUID()

    searchTermRef.current = searchTermOverride ?? ''
    setStopLoading(false)
    setConsecutiveEmptyResponses(0)
    setPhotosList([])
    setPageNumber(0)
    pagesLoadedRef.current = -1

    await load(fetchParams, searchTermOverride, signal, 0)
  }, [load])

  const handleLoadMore = useCallback((fetchParams) => {
    setPageNumber((currentPage) => {
      const newPage = currentPage + 1
      load(fetchParams, searchTermRef.current, null, newPage)
      return newPage
    })
  }, [load])

  /**
   * Fetch every page up to `targetPageIndex` concurrently and append them in page order.
   * Used by jump-to-photo; ordinary infinite scroll keeps using handleLoadMore. A failed
   * page leaves the list untouched so linear paging can recover from it.
   */
  const loadPagesUpTo = useCallback(async (fetchParams, targetPageIndex) => {
    // One jump batch at a time: `loading` alone doesn't serialise it, because an unrelated
    // page fetch can clear the flag while this batch is still in flight.
    if (jumpBatchActiveRef.current) return
    const from = pagesLoadedRef.current + 1
    // Cap the fan-out: a deep tap could otherwise fire dozens of simultaneous Lambda-backed
    // queries. The jump hook re-runs and issues the next batch until the target lands.
    const to = Math.min(Math.max(from, targetPageIndex), from + MAX_PAGES_PER_JUMP_CALL - 1)
    if (from > to) return

    jumpBatchActiveRef.current = true
    const controller = new AbortController()
    abortControllerRef.current = controller
    const batch = batchRef.current
    setLoading(true)

    const requests = []
    for (let page = from; page <= to; page++) {
      requests.push(fetchFnRef.current({
        ...fetchParams,
        searchTerm: searchTermRef.current,
        batch,
        pageNumber: page
      }).catch(() => null))
    }
    const results = await Promise.all(requests)
    jumpBatchActiveRef.current = false

    if (controller.signal.aborted) return
    const merged = mergePages(results, batch)
    setLoading(false)
    if (merged === null) return

    // Only count progress the feed actually grew by: advancing past an empty or failed range
    // would strand the jump short of its target and waste the next batch on the same pages.
    if (merged.photos.length > 0) {
      setPhotosList((currentList) => appendUnique(currentList, merged.photos))
      pagesLoadedRef.current = to
      setPageNumber(to)
    }
    if (merged.ended) setStopLoading(true)
  }, [])

  const removePhoto = useCallback((photoId) => {
    setPhotosList((currentList) => currentList.filter((p) => p.id !== photoId))
  }, [])

  const abort = useCallback(() => {
    abortControllerRef.current?.abort()
  }, [])

  return {
    photosList,
    setPhotosList,
    loading,
    stopLoading,
    pageNumber,
    reload,
    load,
    handleLoadMore,
    loadPagesUpTo,
    removePhoto,
    abort
  }
}
