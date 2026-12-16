/* eslint-env jest */

global.IS_REACT_ACT_ENVIRONMENT = true
global.__DEV__ = false

const React = require('react')
const TestRenderer = require('react-test-renderer')
const { act } = TestRenderer

jest.mock('expo-crypto', () => ({ randomUUID: () => 'batch-fixed' }))

// The feed loader lazily requires this module on every refresh event;
// the mock intercepts the require so tests control the "updated photo details" payload.
jest.mock('../../components/Photo/reducer.js', () => ({
  getPhotoDetails: jest.fn()
}))

const useFeedLoader = require('../useFeedLoader').default

const PAGE_SIZE = 4

const makePage = (pageNumber, size = PAGE_SIZE) => ({
  photos: Array.from({ length: size }, (_, i) => ({ id: pageNumber * PAGE_SIZE + i })),
  batch: 'batch-fixed',
  noMoreData: false,
  nextPage: null
})

const renderLoader = (fetchFn) => {
  let latest

  function Probe () {
    latest = useFeedLoader(fetchFn)
    return null
  }

  act(() => {
    TestRenderer.create(React.createElement(Probe))
  })

  return { get result () { return latest } }
}

const idsOf = (photosList) => photosList.map((photo) => photo.id)

describe('useFeedLoader.loadPagesUpTo', () => {
  it('fetches the missing pages concurrently and appends them in page order', async () => {
    const fetchFn = jest.fn(async ({ pageNumber }) => makePage(pageNumber))
    const loader = renderLoader(fetchFn)

    await act(async () => { await loader.result.reload({}) })
    expect(idsOf(loader.result.photosList)).toEqual([0, 1, 2, 3])

    await act(async () => { await loader.result.loadPagesUpTo({}, 2) })

    // Page 0 is already in state, so only pages 1 and 2 are requested — not one at a time.
    expect(fetchFn.mock.calls.map(([args]) => args.pageNumber)).toEqual([0, 1, 2])
    expect(idsOf(loader.result.photosList)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11])
    expect(loader.result.loading).toBe(false)
  })

  it('stops loading when a batched page comes back short', async () => {
    const fetchFn = jest.fn(async ({ pageNumber }) => (pageNumber === 2
      ? { ...makePage(2, 2), noMoreData: true }
      : makePage(pageNumber)))
    const loader = renderLoader(fetchFn)

    await act(async () => { await loader.result.reload({}) })
    await act(async () => { await loader.result.loadPagesUpTo({}, 2) })

    expect(idsOf(loader.result.photosList)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9])
    expect(loader.result.stopLoading).toBe(true)
  })

  it('leaves the list untouched when a page in the batch fails', async () => {
    const fetchFn = jest.fn(async ({ pageNumber }) => {
      if (pageNumber === 2) throw new Error('network')
      return makePage(pageNumber)
    })
    const loader = renderLoader(fetchFn)

    await act(async () => { await loader.result.reload({}) })
    await act(async () => { await loader.result.loadPagesUpTo({}, 2) })

    // Appending page 1 alone would leave a hole where page 2 belongs.
    expect(idsOf(loader.result.photosList)).toEqual([0, 1, 2, 3])
    expect(loader.result.loading).toBe(false)
  })

  it('does not record an empty batch as progress', async () => {
    const fetchFn = jest.fn(async ({ pageNumber }) => (pageNumber === 0
      ? makePage(0)
      : { photos: [], batch: 'batch-fixed', noMoreData: false, nextPage: null }))
    const loader = renderLoader(fetchFn)

    await act(async () => { await loader.result.reload({}) })
    await act(async () => { await loader.result.loadPagesUpTo({}, 2) })

    // Counting the empty range as loaded would make the next jump skip pages it never got.
    expect(loader.result.pageNumber).toBe(0)
    expect(idsOf(loader.result.photosList)).toEqual([0, 1, 2, 3])

    await act(async () => { await loader.result.loadPagesUpTo({}, 2) })
    const requested = fetchFn.mock.calls.map(([args]) => args.pageNumber)
    expect(requested.filter((page) => page === 1).length).toBe(2)
  })

  it('ignores a second batch while one is already in flight', async () => {
    const fetchFn = jest.fn(async ({ pageNumber }) => makePage(pageNumber))
    const loader = renderLoader(fetchFn)

    await act(async () => { await loader.result.reload({}) })
    await act(async () => {
      const first = loader.result.loadPagesUpTo({}, 3)
      await loader.result.loadPagesUpTo({}, 8) // must be dropped, not stacked on top
      await first
    })

    expect(fetchFn.mock.calls.map(([args]) => args.pageNumber)).toEqual([0, 1, 2, 3])
  })
})

describe('useFeedLoader photo refresh', () => {
  const { getPhotoDetails } = require('../../components/Photo/reducer.js')
  const { emitPhotoRefresh } = require('../../events/photoRefreshBus')

  const pageWithPhoto = (id) => ({
    photos: [{ id, uuid: `uuid-${id}`, width: 100, height: 100 }],
    batch: 'batch-fixed',
    noMoreData: false,
    nextPage: null
  })

  // Each test uses its own photo id: renderLoader never unmounts, so bus
  // listeners from earlier tests stay subscribed. A stale listener only acts
  // when it finds the emitted id in its own photosList — the loadPagesUpTo
  // tests' makePage photos carry no uuid, so the handler's `if (uuid)` guard
  // skips them; the unique ids additionally keep this block's own listeners
  // from matching each other.
  const loadOnePhoto = async (id) => {
    const fetchFn = jest.fn(async () => pageWithPhoto(id))
    const loader = renderLoader(fetchFn)
    await act(async () => { await loader.result.reload({}) })
    return loader
  }

  // The handler chains a getPhotoDetails() promise and the setPhotosList state
  // update; setImmediate drains them inside one act().
  const emitAndFlush = async (photoId) => {
    await act(async () => {
      emitPhotoRefresh({ photoId })
      await new Promise((resolve) => setImmediate(resolve))
    })
  }

  beforeEach(() => {
    getPhotoDetails.mockReset()
  })

  it('updates the thumb with the newest comment, not the oldest', async () => {
    // The backend returns comments oldest-first (ORDER BY "createdAt" ASC).
    getPhotoDetails.mockResolvedValue({
      comments: [
        { id: 'c1', comment: 'oldest' },
        { id: 'c2', comment: 'middle' },
        { id: 'c3', comment: 'newest' }
      ],
      watchersCount: 3
    })
    const loader = await loadOnePhoto(11)

    await emitAndFlush(11)

    const photo = loader.result.photosList[0]
    expect(photo.lastComment).toBe('newest')
    expect(photo.commentsCount).toBe(3)
    expect(photo.watchersCount).toBe(3)
  })

  it('falls back to the newest remaining comment after a delete', async () => {
    // Two remaining comments (the newest was already deleted): a comments[0]
    // regression would return the older one instead.
    getPhotoDetails.mockResolvedValue({
      comments: [
        { id: 'c1', comment: 'older' },
        { id: 'c2', comment: 'newer remaining' }
      ],
      watchersCount: 0
    })
    const loader = await loadOnePhoto(12)

    await emitAndFlush(12)

    expect(loader.result.photosList[0].lastComment).toBe('newer remaining')
  })

  it('clears lastComment when the final comment is deleted', async () => {
    getPhotoDetails.mockResolvedValue({ comments: [], watchersCount: 0 })
    const loader = await loadOnePhoto(13)

    await emitAndFlush(13)

    const photo = loader.result.photosList[0]
    expect(photo.lastComment).toBe(null)
    expect(photo.commentsCount).toBe(0)
  })

  it('keeps the updated photo protected by the frozen-photo shape', async () => {
    getPhotoDetails.mockResolvedValue({ comments: [{ id: 'c1', comment: 'x' }], watchersCount: 0 })
    const loader = await loadOnePhoto(14)

    await emitAndFlush(14)

    // createFrozenPhoto seals width/height; the raw {...p} spread used before
    // dropped the seal and the read-only flag.
    const photo = loader.result.photosList[0]
    expect(Object.isSealed(photo)).toBe(true)
    expect(photo.width).toBe(100)
    expect(photo.height).toBe(100)
  })
})
