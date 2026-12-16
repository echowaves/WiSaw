import * as Haptics from 'expo-haptics'
import Ionicons from '@react-native-vector-icons/ionicons'
import { useAtom } from 'jotai'
import React from 'react'
import { Pressable, StyleSheet } from 'react-native'
import { useReanimatedKeyboardAnimation } from 'react-native-keyboard-controller'
import Animated, {
  useAnimatedStyle,
  interpolate,
  withSpring
} from 'react-native-reanimated'

import * as STATE from '../../state'

const FAB_SIZE = 56
const HORIZONTAL_MARGIN = 16

const FeedModeToggleFAB = ({
  footerHeight,
  theme,
  onPress,
  isCommentEditing = false
}) => {
  const [isBookmarksMode, setIsBookmarksMode] = useAtom(STATE.isBookmarksMode)
  const { height: kbHeight } = useReanimatedKeyboardAnimation()

  const keyboardStyle = useAnimatedStyle(() => {
    const kbOpen = kbHeight.value < 0 ? 1 : 0
    return {
      bottom: interpolate(kbOpen, [0, 1], [footerHeight + HORIZONTAL_MARGIN, 8]),
      transform: [{ translateY: kbHeight.value }]
    }
  })

  // Fade out when comment editing is active — mirrors SearchFab so both FABs
  // hide together while the comment input is open (docs/specs/fab-visibility-control)
  const fabVisibilityStyle = useAnimatedStyle(() => ({
    opacity: isCommentEditing
      ? withSpring(0, { damping: 15, stiffness: 120 })
      : withSpring(1, { damping: 15, stiffness: 120 })
  }))

  const handlePress = async () => {
    await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)
    setIsBookmarksMode((prev) => !prev)
    if (onPress) onPress()
  }

  return (
    <Animated.View
      style={[
        styles.wrapper,
        keyboardStyle,
        fabVisibilityStyle
      ]}
      pointerEvents={isCommentEditing ? 'none' : 'box-none'}
      // "Hidden and unresponsive" must cover screen readers, not just touch:
      // opacity/pointerEvents alone leave the FAB focusable for VoiceOver/TalkBack
      accessibilityElementsHidden={isCommentEditing}
      importantForAccessibility={isCommentEditing ? 'no-hide-descendants' : 'auto'}
    >
      <Pressable
        onPress={handlePress}
        style={[
          styles.fabButton,
          {
            backgroundColor: theme.INTERACTIVE_PRIMARY
          }
        ]}
      >
        <Ionicons
          name={isBookmarksMode ? 'bookmark-outline' : 'globe-outline'}
          size={22}
          color='white'
        />
      </Pressable>
    </Animated.View>
  )
}

const styles = StyleSheet.create({
  wrapper: {
    position: 'absolute',
    left: HORIZONTAL_MARGIN,
    zIndex: 11
  },
  fabButton: {
    width: FAB_SIZE,
    height: FAB_SIZE,
    borderRadius: 28,
    justifyContent: 'center',
    alignItems: 'center',
    elevation: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 6
  }
})

export default FeedModeToggleFAB
