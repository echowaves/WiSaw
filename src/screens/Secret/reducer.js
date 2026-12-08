import { showSuccessToast, showErrorToast, showInfoToast } from '../../utils/showToast'

import { v4 as uuidv4 } from 'uuid'

import { gql } from '@apollo/client'

import * as SecureStore from 'expo-secure-store'

import * as CONST from '../../consts'

// Additive backend revocation (WiSaw.cdk): a secret set/reset invalidates the
// device attestation for the identity being (re)bound or abandoned. Best-effort —
// a failed call logs and the local reset proceeds; the backend row for an
// abandoned uuid is inert once the identity is gone.
const REVOKE_DEVICE_ATTESTATION = gql`
  mutation revokeDeviceAttestation($uuid: String!) {
    revokeDeviceAttestation(uuid: $uuid)
  }
`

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

export async function revokeAttestation (uuid) {
  if (typeof uuid !== 'string' || uuid === '') return
  try {
    // The timer is cleared when the mutation settles, so a fast (normal) revoke
    // leaves no pending handle behind.
    let timer
    try {
      await Promise.race([
        CONST.gqlClient.mutate({
          mutation: REVOKE_DEVICE_ATTESTATION,
          variables: { uuid }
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
    // A secret rotation is an identity change under the same uuid: the skip
    // check would otherwise keep the attestation minted under the old secret,
    // so the record is cleared here just like on reset.
    await clearAttestationRecord()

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
      // The record is bound to the old uuid; correctness comes from attestOnce's
      // uuid-bound skip check (a fresh uuid never matches the stored record),
      // and this delete keeps SecureStore clean for the new identity.
      // The App Attest key id survives on purpose: the enclave key outlives the
      // identity and is reused by the re-attestation.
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
