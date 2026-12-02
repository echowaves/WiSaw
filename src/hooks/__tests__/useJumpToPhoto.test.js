/* eslint-env jest */

global.IS_REACT_ACT_ENVIRONMENT = true

const React = require('react')
const TestRenderer = require('react-test-renderer')
const { act } = TestRenderer

const useJumpToPhoto = require('../useJumpToPhoto').default
const { planJump, MAX_JUMP_BATCHES } = require('../useJumpToPhoto')

const FEED_PAGE_SIZE = 100

// Photo.id is GraphQL String!, so fixtures carry string ids the way the API does.
const makePhotos = (count, offset = 0) =>
  Array.from({ length: count }, (_, i) => ({ id: String(offset + i) }))

const renderHook = (initialProps) => {
  const props = {
    targetPhotoId: null,
    targetPhotoIndex: NaN,
    photosList: [],
    loading: false,
    stopLoading: false,
    pageNumber: 0,
    loadPagesUpTo: jest.fn(),
    loadMore: jest.fn(),
    expandPhoto: jest.fn(),
    onNotFound: jest.fn(),
    onConsumed: jest.fn(),
    ...initialProps
  }

  let tree
  act(() => {
    tree = TestRenderer.create(React.createElement(Probe, props))
  })

  function Probe (next) {
    useJumpToPhoto(next)
    return null
  }

  return {
    props,
    // Mirrors what the screens do: onConsumed clears the route params, so the next render
    // must arrive with no target.
    consume: () => act(() => { tree.update(React.createElement(Probe, { ...props, targetPhotoId: null })) }),
    rerender: (patch) => act(() => { tree.update(React.createElement(Probe, { ...props, ...patch })) })
  }
}

describe('useJumpToPhoto', () => {
  it('expands a target that is already loaded, without fetching anything', () => {
    const hook = renderHook({ targetPhotoId: '7', photosList: [{ id: '7' }] })

    expect(hook.props.expandPhoto).toHaveBeenCalledWith('7')
    expect(hook.props.onConsumed).toHaveBeenCalledTimes(1)
    expect(hook.props.loadPagesUpTo).not.toHaveBeenCalled()
    expect(hook.props.loadMore).not.toHaveBeenCalled()
  })

  it('matches a numeric-looking id across the string/number divide and expands the feed\'s own value', () => {
    // Route params are always strings while the API types ids as String! — an earlier
    // version coerced the param to a number and could never match, so the feed paged to
    // exhaustion and reported the photo as missing.
    const hook = renderHook({ targetPhotoId: '7', photosList: [{ id: 7 }] })

    expect(hook.props.expandPhoto).toHaveBeenCalledTimes(1)
    expect(hook.props.expandPhoto).toHaveBeenCalledWith(7)
    expect(hook.props.loadMore).not.toHaveBeenCalled()
    expect(hook.props.onNotFound).not.toHaveBeenCalled()
  })

  it('waits for the in-flight initial page, then expands exactly once', () => {
    const hook = renderHook({ targetPhotoId: 7, photosList: [], loading: true })

    expect(hook.props.expandPhoto).not.toHaveBeenCalled()
    expect(hook.props.loadPagesUpTo).not.toHaveBeenCalled()
    expect(hook.props.loadMore).not.toHaveBeenCalled()

    hook.rerender({ loading: false, photosList: [{ id: '7' }] })
    expect(hook.props.expandPhoto).toHaveBeenCalledTimes(1)

    hook.consume()
    hook.rerender({ targetPhotoId: null, photosList: [{ id: '7' }, { id: '8' }] })
    expect(hook.props.expandPhoto).toHaveBeenCalledTimes(1)
  })

  it('jump-loads exactly the pages a deep strip index needs, then expands', () => {
    const hook = renderHook({
      targetPhotoId: '240',
      targetPhotoIndex: 240,
      photosList: makePhotos(FEED_PAGE_SIZE),
      pageNumber: 0
    })

    expect(hook.props.loadPagesUpTo).toHaveBeenCalledTimes(1)
    expect(hook.props.loadPagesUpTo).toHaveBeenCalledWith(2)
    expect(hook.props.loadMore).not.toHaveBeenCalled()
    expect(hook.props.expandPhoto).not.toHaveBeenCalled()

    hook.rerender({ photosList: makePhotos(FEED_PAGE_SIZE * 3), pageNumber: 2 })
    expect(hook.props.expandPhoto).toHaveBeenCalledWith('240')
    expect(hook.props.loadPagesUpTo).toHaveBeenCalledTimes(1)
  })

  it('pages linearly when the predicted page misses, and stops after the fallback bound', () => {
    const hook = renderHook({
      targetPhotoId: '987654', // outside every id makePhotos() can generate in this test
      targetPhotoIndex: 5, // page 0 is already loaded, so prediction can't help
      photosList: makePhotos(FEED_PAGE_SIZE),
      pageNumber: 0
    })

    expect(hook.props.loadPagesUpTo).not.toHaveBeenCalled()
    expect(hook.props.loadMore).toHaveBeenCalledTimes(1)

    for (let page = 1; page <= 5; page++) {
      hook.rerender({ photosList: makePhotos(FEED_PAGE_SIZE * (page + 1)), pageNumber: page })
    }

    expect(hook.props.loadMore).toHaveBeenCalledTimes(5)
    expect(hook.props.onNotFound).toHaveBeenCalledTimes(1)
    expect(hook.props.onConsumed).toHaveBeenCalledTimes(1)

    hook.consume()
    hook.rerender({ targetPhotoId: null, photosList: makePhotos(FEED_PAGE_SIZE * 7), pageNumber: 6 })
    expect(hook.props.loadMore).toHaveBeenCalledTimes(5)
    expect(hook.props.onNotFound).toHaveBeenCalledTimes(1)
  })

  it('reports not-found instead of paging when the feed is exhausted', () => {
    const hook = renderHook({
      targetPhotoId: '999',
      photosList: makePhotos(3),
      stopLoading: true
    })

    expect(hook.props.loadMore).not.toHaveBeenCalled()
    expect(hook.props.expandPhoto).not.toHaveBeenCalled()
    expect(hook.props.onNotFound).toHaveBeenCalledTimes(1)
    expect(hook.props.onConsumed).toHaveBeenCalledTimes(1)
  })

  it('does nothing when the feed was opened from the card body', () => {
    const hook = renderHook({ targetPhotoId: null, photosList: makePhotos(3) })

    expect(hook.props.expandPhoto).not.toHaveBeenCalled()
    expect(hook.props.loadPagesUpTo).not.toHaveBeenCalled()
    expect(hook.props.loadMore).not.toHaveBeenCalled()
    expect(hook.props.onNotFound).not.toHaveBeenCalled()
  })

  it('keeps issuing capped batches until a deep target lands', () => {
    // Index 1200 sits on page 12; the loader only takes a few pages per call, so the jump
    // must ask again rather than give up after one batch.
    const hook = renderHook({
      targetPhotoId: '1200',
      targetPhotoIndex: 1200,
      photosList: makePhotos(FEED_PAGE_SIZE),
      pageNumber: 0
    })

    expect(hook.props.loadPagesUpTo).toHaveBeenCalledWith(12)

    hook.rerender({ photosList: makePhotos(FEED_PAGE_SIZE * 5), pageNumber: 4 })
    expect(hook.props.loadPagesUpTo).toHaveBeenCalledTimes(2)
    expect(hook.props.expandPhoto).not.toHaveBeenCalled()

    hook.rerender({ photosList: makePhotos(FEED_PAGE_SIZE * 13), pageNumber: 12 })
    expect(hook.props.expandPhoto).toHaveBeenCalledWith('1200')
    expect(hook.props.onNotFound).not.toHaveBeenCalled()
  })

  it('gives up on batching after the batch bound and falls back to linear paging', () => {
    const hook = renderHook({
      targetPhotoId: '987654', // outside every id makePhotos() can generate here
      targetPhotoIndex: 2400, // page 24 — deeper than any batch sequence will reach
      photosList: makePhotos(FEED_PAGE_SIZE),
      pageNumber: 0
    })

    for (let batch = 2; batch <= MAX_JUMP_BATCHES; batch++) {
      hook.rerender({ photosList: makePhotos(FEED_PAGE_SIZE * batch * 2), pageNumber: batch * 2 })
    }

    expect(hook.props.loadPagesUpTo).toHaveBeenCalledTimes(MAX_JUMP_BATCHES)
    // Batches are spent, so the linear safety net takes over instead of a false not-found.
    hook.rerender({ photosList: makePhotos(FEED_PAGE_SIZE * 25), pageNumber: 24 })
    expect(hook.props.loadPagesUpTo).toHaveBeenCalledTimes(MAX_JUMP_BATCHES)
    expect(hook.props.onNotFound).not.toHaveBeenCalled()
    expect(hook.props.loadMore).toHaveBeenCalledTimes(1)
  })

  it('re-plans instead of reporting not-found when a reload rewinds the feed mid-jump', () => {
    // Pull-to-refresh (or a connection flip) aborts the batch and resets the feed to page 0;
    // progress latched against the old pages must not be spent.
    const hook = renderHook({
      targetPhotoId: '987654',
      targetPhotoIndex: 1200,
      photosList: makePhotos(FEED_PAGE_SIZE),
      pageNumber: 0
    })

    hook.rerender({ photosList: makePhotos(FEED_PAGE_SIZE * 5), pageNumber: 4 })
    expect(hook.props.loadPagesUpTo).toHaveBeenCalledTimes(2)

    // reload(): the list and page counter go back to the start.
    hook.rerender({ photosList: makePhotos(FEED_PAGE_SIZE), pageNumber: 0 })
    expect(hook.props.loadPagesUpTo).toHaveBeenCalledTimes(3)
    expect(hook.props.onNotFound).not.toHaveBeenCalled()
    expect(hook.props.expandPhoto).not.toHaveBeenCalled()
  })

  describe('planJump', () => {
    const base = { found: false, neededPage: null, pageNumber: 0, batchesUsed: 0, stopLoading: false, stalled: false, fallbackPages: 0 }
    const cases = [
      ['expands a loaded target ahead of anything else', { ...base, found: true, stopLoading: true }, 'expand'],
      ['batches when the hint points further than we have paged', { ...base, neededPage: 3 }, 'batch'],
      ['does not batch for a page already in hand', { ...base, neededPage: 0 }, 'fallback'],
      ['stops batching at the bound and pages linearly instead', { ...base, neededPage: 9, batchesUsed: MAX_JUMP_BATCHES }, 'fallback'],
      ['gives up once the feed is exhausted', { ...base, stopLoading: true }, 'giveup'],
      ['never batches past exhausted data, however deep the hint', { ...base, neededPage: 20, pageNumber: 5, stopLoading: true }, 'giveup'],
      ['does not re-batch a range that made no progress', { ...base, neededPage: 9, stalled: true }, 'fallback'],
      ['gives up once the fallback bound is spent', { ...base, fallbackPages: 5 }, 'giveup']
    ]

    it.each(cases)('%s', (_label, input, expected) => {
      expect(planJump(input)).toBe(expected)
    })
  })
})
