import { Directory as FSDirectory, Paths } from 'expo-file-system'

// import { WebSocketLink } from '@apollo/client/link/ws'
import { setContext } from '@apollo/client/link/context'

import { ApolloClient, HttpLink, InMemoryCache } from '@apollo/client'

import { createDeviceUUIDLink } from './utils/gatedMutationLink'
import { attestationRecoveryLink } from './utils/attestationRecovery'

// import { getMainDefinition } from '@apollo/client/utilities'

import Constants from 'expo-constants'
import { Alert } from 'react-native'

export const { API_URI, API_KEY, PRIVATE_IMG_HOST, PLAY_CLOUD_PROJECT_NUMBER } = Constants.expoConfig.extra

// Startup diagnostic: detect missing API configuration early
if (!API_URI || !API_KEY) {
  console.error('API configuration missing', { API_URI: API_URI || '(empty)', API_KEY: API_KEY ? '(set)' : '(empty)' })
  Alert.alert(
    'Configuration Error',
    'The app cannot connect to the server because API configuration is missing. This is a build configuration issue — please contact the developer.',
    [{ text: 'OK' }]
  )
}
// alert(JSON.stringify({ API_URI, API_KEY }))
// const { API_URI, API_KEY } = process.env
// console.log({ API_URI, API_KEY })
// const fetch = require('node-fetch')

// these are not the sensitive keys, just identifiers
export const UUID_KEY = 'wisaw_device_uuid'
export const NICK_NAME_KEY = 'wisaw_nick_name'

// The per-device deviceUUID: a uuidv4 minted once on first app open and never changed on
// that device. It is the only identifier bound to the native attestation proof; the
// backend validates its UUID format and stores its SHA-256 hash as the unique key of
// DeviceAttestations. Survives secret resets on purpose — it identifies the device, not
// the identity. The distinct key name avoids colliding with UUID_KEY above, which holds
// the identity uuid and is rewritten by the secret set/reset paths.
export const DEVICE_UUID_KEY = 'wisaw_device_uuid_v4'

// Pre-rename storage key (the old per-device deviceIdString, a 64-hex string). Only the
// deviceUUID migration read below still looks at it; a carried-over value must pass the
// UUID-format check, otherwise it is discarded. Can be dropped in a later cleanup once
// every install has migrated.
export const LEGACY_DEVICE_ID_STRING_KEY = 'wisaw_device_id_string'

// Legacy key for the identity secret (decision 2026-12-10): nick+secret are human-held and
// are no longer persisted. The detach path still deletes this key so a pre-2026-12-10
// device that has the old persisted secret erases it when the identity is abandoned.
// The literal is the SecureStore key NAME, not a credential — no secret value is
// hardcoded anywhere (Codacy hard-coded-password false positive).
// codacy-bad-smell
export const SECRET_KEY = 'wisaw_secret'

// Launch device attestation (Apple App Attest / Google Play Integrity). The record key
// holds a plain { uuid, platform, keyId, attestedAt } marker in SecureStore — no secret
// material. The uuid field is load-bearing: attestOnce's skip check compares it, so a
// record never matches a different identity.
export const ATTESTATION_RECORD_KEY = 'wisaw_attestation_record'
export const ATTESTATION_KEY_ID_KEY = 'wisaw_attestation_key_id'

export const HOST = 'https://api.wisaw.com'
// export const HOST = "https://testapi.wisaw.com"

export const MAIN_COLOR = '#EA5E3D'
export const EMPHASIZED_COLOR = '#0000CD'
export const SECONDARY_COLOR = '#C0C0C0'
export const NAV_COLOR = '#f0f0f0'
export const BG_COLOR = '#ffffff'

// Modern header color scheme
export const HEADER_GRADIENT_START = '#ffffff'
export const HEADER_GRADIENT_END = '#f8f9fa'
export const HEADER_SHADOW_COLOR = 'rgba(0, 0, 0, 0.08)'
export const HEADER_BORDER_COLOR = 'rgba(0, 0, 0, 0.06)'
export const ACTIVE_SEGMENT_COLOR = '#EA5E3D'
export const INACTIVE_SEGMENT_COLOR = '#8E8E93'
export const SEGMENT_BACKGROUND_ACTIVE = 'rgba(234, 94, 61, 0.1)'
export const SEGMENT_BACKGROUND_INACTIVE = 'transparent'

export const FOOTER_COLOR = 'rgba(240,240,240,.9)'

// Wave role configuration
export const WAVE_ROLES = {
  owner: { label: 'Owner', color: MAIN_COLOR },
  facilitator: { label: 'Facilitator', color: '#8B5CF6' },
  contributor: { label: 'Contributor', color: '#6B7280' }
}

// Wave role configuration with icons (for WaveMembers, WaveDetail)
export const ROLE_CONFIG = {
  owner: { ...WAVE_ROLES.owner, icon: 'crown' },
  facilitator: { ...WAVE_ROLES.facilitator, icon: 'shield-account' },
  contributor: { ...WAVE_ROLES.contributor, icon: 'account' }
}

// Masonry grid layout config — unified feed (larger tiles, square aspect ratios, comments)
export const BOOKMARK_LAYOUT_CONFIG = {
  spacing: 8,
  baseHeight: 200,
  aspectRatioFallbacks: [1.0]
}

export const TEXT_COLOR = '#555f61'
// Deprecated: near-white on light surfaces and near-black-on-dark never both work.
// Use `theme.TEXT_PLACEHOLDER` from `getTheme(isDark)` instead — it is tuned per mode.
export const PLACEHOLDER_TEXT_COLOR = '#ececec'
export const UNFILLED_COLOR = 'rgba(200, 200, 200, 0.2)'
export const TRANSPARENT_BUTTON_COLOR = 'rgba(200, 200, 200, 0.8)'
export const TRANSPARENT_ICONS_COLOR = 'rgba(10,10,10,.5)'

// Build absolute URIs using Paths.document (new FileSystem API)
export const PENDING_UPLOADS_FOLDER = new FSDirectory(Paths.document, 'pendingUploads')
// export const IMAGE_CACHE_FOLDER = `${FileSystem.cacheDirectory}images/`
// these are not sensitive keys, just identifiers
export const PENDING_UPLOADS_KEY = 'PENDING_UPLOADS'

export const FRIENDSHIP_PREFIX = 'FRIENDSHIP-'

const authLink = setContext((_, { headers }) => {
  const token = API_KEY
  return {
    headers: {
      ...headers,
      'X-Api-Key': token
      // authorization: token,
    }
  }
})
// const authLinkRealTime = setContext((_, { headers }) => {
//   const token = API_KEY
//   return {
//     headers: {
//       ...headers,
//       host: 'obfhlh63bjhq7mmzi3kkhpbaym.appsync-api.us-east-1.amazonaws.com',
//       'X-Api-Key': API_KEY,
//       // authorization: token,
//     },
//   }
// })

// Attaches the device's stored deviceUUID (and rewrites the operation document to
// bind it) to the 30 gated mutations — see utils/gatedMutationLink.js. The getter
// is a function-scoped require: deviceAttestation.js imports consts.js at top
// level, and importing it here at top level would create a cycle.
const deviceUUIDLink = createDeviceUUIDLink(async () => {
  const { getStoredDeviceUUID } = require('./utils/deviceAttestation')
  return getStoredDeviceUUID()
})

const httpLink = new HttpLink({
  uri: API_URI
})

// const wsLink = new WebSocketLink({
//   uri: REALTIME_API_URI,
//   options: {
//     reconnect: true,
//     lazy: true,
//   },
// })

// const link = split(
//   ({ query }) => {
//     const { kind, operation } = getMainDefinition(query)
//     return (
//       kind === 'OperationDefinition'
//       && operation === 'subscription'
//     )
//   },
//   // wsLink,
//   authLinkRealTime.concat(wsLink),
//   authLink.concat(httpLink),
// )

export const gqlClient = new ApolloClient({
  // link,
  link: authLink.concat(deviceUUIDLink).concat(attestationRecoveryLink).concat(httpLink),
  cache: new InMemoryCache(),
  defaultOptions: {
    query: { fetchPolicy: 'no-cache' },
    watchQuery: { fetchPolicy: 'no-cache' },
    mutate: { fetchPolicy: 'no-cache' }
  }
})
// console.log({ API_URI }, { API_KEY })

export const makeSureDirectoryExists = async ({ directory }) => {
  // Ensure the target directory exists; works on native (documentDirectory is non-null)
  try {
    const dir = new FSDirectory(directory)
    if (!dir.exists) dir.create({ intermediates: true })
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn('makeSureDirectoryExists failed', e)
  }
}
