/* eslint-env jest */

global.IS_REACT_ACT_ENVIRONMENT = true
global.__DEV__ = false

const React = require('react')
const TestRenderer = require('react-test-renderer')
const { act } = TestRenderer

jest.mock('expo-crypto', () => ({ randomUUID: () => 'batch-fixed' }))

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
