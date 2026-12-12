import { showSuccessToast, showErrorToast } from '../../utils/showToast'

import { v4 as uuidv4 } from 'uuid'

import { gql } from '@apollo/client'

import * as SecureStore from 'expo-secure-store'

import * as CONST from '../../consts'

import { getStoredDeviceUUID, clearStoredRecord, getAttestationContext, attestAtLaunch } from '../../utils/deviceAttestation'

// Immediate re-attestation hook (plan-immediate-reattestation-after-secret-ops,
// decision 2026-12-10): after a SUCCESSFUL secret op the silent launch flow re-runs
// for the resulting identity in the same session instead of waiting for the next
// launch. Fire-and-forget: attestAtLaunch never throws, never toasts, and its
// in-flight dedup shares one run with a concurrent launch retry (IMM-6); the catch
// keeps the contract fail-soft even if it ever did reject (IMM-1..3).
//
// presented (plan-attestation-nick-carrying): { nickName, secret } — the attach flow
// only. The values are the user's just-typed credentials, in memory for this call
// alone; nothing is persisted. Other callers pass nothing: attestation then carries
// the stored nick automatically (or none, for a fresh anonymous identity).
function reattestNow (uuid, presented = null) {
  attestAtLaunch(uuid, presented).catch(() => {})
}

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

// Forgotten-secret RESET (plan-reset-secret-with-secret-param): the OLD secret is
// neither required nor accepted — a live DeviceAttestations row for (uuid,
// deviceUUIDHash) IS the authorization. nickName must match the row's registered
// nick (case-insensitive, no rename semantics); on success the server replaced the
// secret with SHA-256(newSecret) and returns true. The new secret exists ONLY as
// that server-side hash — nothing about it (or any row) comes back to the client.
const RESET_SECRET = gql`
  mutation resetSecret($uuid: String!, $nickName: String!, $deviceUUID: String!, $platform: String!, $newSecret: String!) {
    resetSecret(uuid: $uuid, nickName: $nickName, deviceUUID: $deviceUUID, platform: $platform, newSecret: $newSecret)
  }
`

// Pre-attestation identity re-verification (plan-verify-identity-migration, WiSaw.cdk
// incident 2026-12-11): identities registered before launch attestation existed can never
// pass the joining gate's case 2 with null credentials. This mutation lets the device prove
// it carries the identity by presenting the registered nick+secret; the server vouches the
// device with a short-lived join grant, and the silent launch attestation passes from then
// on. No platform arg: the grant binds through the deviceUUID hash only. Nothing about the
// secret is stored, rotated, or returned — Boolean! is the whole response.
const VERIFY_IDENTITY = gql`
  mutation VerifyIdentity($uuid: String!, $nickName: String!, $secret: String!, $deviceUUID: String!) {
    verifyIdentity(uuid: $uuid, nickName: $nickName, secret: $secret, deviceUUID: $deviceUUID)
  }
`

// A hung revocation must not stall the user-facing reset, so the call gets a
// generous timeout; a timeout is a caught failure and the local reset proceeds.
const REVOKE_TIMEOUT_MS = 10_000

// Per-device: deletes only the row of the device presenting its own deviceUUID. If the
// deviceUUID was never persisted (getAttestationContext returns null) there is no row
// keyed on it — skipping the call keeps the mutation's required-argument contract honest.
export async function revokeAttestation (uuid) {
  if (typeof uuid !== 'string' || uuid === '') return
  const context = await getAttestationContext()
  if (!context) return
  try {
    // The timer is cleared when the mutation settles, so a fast (normal) revoke
    // leaves no pending handle behind.
    let timer
    try {
      await Promise.race([
        CONST.gqlClient.mutate({
          mutation: REVOKE_DEVICE_ATTESTATION,
          variables: { uuid, platform: context.platform, deviceUUID: context.deviceUUID }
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
    const previousUuid = await readStoredUuid()
    if (previousUuid && previousUuid !== returnedSecret.uuid) {
      await revokeAttestation(previousUuid)
    }

    await Promise.all([storeUUID(returnedSecret.uuid), storeNickName(returnedSecret.nickName)])
    // The secret is NOT persisted here (decision 2026-12-10): nick+secret remain
    // human-held and are typed by the user when moving an identity to a new device.
    // A secret attach is an identity change: drop any attestation recorded for a
    // previous identity (or a same-uuid echo) so the fresh issuance below (or the
    // next launch) is never skipped by the stale record.
    await clearStoredRecord()

    // IMM-1: re-run the silent attestation for the returned uuid now — a joining
    // device holds only the short-lived grant until then (fail-soft; next launch
    // retries if this fails). The attach flow presents the typed nick+secret
    // (contract: uuid + nickName + secret + deviceUUID during attach) — in memory
    // for this call only; the secret is never persisted (decision 2026-12-10).
    reattestNow(returnedSecret.uuid, { nickName, secret })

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

// Best-effort read of the stored identity uuid: a read failure must never fail
// the caller — it just means no abandonment is detected.
async function readStoredUuid () {
  try {
    return await SecureStore.getItemAsync(CONST.UUID_KEY)
  } catch (error) {
    console.log('Could not read uuid for attestation revocation:', error?.message ?? error)
    return null
  }
}

// Forgotten-secret reset (plan-reset-secret-with-secret-param): the server authorizes
// by the device's live attestation — no old secret anywhere in this flow. On success
// the device KEEPS its identity (uuid, nick) and the server row survives; the local
// record is cleared and a fresh attestation is issued immediately (IMM-2,
// decision 2026-12-10). The mutation returns Boolean! — the new secret is never
// sent back, only stored server-side as a hash (decision renegotiated 2026-12-10).
export async function resetSecret ({ uuid, nickName, secret, topOffset }) {
  try {
    const context = await getAttestationContext()
    if (!context) {
      // The mutation requires deviceUUID + platform — nothing on this device can
      // satisfy the server's attestation gate; it would reject anyway.
      throw new Error('This device cannot attest — secret reset is not available here')
    }

    const authorized = (
      await CONST.gqlClient.mutate({
        mutation: RESET_SECRET,
        variables: {
          uuid,
          nickName,
          deviceUUID: context.deviceUUID,
          platform: context.platform,
          newSecret: secret
        }
      })
    ).data.resetSecret

    // Boolean! contract: a true payload is the only sign the gate passed and the
    // secret was replaced — abort BEFORE any local mutation otherwise.
    if (authorized !== true) {
      throw new Error('Server did not authorize the secret reset for this device')
    }

    // Identity persists: the stored nick stays authoritative (the server matched
    // it case-insensitively); re-pin both keys (no local abandon, no revoke — the
    // attestation row is kept by design; the authorization was already spent).
    // The new secret is NOT persisted (decision 2026-12-10): nick+secret remain
    // human-held.
    await Promise.all([storeUUID(uuid), storeNickName(nickName)])

    // IMM-2 (decision 2026-12-10 supersedes decision 4's keep-unchanged posture):
    // clear the record UNCONDITIONALLY before re-attesting — a surviving record
    // pins the old proof, and the uuid-bound skip check would make the fresh
    // issuance below a no-op when the record's uuid already matches (fail-soft;
    // next launch retries if this fails).
    await clearStoredRecord()
    reattestNow(uuid)

    showSuccessToast('Secret reset.', { topOffset })

    return { uuid, nickName }
  } catch (err11) {
    console.error({ err11 })

    showErrorToast('Unable to reset Secret', { text2: err11.toString(), topOffset })
    throw err11
  }
}

// Pre-attestation identity re-verification (plan-verify-identity-migration): the device
// proves it carries the identity with the registered nick+secret; the server vouches it
// with a short-lived join grant. On success the identity is UNCHANGED locally (uuid + nick
// persist, nothing new is stored — nick+secret remain human-held), the local attestation
// record is cleared, and the silent flow re-runs immediately so the fresh grant is
// consumed in this session (deterministic re-attestation, IMM-2 rationale).
export async function verifyIdentity ({ uuid, nickName, secret, topOffset }) {
  try {
    const context = await getAttestationContext()
    if (!context) {
      // The mutation requires the device's deviceUUID to vouch — a simulator or a
      // device whose deviceUUID was never persisted could never attest anyway.
      throw new Error('This device cannot attest — identity re-verification is not available here')
    }

    const verified = (
      await CONST.gqlClient.mutate({
        mutation: VERIFY_IDENTITY,
        variables: {
          uuid,
          nickName,
          secret,
          deviceUUID: context.deviceUUID
        }
      })
    ).data.verifyIdentity

    // Boolean! contract: a true payload is the only sign the credentials matched and
    // the grant was written — touch nothing locally otherwise.
    if (verified !== true) {
      throw new Error('Server did not verify this identity for this device')
    }

    // Clear the record UNCONDITIONALLY before re-attesting: a surviving record
    // pins the old proof and its uuid-bound skip check would make the fresh
    // issuance a no-op (fail-soft; next launch retries if this fails).
    await clearStoredRecord()
    reattestNow(uuid)

    showSuccessToast('Identity verified.', { topOffset })

    return { uuid, nickName }
  } catch (err12) {
    console.error({ err12 })

    showErrorToast('Unable to verify identity', { text2: err12.toString(), topOffset })
    throw err12
  }
}

// Detach (was the old resetSecret, 2026-12-10): local identity abandon. The server
// gate is dropped (decision 2026-12-10) — only the best-effort per-device revoke
// remains; a failed call logs and the local detach proceeds.
export async function detachIdentity ({ topOffset }) {
  try {
    const oldUuid = await readStoredUuid()

    // Revoke the abandoned identity's attestation on the backend BEFORE the
    // local uuid is gone — best-effort: a failed call logs and the local detach
    // proceeds. Accepted window: a kill landing between this revoke and the local
    // deletes leaves the old uuid intact, and the next launch re-attests it —
    // inherent to client-initiated best-effort revocation.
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

    // IMM-3: re-run the silent attestation under the freshly minted identity now
    // (the record was already deleted above; fail-soft, next launch retries).
    reattestNow(uuid)
  } catch (err11) {
    console.error({ err11 })

    showErrorToast('Unable to detach identity', { text2: err11.toString(), topOffset })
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
