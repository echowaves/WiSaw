/* eslint-env jest */

// Screen-level wiring guard: the isCommentEditing flag that PhotosList holds
// must reach BOTH FABs (FeedModeToggleFAB and SearchFab). Deleting or renaming
// the prop at either FAB call site silently regresses the hide-both-FABs
// feature (React does not error on a missing prop; the components default to
// false), so this test asserts the wiring itself, not the components' behavior
// (covered by their own visibility.test.js files).

global.IS_REACT_ACT_ENVIRONMENT = true
global.__DEV__ = false

const React = require('react')
const TestRenderer = require('react-test-renderer')
const { act } = TestRenderer

// Host component capturing the props the screen passes (jest allows
// out-of-scope references inside mock factories only for names prefixed "mock").
const mockHost = (name) => {
  const React = require('react')
  const M = (props) => React.createElement(name, props)
  M.displayName = name
  return M
}

const rnComponent = (name) => {
  const C = (props) => React.createElement(name, props, props.children)
  C.displayName = name
  return C
}

const mockSetAtom = jest.fn()

jest.mock('react-native', () => ({
  Keyboard: {
    addListener: jest.fn(() => ({ remove: jest.fn() })),
    dismiss: jest.fn()
  },
  Platform: { OS: 'ios', select: (obj) => obj.ios },
  RefreshControl: rnComponent('RefreshControl'),
  ScrollView: rnComponent('ScrollView'),
  StyleSheet: { create: (s) => s },
  Text: rnComponent('Text'),
  TouchableOpacity: rnComponent('TouchableOpacity'),
  useWindowDimensions: () => ({ width: 400, height: 800 }),
  View: rnComponent('View')
}))

jest.mock('../../../state', () => ({
  uuid: 'atom-uuid',
  friendsList: 'atom-friends',
  isDarkMode: 'atom-dark',
  isBookmarksMode: 'atom-bookmarks',
  ungroupedPhotosCount: 'atom-ungrouped',
  netAvailable: 'atom-net',
  locationAtom: 'atom-location',
  bannerHeightAtom: 'atom-banner'
}))

jest.mock('jotai', () => {
  const values = {
    'atom-uuid': ['u1', mockSetAtom],
    'atom-friends': [[], mockSetAtom],
    'atom-dark': [false, mockSetAtom],
    'atom-bookmarks': [false, mockSetAtom],
    'atom-ungrouped': [0, mockSetAtom],
    'atom-net': [true, mockSetAtom],
    'atom-location': [{ status: 'ready', coords: { latitude: 32.0, longitude: 34.7 } }, mockSetAtom],
    'atom-banner': [0, mockSetAtom]
  }
  return {
    useAtom: (atom) => values[atom] || [undefined, mockSetAtom],
    useAtomValue: (atom) => (values[atom] ? values[atom][0] : undefined),
    useSetAtom: (atom) => (values[atom] ? values[atom][1] : mockSetAtom)
  }
})

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn() },
  useNavigation: () => ({ navigate: jest.fn(), push: jest.fn(), setOptions: jest.fn() })
}))

jest.mock('expo-router/react-navigation', () => {
  const React = require('react')
  return {
    useFocusEffect: (cb) => React.useEffect(() => cb(), []),
    useIsFocused: () => true
  }
})

jest.mock('expo-location', () => ({
  getCurrentPositionAsync: jest.fn(async () => ({
    coords: { latitude: 32.0, longitude: 34.7, accuracy: 10 }
  })),
  Accuracy: { Balanced: 3 }
}))

jest.mock('expo-background-task', () => ({
  getStatusAsync: jest.fn(async () => 'available'),
  registerTaskAsync: jest.fn(async () => {}),
  BackgroundTaskResult: { Success: 1, Failed: 2 },
  BackgroundTaskStatus: { Available: 1 }
}))

jest.mock('expo-task-manager', () => ({
  defineTask: jest.fn(),
  isTaskRegisteredAsync: jest.fn(async () => false)
}))

jest.mock('expo-haptics', () => ({
  impactAsync: jest.fn(),
  ImpactFeedbackStyle: { Light: 'light', Medium: 'medium' }
}))
jest.mock('expo-linking', () => ({ openSettings: jest.fn() }))
jest.mock('expo-constants', () => ({ appOwnership: 'expo' }))

jest.mock('../../../utils/notifications', () => ({
  requestPermissionsAsync: jest.fn(async () => true),
  setBadgeCountAsync: jest.fn(async () => {})
}))
jest.mock('../../../events/identityChangeBus', () => ({
  subscribeToIdentityChange: jest.fn(() => () => {})
}))
jest.mock('../../../hooks/useToastTopOffset', () => ({
  __esModule: true,
  default: () => 100
}))
jest.mock('../../FriendsList/friends_helper', () => ({
  getEnhancedListOfFriendships: jest.fn(async () => [])
}))

jest.mock('../reducer', () => ({
  getTancAccepted: jest.fn(async () => true),
  getZeroMoment: jest.fn(async () => 0),
  requestGeoPhotos: jest.fn(),
  requestWatchedPhotos: jest.fn()
}))

jest.mock('../../../contexts/UploadContext', () => {
  const React = require('react')
  const UploadContext = React.createContext({
    pendingPhotos: [],
    isUploading: false,
    enqueueCapture: jest.fn(),
    clearPendingQueue: jest.fn(),
    refreshPendingQueue: jest.fn(async () => []),
    processQueue: jest.fn(async () => {})
  })
  return { __esModule: true, default: UploadContext }
})

jest.mock('../../../hooks/useFeedLoader', () => ({
  __esModule: true,
  default: jest.fn(() => ({
    photosList: [Object.freeze({ id: 'p1', uuid: 'u1', width: 100, height: 100 })],
    setPhotosList: jest.fn(),
    loading: false,
    stopLoading: jest.fn(),
    reload: jest.fn(async () => {}),
    handleLoadMore: jest.fn(),
    removePhoto: jest.fn(),
    abort: jest.fn()
  }))
}))

jest.mock('../../../hooks/useFeedSearch', () => ({
  __esModule: true,
  default: jest.fn(() => ({
    searchTerm: '',
    setSearchTerm: jest.fn(),
    isSearchExpanded: false,
    setIsSearchExpanded: jest.fn(),
    isSearchActive: false,
    submitSearch: jest.fn(),
    handleClearSearch: jest.fn(),
    triggerSearch: jest.fn()
  }))
}))

jest.mock('../../../hooks/usePhotoExpansion', () => ({
  __esModule: true,
  default: jest.fn(() => ({
    masonryRef: { current: null },
    expandedItemIds: [],
    getExpandedHeight: jest.fn(() => 0),
    toggleExpand: jest.fn(),
    collapseExpanded: jest.fn()
  }))
}))

jest.mock('../../../hooks/useCameraCapture', () => ({
  __esModule: true,
  default: jest.fn(() => ({
    isCameraOpening: false,
    checkPermissionsForPhotoTaking: jest.fn()
  }))
}))

jest.mock('../../../theme/sharedStyles', () => ({
  getTheme: () => new Proxy({}, {
    get: (_target, prop) => (typeof prop === 'string' ? '#000000' : undefined)
  })
}))
jest.mock('../../../consts', () => ({ BOOKMARK_LAYOUT_CONFIG: {}, gqlClient: {} }))
jest.mock('../../../utils/photoListHelpers', () => ({ validateFrozenPhotosList: jest.fn() }))

// The two FABs and the masonry are captured as host components so the test can
// read exactly what the screen passes them.
jest.mock('../../../components/SearchFab', () => ({
  __esModule: true,
  default: mockHost('SearchFab')
}))
jest.mock('../../../components/FeedModeToggleFAB', () => ({
  __esModule: true,
  default: mockHost('FeedModeToggleFAB')
}))
jest.mock('../../../components/PhotosListMasonry', () => ({
  __esModule: true,
  default: mockHost('PhotosListMasonry')
}))
jest.mock('../../../components/PhotosListHeader', () => ({
  __esModule: true,
  default: mockHost('PhotosListHeader')
}))
jest.mock('../../../components/PhotosListFooter', () => ({
  __esModule: true,
  default: mockHost('PhotosListFooter')
}))
jest.mock('../../../components/EmptyStateCard', () => ({
  __esModule: true,
  default: mockHost('EmptyStateCard')
}))
jest.mock('../../../components/ui/InteractionHintBanner', () => ({
  __esModule: true,
  default: mockHost('InteractionHintBanner')
}))
jest.mock('../components/LocationDriftBanner', () => ({
  __esModule: true,
  default: mockHost('LocationDriftBanner')
}))
jest.mock('../../../components/QuickActionsModalWrapper', () => {
  const React = require('react')
  const M = React.forwardRef((props, ref) => React.createElement('QuickActionsModalWrapper', props))
  M.displayName = 'QuickActionsModalWrapper'
  return { __esModule: true, default: M }
})

const PhotosList = require('../index.js').default

const flush = () => new Promise((resolve) => setImmediate(resolve))

const renderScreen = () => {
  let renderer
  act(() => {
    renderer = TestRenderer.create(React.createElement(PhotosList, { searchFromUrl: null }))
  })
  return renderer
}

const findHost = (renderer, name) => {
  const node = renderer.root.findAll((n) => n.type === name)[0]
  expect(node).toBeDefined()
  return node
}

describe('PhotosList comment-editing FAB wiring', () => {
  it('passes the screen isCommentEditing state to both FABs', async () => {
    const renderer = renderScreen()
    await act(async () => { await flush() })

    const masonry = findHost(renderer, 'PhotosListMasonry')
    expect(typeof masonry.props.onCommentInputToggle).toBe('function')

    expect(findHost(renderer, 'FeedModeToggleFAB').props.isCommentEditing).toBe(false)
    expect(findHost(renderer, 'SearchFab').props.isCommentEditing).toBe(false)

    act(() => { masonry.props.onCommentInputToggle(true) })
    expect(findHost(renderer, 'FeedModeToggleFAB').props.isCommentEditing).toBe(true)
    expect(findHost(renderer, 'SearchFab').props.isCommentEditing).toBe(true)

    act(() => { masonry.props.onCommentInputToggle(false) })
    expect(findHost(renderer, 'FeedModeToggleFAB').props.isCommentEditing).toBe(false)
    expect(findHost(renderer, 'SearchFab').props.isCommentEditing).toBe(false)

    act(() => { renderer.unmount() })
  })
})
