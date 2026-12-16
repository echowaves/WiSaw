/* eslint-env jest */

global.IS_REACT_ACT_ENVIRONMENT = true
global.__DEV__ = false

const React = require('react')
const TestRenderer = require('react-test-renderer')
const { act } = TestRenderer

const rnComponent = (name) => {
  const C = (props) => React.createElement(name, props, props.children)
  C.displayName = name
  return C
}

jest.mock('react-native', () => ({
  Pressable: rnComponent('Pressable'),
  StyleSheet: { create: (s) => s }
}))

// Reanimated worklets run synchronously here: the visibility style resolves to
// a plain number, so tests can assert the hidden/shown contract directly.
jest.mock('react-native-reanimated', () => {
  const React = require('react')
  const AnimatedView = (props) => React.createElement('AnimatedView', props, props.children)
  return {
    __esModule: true,
    default: { View: AnimatedView },
    useSharedValue: (value) => ({ value }),
    useAnimatedStyle: (fn) => fn(),
    withSpring: (value) => value,
    interpolate: (value) => value
  }
})

jest.mock('react-native-keyboard-controller', () => ({
  useReanimatedKeyboardAnimation: () => ({ height: { value: 0 } })
}))
jest.mock('expo-haptics', () => ({
  impactAsync: jest.fn(),
  ImpactFeedbackStyle: { Light: 'light' }
}))
jest.mock('@react-native-vector-icons/ionicons', () => () => null)
jest.mock('jotai', () => ({ useAtom: () => [false, jest.fn()] }))
jest.mock('../../../state', () => ({ isBookmarksMode: 'atom-isBookmarksMode' }))

const FeedModeToggleFAB = require('../index.js').default

const renderFab = (props = {}) => {
  let renderer
  act(() => {
    renderer = TestRenderer.create(React.createElement(FeedModeToggleFAB, {
      footerHeight: 50,
      theme: { INTERACTIVE_PRIMARY: '#000000' },
      ...props
    }))
  })
  return renderer
}

// The outer AnimatedView wrapper carries the visibility style and pointerEvents.
const wrapperOf = (renderer) => {
  const wrapper = renderer.root.findAll((node) => node.type === 'AnimatedView')[0]
  expect(wrapper).toBeDefined()
  const styles = wrapper.props.style
  return { wrapper, visibility: styles[styles.length - 1] }
}

describe('FeedModeToggleFAB comment-editing visibility', () => {
  it('is fully visible and responsive by default', () => {
    const { wrapper, visibility } = wrapperOf(renderFab())
    expect(visibility.opacity).toBe(1)
    expect(wrapper.props.pointerEvents).toBe('box-none')
    expect(wrapper.props.accessibilityElementsHidden).toBe(false)
    expect(wrapper.props.importantForAccessibility).toBe('auto')
  })

  it('hides, stops receiving touches, and leaves the a11y tree while comment editing is active', () => {
    const { wrapper, visibility } = wrapperOf(renderFab({ isCommentEditing: true }))
    expect(visibility.opacity).toBe(0)
    expect(wrapper.props.pointerEvents).toBe('none')
    expect(wrapper.props.accessibilityElementsHidden).toBe(true)
    expect(wrapper.props.importantForAccessibility).toBe('no-hide-descendants')
  })

  it('returns to visible when comment editing ends', () => {
    const renderer = renderFab({ isCommentEditing: true })
    act(() => {
      renderer.update(React.createElement(FeedModeToggleFAB, {
        footerHeight: 50,
        theme: { INTERACTIVE_PRIMARY: '#000000' },
        isCommentEditing: false
      }))
    })
    const { wrapper, visibility } = wrapperOf(renderer)
    expect(visibility.opacity).toBe(1)
    expect(wrapper.props.pointerEvents).toBe('box-none')
    expect(wrapper.props.accessibilityElementsHidden).toBe(false)
    expect(wrapper.props.importantForAccessibility).toBe('auto')
  })
})
