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
const { getPhotoDetails, submitComment } = require('../reducer.js')

const flush = () => new Promise((resolve) => setImmediate(resolve))

const renderPhoto = () => {
  let renderer
  act(() => {
    renderer = TestRenderer.create(React.createElement(Photo, {
      photo: { id: 'p1', uuid: 'u1', width: 100, height: 100 },
      embedded: true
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

// Opens the inline comment input the same way the toggle test does.
const openCommentInput = async (renderer) => {
  await act(async () => { await flush() })
  act(() => { findAddCommentButton(renderer).props.onPress() })
  const input = renderer.root.findAll((node) => node.type === 'TextInput')[0]
  expect(input).toBeDefined()
  return input
}

describe('Inline comment input multiline Enter behaviour', () => {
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
    submitComment.mockReset()
    submitComment.mockResolvedValue(null)
  })

  it('renders the inline input as multiline with no Enter-submits wiring', async () => {
    const renderer = renderPhoto()
    const input = await openCommentInput(renderer)

    // REQ-01/REQ-02: Enter must insert a newline, so the field is multiline and
    // the return-key submit wiring (returnKeyType='send' + onSubmitEditing) is gone.
    expect(input.props.multiline).toBe(true)
    expect(input.props.onSubmitEditing).toBeUndefined()
    expect(input.props.returnKeyType).toBeUndefined()

    act(() => { renderer.unmount() })
  })

  it('drives an explicit border-box height on Android so extra lines are not clipped', async () => {
    const { Platform } = require('react-native')
    Platform.OS = 'android'
    let renderer
    try {
      renderer = renderPhoto()
      const input = await openCommentInput(renderer)

      act(() => { input.props.onContentSizeChange({ nativeEvent: { contentSize: { width: 200, height: 40 } } }) })
      const freshInput = renderer.root.findAll((node) => node.type === 'TextInput')[0]
      const styleBlocks = Array.isArray(freshInput.props.style) ? freshInput.props.style : [freshInput.props.style]

      // contentSize 40 + paddingVertical 4 * 2: RN `height` is border-box, and
      // Android's contentSize excludes the TextInput's own padding.
      expect(styleBlocks).toEqual(expect.arrayContaining([expect.objectContaining({ height: 48 })]))
    } finally {
      Platform.OS = 'ios'
      if (renderer) act(() => { renderer.unmount() })
    }
  })

  it('leaves height to auto-growth on iOS', async () => {
    const renderer = renderPhoto()
    const input = await openCommentInput(renderer)

    act(() => { input.props.onContentSizeChange({ nativeEvent: { contentSize: { width: 200, height: 40 } } }) })
    const freshInput = renderer.root.findAll((node) => node.type === 'TextInput')[0]
    const styleBlocks = Array.isArray(freshInput.props.style) ? freshInput.props.style : [freshInput.props.style]

    // iOS multiline TextInputs grow on their own; an explicit height would fight it.
    // (The style array's second slot is null — that null *is* "no height override".)
    expect(styleBlocks.filter(Boolean).every((block) => block.height === undefined)).toBe(true)

    act(() => { renderer.unmount() })
  })

  it('still submits non-empty multiline text through the blur path', async () => {
    const renderer = renderPhoto()
    const input = await openCommentInput(renderer)

    act(() => { input.props.onChangeText('first line\nsecond line') })
    // Re-find: onChangeText re-renders, so props.onBlur must come from the fresh tree.
    const freshInput = renderer.root.findAll((node) => node.type === 'TextInput')[0]
    act(() => { freshInput.props.onBlur() })
    await act(async () => { await flush() })

    // REQ-03: the send-icon/blur path is the only submit gate left; newlines survive.
    expect(submitComment).toHaveBeenCalledTimes(1)
    expect(submitComment).toHaveBeenCalledWith(
      expect.objectContaining({ inputText: 'first line\nsecond line' })
    )

    act(() => { renderer.unmount() })
  })

  it('does not submit whitespace-only text on blur', async () => {
    const renderer = renderPhoto()
    const input = await openCommentInput(renderer)

    act(() => { input.props.onChangeText('\n  \n') })
    const freshInput = renderer.root.findAll((node) => node.type === 'TextInput')[0]
    act(() => { freshInput.props.onBlur() })
    await act(async () => { await flush() })

    // REQ-05: with Enter no longer submitting, the trim guard is the only gate.
    expect(submitComment).not.toHaveBeenCalled()

    act(() => { renderer.unmount() })
  })
})
