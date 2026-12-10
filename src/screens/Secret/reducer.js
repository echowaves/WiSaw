import { Platform } from 'react-native'

import { showSuccessToast, showErrorToast, showInfoToast } from '../../utils/showToast'

import { v4 as uuidv4 } from 'uuid'

import { gql } from '@apollo/client'

import * as SecureStore from 'expo-secure-store'

import * as CONST from '../../consts'

import { getStoredDeviceUUID } from '../../utils/deviceAttestation'

// Per-device backend revocation (WiSaw.cdk): when this device abandons its identity
// (register under a different uuid, or reset), it deletes only ITS OWN attestation row —
// keyed on (uuid, platform, deviceUUID) — so a stranger holding the public uuid can
// never revoke another device. Best-effort — a failed call logs and the local reset
// proceeds; the backend row for an abandoned identity is inert once the device moved on.
const REVOKE_DEVICE_ATTESTATION = gql`
  mutation revokeDeviceAttestation($uuid: String!, $platform: String!, $deviceUUID: String!) {
    revokeDeviceAttestation(uuid: $uuid, platform: $platform, deviceUUID: $deviceUUID)
  }
`

// Attestation gate for reset (plan-attestation-join-and-gated-reset): the server allows
// resetSecret only from a device holding a live DeviceAttestations row for that uuid.
// The gate is authoritative — a rejection or a non-true payload aborts the reset before
// ANY local mutation. It mutates nothing server-side; the local abandon (below) still
// revokes the old identity's row via revokeDeviceAttestation.
const RESET_SECRET = gql`
  mutation resetSecret($uuid: String!, $deviceUUID: String!, $platform: String!) {
    resetSecret(uuid: $uuid, deviceUUID: $deviceUUID, platform: $platform)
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

// Per-device: deletes only the row of the device presenting its own deviceUUID. If the
// deviceUUID was never persisted there is no row keyed on it — skipping the call keeps
// the mutation's required-argument contract honest.
export async function revokeAttestation (uuid) {
  if (typeof uuid !== 'string' || uuid === '') return
  const platform = currentPlatform()
  const deviceUUID = await getStoredDeviceUUID()
  if (!platform || !deviceUUID) return
  try {
    // The timer is cleared when the mutation settles, so a fast (normal) revoke
    // leaves no pending handle behind.
    let timer
    try {
      await Promise.race([
        CONST.gqlClient.mutate({
          mutation: REVOKE_DEVICE_ATTESTATION,
          variables: { uuid, platform, deviceUUID }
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

// Server-side reset gate (plan-attestation-join-and-gated-reset, decision OQ-1=b): only a
// device the backend can see as attested for this uuid may reset. Applies where attestation
// exists on this device — a supported platform and a stored deviceUUID; anything else (a
// simulator, or a deviceUUID never persisted) cannot hold a server row, so the reset
// proceeds locally unchanged. Throws on any server rejection or non-true payload; callers
// surface that as a toast with no local mutation.
async function assertResetAllowed (uuid) {
  if (typeof uuid !== 'string' || uuid === '') return
  const platform = currentPlatform()
  const deviceUUID = await getStoredDeviceUUID()
  if (!platform || !deviceUUID) {
    console.log('Reset gate skipped: this device cannot attest')
    return
  }
  const result = await CONST.gqlClient.mutate({
    mutation: RESET_SECRET,
    variables: { uuid, deviceUUID, platform }
  })
  if (result?.data?.resetSecret !== true) {
    throw new Error('Server did not authorize the secret reset for this device')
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
          mutation registerSecret($nickName: String!, $secret: String!, $uuid: String!, $deviceUUID: String) {
            registerSecret(nickName: $nickName, secret: $secret, uuid: $uuid, deviceUUID: $deviceUUID) {
              uuid
              nickName
            }
          }
        `,
        variables: {
          nickName,
          secret,
          uuid,
          // Join grant (plan-attestation-join-and-gated-reset): when this attach joins an
          // identity another device registered, the server writes a short-lived grant
          // binding this deviceUUID to the returned uuid — the next silent launch
          // attestation (null credentials) then passes the joining gate via the grant.
          // Optional server-side; a device without a stored deviceUUID sends null.
          deviceUUID: await getStoredDeviceUUID()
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
    // The secret is NOT persisted here (decision 2026-12-10): nick+secret remain
    // human-held and are typed by the user when moving an identity to a new device.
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
    // The rotated secret is NOT persisted (decision 2026-12-10): nick+secret remain
    // human-held. A rotation does NOT touch attestations: the attestation is keyed
    // on the per-device deviceUUID, not on nick+secret, and the same-uuid skip
    // check stays valid — no record clear here (that was the old model).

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
    let oldUuid = null
    try {
      oldUuid = await SecureStore.getItemAsync(CONST.UUID_KEY)
    } catch (error) {
      console.log('Could not read uuid for attestation revocation:', error?.message ?? error)
    }

    // Server-side attestation gate BEFORE any local mutation: a device the backend
    // cannot see as attested for this uuid may not reset. Throws on rejection or a
    // non-true payload — the catch below toasts and rethrows, every local key intact.
    await assertResetAllowed(oldUuid)

    // Revoke the abandoned identity's attestation on the backend BEFORE the
    // local uuid is gone — after this call the old uuid is no longer attested
    // server-side. Best-effort: a failed call logs and the local reset proceeds.
    // Accepted window (review E4): a kill landing between this revoke and the
    // local deletes below leaves the old uuid intact, and the next launch
    // re-attests it — inherent to client-initiated best-effort revocation.
    // Deleting the record first does not close the window (it only moves the
    // gap), and the re-attestation supersedes the revoked row either way.
    await revokeAttestation(oldUuid)

    await Promise.all([
      SecureStore.deleteItemAsync(CONST.UUID_KEY),
      SecureStore.deleteItemAsync(CONST.NICK_NAME_KEY),
      // The stored credentials belong to the abandoned identity — gone with it.
      SecureStore.deleteItemAsync(CONST.SECRET_KEY),
      // The record is bound to the old uuid; correctness comes from attestOnce's
      // uuid-bound skip check (a fresh uuid never matches the stored record),
      // and this delete keeps SecureStore clean for the new identity.
      // The deviceUUID and App Attest key id survive on purpose: both identify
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
