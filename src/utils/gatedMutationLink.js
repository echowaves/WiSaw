// Central ApolloLink that attaches the device's SecureStore-held deviceUUID to
// every gated mutation the app issues (epic-app-attaches-proofs, story 1).
//
// Wire constraint (review loopback 1): AppSync binds only variables the operation
// document declares and the selection set passes, and the backend gate reads
// event.arguments.deviceUUID — so rewriting operation.variables alone is invisible
// to the server. The link therefore ALSO rewrites the parsed document: injects a
// `$deviceUUID: String` variable definition on the single mutation
// OperationDefinition and binds `deviceUUID: $deviceUUID` on its one root field.
//
// MUST NOT import consts.js at top level: deviceAttestation.js imports consts.js,
// and consts.js imports this module — consts supplies the stored-UUID getter as a
// function-scoped lazy require to break the cycle.

import { ApolloLink } from '@apollo/client'
import { Observable } from '@apollo/client/utilities'

export const ATTESTATION_REQUIRED_ERROR = 'Device attestation required'

const DEVICE_UUID_VAR = 'deviceUUID'

// The 30 gated mutation names — 1:1 against the `type Mutation` block of
// ../WiSaw.cdk/graphql/schema.graphql (36 mutations minus the 6 exempt below).
// If the backend gate changes its list, this is the ONLY app-side place to update.
// Exempt (never attached here, per story boundaries): revokeDeviceAttestation,
// getAttestationChallenge, recordDeviceAttestation, _notifyPhotoUploadComplete,
// registerSecret, verifyIdentity.
export const GATED_MUTATION_NAMES = new Set([
  'createContactForm',
  'createAbuseReport',
  'createPhoto',
  'watchPhoto',
  'unwatchPhoto',
  'deletePhoto',
  'createComment',
  'deleteComment',
  'updateSecret',
  'resetSecret',
  'createFriendship',
  'acceptFriendshipRequest',
  'deleteFriendship',
  'deleteWave',
  'createWave',
  'updateWave',
  'removePhotoFromWave',
  'autoGroupPhotosIntoWaves',
  'addPhotoToWave',
  'mergeWaves',
  'createWaveInvite',
  'revokeWaveInvite',
  'joinWaveByInvite',
  'joinOpenWave',
  'assignFacilitator',
  'removeFacilitator',
  'removeUserFromWave',
  'reportWavePhoto',
  'dismissWaveReport',
  'banUserFromWave'
])

// INV-3: recognizes the gate's rejection on a rejected mutate under either API
// generation — Apollo Client 4's CombinedGraphQLErrors carries per-error list on
// `errors`; the plan's original v3 ApolloError shape used `graphQLErrors`. The
// aggregated message is checked as a third carrier.
export function isAttestationRequiredError (error) {
  if (!error) return false
  const carriers = [error.errors, error.graphQLErrors]
  if (
    carriers.some((list) => (
      Array.isArray(list) &&
      list.some((e) => e?.message === ATTESTATION_REQUIRED_ERROR)
    ))
  ) {
    return true
  }
  return typeof error.message === 'string' && error.message.includes(ATTESTATION_REQUIRED_ERROR)
}

const declaresDeviceUUIDVar = (operationDefinition) => (
  (operationDefinition.variableDefinitions ?? []).some(
    (definition) => definition.variable?.name?.value === DEVICE_UUID_VAR
  )
)

// The expected shape: exactly one top-level selection, a plain field (the mutation
// root) that does not already bind deviceUUID. Anything else is left untouched.
const rootFieldQualifiesForBinding = (operationDefinition) => {
  const selections = operationDefinition.selectionSet?.selections ?? []
  if (selections.length !== 1 || selections[0].kind !== 'Field') return false
  return !(selections[0].arguments ?? []).some((arg) => arg.name?.value === DEVICE_UUID_VAR)
}

// Returns the single gated mutation OperationDefinition, or null when the document
// is not exactly one NAMED mutation whose name is in the gated set (queries,
// subscriptions, anonymous ops, multi-root docs, and exempt mutations all null).
const getGatedOperationDefinition = (query) => {
  const definitions = query?.definitions ?? []
  if (definitions.length !== 1) return null
  const definition = definitions[0]
  if (definition.kind !== 'OperationDefinition' || definition.operation !== 'mutation') return null
  const name = definition.name?.value
  if (!name || !GATED_MUTATION_NAMES.has(name)) return null
  return definition
}

const makeVariableNode = () => ({
  kind: 'Variable',
  name: { kind: 'Name', value: DEVICE_UUID_VAR }
})

const makeVariableDefinition = () => ({
  kind: 'VariableDefinition',
  variable: makeVariableNode(),
  type: { kind: 'NamedType', name: { kind: 'Name', value: 'String' } }
})

const makeBoundArgument = () => ({
  kind: 'Argument',
  name: { kind: 'Name', value: DEVICE_UUID_VAR },
  value: makeVariableNode()
})

// In-place (idempotent) document rewrite: declare `$deviceUUID: String` on the
// OperationDefinition and bind `deviceUUID: $deviceUUID` on the mutation root
// field, so the serialized operation carries the proof server-side. Documents
// that already declare the variable or do not match the single-mutation shape
// are left untouched.
const attachProofToDocument = (query) => {
  const definition = getGatedOperationDefinition(query)
  if (!definition) return
  if (declaresDeviceUUIDVar(definition)) return
  if (!rootFieldQualifiesForBinding(definition)) return
  if (!Array.isArray(definition.variableDefinitions)) definition.variableDefinitions = []
  definition.variableDefinitions.push(makeVariableDefinition())
  definition.selectionSet.selections[0].arguments = [
    ...(definition.selectionSet.selections[0].arguments ?? []),
    makeBoundArgument()
  ]
}

const readStoredDeviceUUID = async (getStoredDeviceUUID) => {
  try {
    return await getStoredDeviceUUID()
  } catch (error) {
    // E02-REQ-06: a getter failure is treated as "no UUID" — the request is
    // issued unattached and the server's own rejection propagates. Logged so a
    // permanently broken getter (e.g. a bad require path) is not field-silent.
    console.error('Stored deviceUUID getter failed:', error)
    return null
  }
}

// Awaits the getter and, for named gated mutations with a stored UUID, rewrites
// operation.query and merges deviceUUID into operation.variables when absent
// (never overwrites an existing value). Everything else passes through untouched.
const prepareOperation = async (getStoredDeviceUUID, operation) => {
  if (!getGatedOperationDefinition(operation.query)) return operation
  const deviceUUID = await readStoredDeviceUUID(getStoredDeviceUUID)
  if (typeof deviceUUID !== 'string' || deviceUUID === '') return operation
  if (!operation.variables) operation.variables = {}
  if (!('deviceUUID' in operation.variables)) operation.variables.deviceUUID = deviceUUID
  attachProofToDocument(operation.query)
  return operation
}

// Custom link (setContext cannot touch variables): awaits the getter, then
// forwards. Terminal link errors propagate untouched via subscriber.error —
// the gate rejection is never swallowed (INV-3).
export const createDeviceUUIDLink = (getStoredDeviceUUID) => (
  new ApolloLink((operation, forward) => new Observable((subscriber) => {
    let innerSubscription = null
    let cancelled = false
    prepareOperation(getStoredDeviceUUID, operation)
      .then((preparedOperation) => {
        if (cancelled) return
        innerSubscription = forward(preparedOperation).subscribe({
          next: (value) => subscriber.next(value),
          error: (error) => subscriber.error(error),
          complete: () => subscriber.complete()
        })
      })
      .catch((error) => {
        subscriber.error(error)
      })
    return () => {
      cancelled = true
      if (innerSubscription) innerSubscription.unsubscribe()
    }
  }))
)
