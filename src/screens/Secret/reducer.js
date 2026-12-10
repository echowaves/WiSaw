import { Platform } from 'react-native'

import { showSuccessToast, showErrorToast, showInfoToast } from '../../utils/showToast'

import { v4 as uuidv4 } from 'uuid'

import { gql } from '@apollo/client'

import * as SecureStore from 'expo-secure-store'

import * as CONST from '../../consts'

import { getStoredDeviceIdString } from '../../utils/deviceAttestation'

// Per-device backend revocation (WiSaw.cdk): when this device abandons its identity
// (register under a different uuid, or reset), it deletes only ITS OWN attestation row —
// keyed on (uuid, platform, deviceIdString) — so a stranger holding the public uuid can
// never revoke another device. Best-effort — a failed call logs and the local reset
// proceeds; the backend row for an abandoned identity is inert once the device moved on.
const REVOKE_DEVICE_ATTESTATION = gql`
  mutation revokeDeviceAttestation($uuid: String!, $platform: String!, $deviceIdString: String!) {
    revokeDeviceAttestation(uuid: $uuid, platform: $platform, deviceIdString: $deviceIdString)
  }
`

const currentPlatform = () => (Platform.OS === 'ios' || Platform.OS === 'android' ? Platform.OS : null)

// Best-effort local attestation-record clear: a leftover record must never fail
// an otherwise-successful secret operation. attestOnce's uuid-bound skip check
// keeps a surviving record harmless for a different uuid; clearing makes the
// set paths deterministic and keeps SecureStore clean.
async function clearAttestationRecord () {
  try {
    await SecureStore.deleteItemAsync(CONST.ATTESTATION_RECORD_KEY)
  } catch (error) {
    console.log('Attestation record clear failed:', error?.message ?? error)
  }
}

// A hung revocation must not stall the user-facing reset, so the call gets a
// generous timeout; a timeout is a caught failure and the local reset proceeds.
const REVOKE_TIMEOUT_MS = 10_000

// Per-device: deletes only the row of the device presenting its own deviceIdString. If the
// deviceIdString was never persisted there is no row keyed on it — skipping the call keeps
// the mutation's required-argument contract honest.
export async function revokeAttestation (uuid) {
  if (typeof uuid !== 'string' || uuid === '') return
  const platform = currentPlatform()
  const deviceIdString = await getStoredDeviceIdString()
  if (!platform || !deviceIdString) return
  try {
    // The timer is cleared when the mutation settles, so a fast (normal) revoke
    // leaves no pending handle behind.
    let timer
    try {
      await Promise.race([
        CONST.gqlClient.mutate({
          mutation: REVOKE_DEVICE_ATTESTATION,
          variables: { uuid, platform, deviceIdString }
        }),
        new Promise((_resolve, reject) => {
          timer = setTimeout(() => reject(new Error('revoke timeout')), REVOKE_TIMEOUT_MS)
        })
      ])
    } finally {
      clearTimeout(timer)
    }
  } catch (error) {
    console.log('Attestation revocation failed (local reset continues):', error?.message ?? error)
  }
}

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

    // A changed device uuid means the old identity is abandoned: best-effort
    // revoke so the backend does not keep attesting a uuid nobody uses (same
    // guarantee resetSecret gives). A same-uuid echo skips the revoke — the
    // next-launch re-attestation supersedes that row anyway.
    let previousUuid = null
    try {
      previousUuid = await SecureStore.getItemAsync(CONST.UUID_KEY)
    } catch (error) {
      console.log('Could not read uuid for attestation revocation:', error?.message ?? error)
    }
    if (previousUuid && previousUuid !== returnedSecret.uuid) {
      await revokeAttestation(previousUuid)
    }

    await Promise.all([storeUUID(returnedSecret.uuid), storeNickName(returnedSecret.nickName)])
    // Persist the secret beside the identity (decision 2026-12-09): launch-time
    // attestation attaches stored nickName+secret when joining an existing identity,
    // so this device self-heals through the joining gate on its next launch.
    await storeSecret(secret)
    // A secret attach is an identity change: drop any attestation recorded for a
    // previous identity (or a same-uuid echo) so the next launch re-attests.
    await clearAttestationRecord()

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
    // Persist the rotated secret so the stored credentials stay current for the
    // joining gate. A rotation does NOT touch attestations: the attestation is
    // keyed on the per-device deviceIdString, not on nick+secret, and the same-uuid
    // skip check stays valid — no record clear here (that was the old model).
    await storeSecret(secret)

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
    // Revoke the abandoned identity's attestation on the backend BEFORE the
    // local uuid is gone — after this call the old uuid is no longer attested
    // server-side. Best-effort: a failed call logs and the local reset proceeds.
    // Accepted window (review E4): a kill landing between this revoke and the
    // local deletes below leaves the old uuid intact, and the next launch
    // re-attests it — inherent to client-initiated best-effort revocation.
    // Deleting the record first does not close the window (it only moves the
    // gap), and the re-attestation supersedes the revoked row either way.
    let oldUuid = null
    try {
      oldUuid = await SecureStore.getItemAsync(CONST.UUID_KEY)
    } catch (error) {
      console.log('Could not read uuid for attestation revocation:', error?.message ?? error)
    }
    await revokeAttestation(oldUuid)

    await Promise.all([
      SecureStore.deleteItemAsync(CONST.UUID_KEY),
      SecureStore.deleteItemAsync(CONST.NICK_NAME_KEY),
      // The stored credentials belong to the abandoned identity — gone with it.
      SecureStore.deleteItemAsync(CONST.SECRET_KEY),
      // The record is bound to the old uuid; correctness comes from attestOnce's
      // uuid-bound skip check (a fresh uuid never matches the stored record),
      // and this delete keeps SecureStore clean for the new identity.
      // The deviceIdString and App Attest key id survive on purpose: both identify
      // the DEVICE, not the identity — the re-attestation reuses them under the
      // fresh uuid (the server row's uuid attribute is updated in place).
      SecureStore.deleteItemAsync(CONST.ATTESTATION_RECORD_KEY)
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

// The secret is the only credential that identifies this device's identity across
// devices; it lives in SecureStore (Keychain/Keystore) beside the uuid/nickName.
const storeSecret = async (secret) => {
  try {
    await SecureStore.setItemAsync(CONST.SECRET_KEY, secret)
  } catch (err15) {
    console.error('secret', { err15 })
    // A persist failure must not fail the register/update itself — the identity is
    // stored server-side; only the local self-healing credentials would be missing.
    showErrorToast('Secret stored, but not kept on this device', { text2: 'Re-enter it after a reinstall to restore this identity here' })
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
