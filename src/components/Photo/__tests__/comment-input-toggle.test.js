/* eslint-env jest */

global.IS_REACT_ACT_ENVIRONMENT = true
global.__DEV__ = false

// Photo loads its details through requestIdleCallback; run it immediately.
global.requestIdleCallback = (cb) => { cb(); return 1 }
global.cancelIdleCallback = () => {}

const React = require('react')
const TestRenderer = require('react-test-renderer')
const { act } = TestRenderer

const rnComponent = (name) => {
  const C = (props) => React.createElement(name, props, props.children)
  C.displayName = name
  return C
}

jest.mock('react-native', () => {
  return {
    Alert: { alert: jest.fn() },
    Keyboard: {
      addListener: jest.fn(() => ({ remove: jest.fn() })),
      dismiss: jest.fn()
    },
    Platform: { OS: 'ios' },
    StyleSheet: { create: (s) => s },
    Text: rnComponent('Text'),
    TextInput: rnComponent('TextInput'),
    TouchableOpacity: rnComponent('TouchableOpacity'),
    View: rnComponent('View'),
    useWindowDimensions: () => ({ width: 400, height: 800 })
  }
})

jest.mock('expo', () => ({ useEvent: () => [{}] }))
jest.mock('expo-video', () => ({ useVideoPlayer: () => ({}), VideoView: 'VideoView' }))
jest.mock('expo-router', () => ({ router: { push: jest.fn(), back: jest.fn() } }))
jest.mock('jotai', () => ({ useAtom: () => [undefined, jest.fn()] }))
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 })
}))
jest.mock('@react-native-vector-icons/fontawesome', () => () => null)
jest.mock('@react-native-vector-icons/ionicons', () => () => null)

jest.mock('../reducer.js', () => ({
  getPhotoDetails: jest.fn(),
  submitComment: jest.fn(),
  deleteComment: jest.fn(),
  toggleCommentButtons: jest.fn()
}))
jest.mock('../../../utils/showToast', () => jest.fn())
jest.mock('../../../utils/showConfirmAlert', () => jest.fn())
jest.mock('../../../utils/simpleSharingHelper', () => ({ sharePhoto: jest.fn() }))
jest.mock('../../../hooks/useToastTopOffset', () => () => 100)
jest.mock('../../../hooks/usePhotoActions', () => () => ({
  handleBan: jest.fn(),
  handleDelete: jest.fn(),
  handleFlipWatch: jest.fn(),
  handleWaveButtonPress: jest.fn(),
  handleWaveSelect: jest.fn(),
  handleWaveRemove: jest.fn(),
  handleCreateWave: jest.fn(),
  isPhotoBannedByMe: false,
  isOwnPhoto: false,
  waveModalVisible: false,
  setWaveModalVisible: jest.fn()
}))
jest.mock('../../../screens/FriendsList/friends_helper', () => ({
  getLocalContactName: () => 'Author'
}))
jest.mock('../../ui/CloseButton', () => () => null)
jest.mock('../../ui/LinearProgress', () => () => null)
jest.mock('../../PhotoActionButtons', () => () => null)
jest.mock('../../WaveSelectorModal', () => () => null)
jest.mock('../ImageView', () => () => null)
jest.mock('../../../consts', () => ({ MAIN_COLOR: '#000000', gqlClient: {} }))
jest.mock('../../../state', () => ({
  uuid: 'atom-uuid',
  nickName: 'atom-nick',
  friendsList: 'atom-friends',
  isDarkMode: 'atom-dark'
}))
jest.mock('../../../theme/sharedStyles', () => ({
  getTheme: () => new Proxy({}, {
    get: (_target, prop) => (typeof prop === 'string' ? '#000000' : undefined)
  }),
  SHARED_STYLES: {
    containers: { card: {}, infoCard: {} },
    layout: { row: {}, separator: {}, spaceBetween: {} },
    text: { caption: {}, heading: {}, primary: {}, secondary: {}, subheading: {} },
    interactive: { statItem: {}, statText: {} }
  }
}))

const Photo = require('../index.js').default
const { getPhotoDetails } = require('../reducer.js')

const flush = () => new Promise((resolve) => setImmediate(resolve))

const renderPhoto = (onCommentInputToggle) => {
  let renderer
  act(() => {
    renderer = TestRenderer.create(React.createElement(Photo, {
      photo: { id: 'p1', uuid: 'u1', width: 100, height: 100 },
      embedded: true,
      onCommentInputToggle
    }))
  })
  return renderer
}

const findAddCommentButton = (renderer) => {
  const label = renderer.root.findAll(
    (node) => node.type === 'Text' && node.children.some((child) => child === 'Add Comment')
  )[0]
  expect(label).toBeDefined()
  let node = label
  while (node && node.type !== 'TouchableOpacity') node = node.parent
  expect(node).toBeDefined()
  return node
}

describe('Photo comment input toggle notification', () => {
  beforeEach(() => {
    getPhotoDetails.mockReset()
    getPhotoDetails.mockResolvedValue({
      comments: [],
      recognitions: [],
      isPhotoWatched: false,
      watchersCount: 0,
      waveName: null,
      waveUuid: null
    })
  })

  it('reports the closed state on mount and the open state when the input opens', async () => {
    const spy = jest.fn()
    const renderer = renderPhoto(spy)

    expect(spy).toHaveBeenLastCalledWith(false)

    await act(async () => { await flush() })

    act(() => { findAddCommentButton(renderer).props.onPress() })
    expect(spy).toHaveBeenLastCalledWith(true)

    // Unmount so this test's bus subscription does not leak into the next one.
    act(() => { renderer.unmount() })
  })

  it('reports the closed state when the input is dismissed', async () => {
    // Spec scenario "Photo notifies screen of comment input close": cancelling
    // must leave the parent at `false` — the effect re-run batches cleanup(false)
    // and effect(false) into one commit, with no flicker and no stuck flag.
    const spy = jest.fn()
    const renderer = renderPhoto(spy)

    await act(async () => { await flush() })

    act(() => { findAddCommentButton(renderer).props.onPress() })
    expect(spy).toHaveBeenLastCalledWith(true)

    // The cancel button is the only TouchableOpacity with hitSlop in this tree.
    const cancelButton = renderer.root.findAll(
      (node) => node.type === 'TouchableOpacity' && node.props.hitSlop !== undefined
    )[0]
    expect(cancelButton).toBeDefined()

    act(() => { cancelButton.props.onPress() })
    expect(spy).toHaveBeenLastCalledWith(false)

    act(() => { renderer.unmount() })
  })

  it('reports the closed state when the photo unmounts while the input is open', async () => {
    // Regression: without unmount cleanup, PhotosList.isCommentEditing stays true
    // and the SearchFab stays hidden forever (collapsed card, recycled cell,
    // deleted photo — all unmount the expanded Photo).
    const spy = jest.fn()
    const renderer = renderPhoto(spy)

    await act(async () => { await flush() })

    act(() => { findAddCommentButton(renderer).props.onPress() })
    expect(spy).toHaveBeenLastCalledWith(true)

    act(() => { renderer.unmount() })
    expect(spy).toHaveBeenLastCalledWith(false)
  })
})
