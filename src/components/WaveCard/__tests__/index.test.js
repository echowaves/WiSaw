/* eslint-env jest */

global.IS_REACT_ACT_ENVIRONMENT = true

const React = require('react')
const TestRenderer = require('react-test-renderer')
const { act } = TestRenderer

jest.mock('react-native', () => {
  const React = require('react')
  const el = (name) => {
    const C = (props) => React.createElement(name, props, props.children)
    C.displayName = name
    return C
  }
  return {
    View: el('View'),
    Text: el('Text'),
    Pressable: el('Pressable'),
    TouchableOpacity: el('TouchableOpacity'),
    StyleSheet: { create: (styles) => styles }
  }
})

jest.mock('@react-native-vector-icons/ionicons', () => () => null)
jest.mock('@react-native-vector-icons/material-design-icons', () => () => null)
jest.mock('../../../screens/WaveDetail/reducer', () => ({ fetchWavePhotos: jest.fn() }))
jest.mock('../../../consts', () => ({
  WAVE_ROLES: {
    owner: { label: 'Owner', color: '#007AFF' },
    contributor: { label: 'Contributor', color: '#007AFF' }
  }
}))

// Capture what the card hands the strip so a test can invoke a thumbnail tap.
jest.mock('../../WavePhotoStrip', () => {
  const Strip = (props) => {
    global.__stripProps = props
    return null
  }
  Strip.displayName = 'WavePhotoStrip'
  return Strip
})

const WaveCard = require('../index').default

const wave = { waveUuid: 'wave-1', name: 'Sunset', myRole: 'contributor', photos: [{ id: 5 }], photosCount: 300 }
const theme = new Proxy({}, { get: () => '#FFFFFF' })

const renderCard = (props) => {
  let tree
  act(() => {
    tree = TestRenderer.create(React.createElement(WaveCard, {
      wave,
      theme,
      onPress: jest.fn(),
      onLongPress: jest.fn(),
      ...props
    }))
  })
  return tree
}

describe('WaveCard thumbnail taps', () => {
  it('forwards the tapped photo and its strip index to the list handler', () => {
    const onPress = jest.fn()
    renderCard({ onPress, selectMode: false })

    global.__stripProps.onPhotoPress({ id: 77 }, 240)

    expect(onPress).toHaveBeenCalledTimes(1)
    expect(onPress.mock.calls[0][0]).toMatchObject({ waveUuid: 'wave-1' })
    expect(onPress.mock.calls[0][1]).toEqual({ id: 77 })
    expect(onPress.mock.calls[0][2]).toBe(240)
  })

  it('ignores thumbnail taps while waves are being selected', () => {
    const onPress = jest.fn()
    renderCard({ onPress, selectMode: true, selected: false, onToggleSelection: jest.fn() })

    global.__stripProps.onPhotoPress({ id: 77 }, 3)

    expect(onPress).not.toHaveBeenCalled()
  })
})
