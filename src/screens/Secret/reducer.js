import { showSuccessToast, showErrorToast, showInfoToast } from '../../utils/showToast'

import { v4 as uuidv4 } from 'uuid'

import { gql } from '@apollo/client'

import * as SecureStore from 'expo-secure-store'

import * as CONST from '../../consts'
import * as DEVICE from '../../utils/deviceCredential'

// export const initialState = {
//   uuid: null,
//   nickName: '',
// }

// export default function reducer(state = initialState, action) {
//   switch (action.type) {
//     case ACTION_TYPES.INIT_UUID:
//       return {
//         ...state,
//         uuid: action.uuid,
//       }
//     case ACTION_TYPES.REGISTER_SECRET:
//       return {
//         ...state,
//         nickName: action.nickName,
//         uuid: action.uuid,
//       }
//     case ACTION_TYPES.RESET_STATE:
//       return {
//         ...state,
//         nickName: null,
//         uuid: action.uuid,
//       }
//     default:
//       return state
//    }
// }

export async function registerSecret ({ secret, topOffset, nickName, uuid }) {
  // console.log({ nickName })

  try {
    const returnedSecret = (
      await CONST.gqlClient.mutate({
        mutation: gql`
          mutation registerSecret($nickName: String!, $secret: String!, $uuid: String!) {
            registerSecret(nickName: $nickName, secret: $secret, uuid: $uuid) {
              uuid
              nickName
            }
          }
        `,
        variables: {
          nickName,
          secret,
          uuid
        }
      })
    ).data.registerSecret

    // console.log({ returnedSecret })
    // console.log(returnedSecret.uuid)
    // console.log(returnedSecret.nickName)

    await Promise.all([storeUUID(returnedSecret.uuid), storeNickName(returnedSecret.nickName)])

    showSuccessToast('Secret attached to this device.', { topOffset })

    return returnedSecret
  } catch (err9) {
    console.log({ err9 })
    showErrorToast('Unable to store Secret', { text2: err9.toString(), topOffset })
    throw err9
  }
}

export async function updateSecret ({ nickName, oldSecret, secret, uuid, topOffset }) {
  try {
    const updatedSecret = (
      await CONST.gqlClient.mutate({
        mutation: gql`
          mutation updateSecret(
            $nickName: String!
            $secret: String!
            $newSecret: String!
            $uuid: String!
          ) {
            updateSecret(nickName: $nickName, secret: $secret, newSecret: $newSecret, uuid: $uuid) {
              uuid
              nickName
            }
          }
        `,
        variables: {
          nickName,
          secret: oldSecret,
          newSecret: secret,
          uuid
        }
      })
    ).data.updateSecret

    await Promise.all([storeUUID(updatedSecret.uuid), storeNickName(updatedSecret.nickName)])

    showSuccessToast('Secret updated.', { topOffset })

    return updatedSecret
  } catch (err10) {
    console.error({ err10 })
    showErrorToast('Unable to update Secret', { text2: err10.toString(), topOffset })
    throw err10
  }
}

export async function resetSecret ({ topOffset }) {
  // console.log({ nickName })
  try {
    await Promise.all([
      SecureStore.deleteItemAsync(CONST.UUID_KEY),
      SecureStore.deleteItemAsync(CONST.NICK_NAME_KEY),
      // A new uuid means the backend must re-learn the device secret for the
      // fresh identity — the registration flag tracks the old uuid registration.
      SecureStore.deleteItemAsync(CONST.DEVICE_SECRET_REGISTERED_KEY)
    ])
    const uuid = await getUUID()
    await storeUUID(uuid)
  } catch (err11) {
    console.error({ err11 })

    // console.log({ err })
    showErrorToast('Unable to reset Secret', { text2: err11.toString(), topOffset })
    throw err11
  }
}

const storeUUID = async (uuid) => {
  try {
    await SecureStore.setItemAsync(CONST.UUID_KEY, uuid)
  } catch (err12) {
    console.error({ err12 })

    showErrorToast('Unable to store UUID', { text2: err12.toString() })
    throw err12
  }
}

export async function getUUID () {
  let uuid
  try {
    uuid = await SecureStore.getItemAsync(CONST.UUID_KEY)
  } catch (err13) {
    console.error('uuid', { err13 })
    // Show toast for UUID loading error (but don't throw to prevent app hang)
    showErrorToast('Storage Access Issue', { text2: 'Unable to load device ID, generating new one', err: err13, visibilityTime: 3000 })
    uuid = null
  }
  if (uuid === null) {
    // no uuid in the store, generate a new one and store

    if (uuid === '' || uuid === null) {
      uuid = uuidv4()
      try {
        await storeUUID(uuid)
      } catch (storeError) {
        console.error('Error storing UUID:', storeError)
        // Return the generated UUID anyway, don't block app startup
        showErrorToast('Storage Warning', { text2: 'Device ID generated but may not persist', err: storeError, visibilityTime: 4000 })
      }
    }
  }
  return uuid
}

// Device-bound capture credential: the 32-byte per-device secret behind the
// capture-time HMAC signature. Minted here (never inside the upload step) and
// stored beside the device uuid. Misses surface to the caller as toasts —
// a failed ensure must not be swallowed silently.
export async function ensureDeviceCredential () {
  try {
    return await DEVICE.ensureDeviceSecret()
  } catch (err) {
    console.error('ensureDeviceCredential failed', err)
    showErrorToast('Device Credential Error', {
      text2: 'Unable to prepare the device credential. Photos will not upload until it is restored.',
      err,
      visibilityTime: 4000
    })
    throw err
  }
}

const storeNickName = async (nickName) => {
  try {
    await SecureStore.setItemAsync(CONST.NICK_NAME_KEY, nickName)
  } catch (err14) {
    console.error('nick name', { err14 })

    showErrorToast('Unable to store NickName', { text2: err14.toString() })
    throw err14
  }
}

export async function getStoredNickName () {
  try {
    const nickName = await SecureStore.getItemAsync(CONST.NICK_NAME_KEY)
    return nickName || ''
  } catch (err15) {
    console.error('nick bname', { err15 })
    showErrorToast('Nickname Loading Error', { text2: 'Unable to load saved nickname', err: err15, visibilityTime: 3000 })
  }
  return ''
}
