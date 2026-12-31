import { Stack } from 'expo-router'
import { useAtom } from 'jotai'
import * as CONST from '../../../src/consts'
import * as STATE from '../../../src/state'
import { getTheme } from '../../../src/theme/sharedStyles'
import { getDefaultScreenOptions } from '../../../src/utils/navigationStyles'

export default function TabsLayout () {
  const [isDarkMode] = useAtom(STATE.isDarkMode)
  // The confirm-friendship route below is the only screen with a native header;
  // it must follow the app theme so the theme-driven statusBarStyle stays readable.
  const theme = getTheme(isDarkMode)
  return (
    <Stack id='tabs' screenOptions={{ ...getDefaultScreenOptions(), statusBarStyle: isDarkMode ? 'light' : 'dark' }}>
      <Stack.Screen
        name='index'
        options={{
          title: 'Photos',
          headerShown: false // PhotosList will handle its own header
        }}
      />
      <Stack.Screen name='shared/[photoId]' />
      <Stack.Screen
        name='confirm-friendship/[friendshipUuid]'
        options={{
          title: 'Friend Request',
          headerTintColor: CONST.MAIN_COLOR,
          headerBackTitle: '',
          headerStyle: {
            backgroundColor: theme.HEADER_BACKGROUND,
            borderBottomWidth: 1,
            borderBottomColor: theme.HEADER_BORDER,
            shadowColor: theme.HEADER_SHADOW,
            shadowOffset: {
              width: 0,
              height: 2
            },
            shadowOpacity: 1,
            shadowRadius: 4,
            elevation: 3
          } as any,
          headerTitleStyle: {
            fontSize: 18,
            fontWeight: '600',
            color: theme.TEXT_PRIMARY
          } as any
        }}
      />
    </Stack>
  )
}
