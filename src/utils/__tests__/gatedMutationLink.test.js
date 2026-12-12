/* eslint-env jest */

// Central deviceUUID attachment link (epic-app-attaches-proofs story 1). These
// tests run the REAL ApolloClient link chain against a document-capturing
// terminal link and assert the SERIALIZED WIRE SHAPE: the printed operation
// declares `$deviceUUID: String` and binds `deviceUUID: $deviceUUID` on the
// mutation root field, not just the client-side variables map (review loopback 1
// — pass 1 stubbed the client and missed the wire gap). Streams are built from
// the `Observable` re-exported by `@apollo/client/utilities`; rxjs is NOT a
// declared dependency and must never be required directly here.

import { ApolloClient, ApolloLink, gql, InMemoryCache } from '@apollo/client'
import { Observable } from '@apollo/client/utilities'
import { GraphQLError, print } from 'graphql'

import {
  ATTESTATION_REQUIRED_ERROR,
  GATED_MUTATION_NAMES,
  createDeviceUUIDLink,
  isAttestationRequiredError
} from '../gatedMutationLink'

const STORED_DEVICE_UUID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'

const createPhotoDoc = gql`
  mutation createPhoto($photoId: String!, $uuid: String!) {
    createPhoto(photoId: $photoId, uuid: $uuid) {
      id
    }
  }
`

const registerSecretDoc = gql`
  mutation registerSecret($uuid: String!, $nickName: String!) {
    registerSecret(uuid: $uuid, nickName: $nickName) {
      uuid
    }
  }
`

const getPhotoDoc = gql`
  query getPhotoById($photoId: String!) {
    getPhotoById(photoId: $photoId) {
      id
    }
  }
`

const makeClient = (getter, terminalImpl) => {
  const captured = []
  const terminal = new ApolloLink((operation) => new Observable((subscriber) => {
    captured.push({ query: operation.query, variables: operation.variables })
    terminalImpl({ subscriber, operation, captured })
  }))
  const client = new ApolloClient({
    link: createDeviceUUIDLink(getter).concat(terminal),
    cache: new InMemoryCache(),
    defaultOptions: { mutate: { fetchPolicy: 'no-cache' } }
  })
  return { client, captured }
}

// ApolloClient itself injects `__typename` into every outgoing document (a
// pre-existing transform of the client, not of the link under test). Strip those
// so "the link left the document untouched" can be asserted as equality against
// the call site's original document.
const printedWithoutTypename = (document) => print(document)
  .split('\n')
  .filter((line) => line.trim() !== '__typename')
  .join('\n')

const succeed = ({ subscriber }) => {
  subscriber.next({ data: { createPhoto: { id: 'photo-1' } } })
  subscriber.complete()
}

describe('createDeviceUUIDLink', () => {
  test('E02-REQ-01: gated mutation carries deviceUUID AND the printed document declares+binds it', async () => {
    const getter = jest.fn(async () => STORED_DEVICE_UUID)
    const { client, captured } = makeClient(getter, succeed)

    await client.mutate({ mutation: createPhotoDoc, variables: { photoId: 'p-1', uuid: 'u-1' } })

    expect(getter).toHaveBeenCalled()
    expect(captured).toHaveLength(1)
    // variables map carries the stored proof
    expect(captured[0].variables).toMatchObject({ photoId: 'p-1', uuid: 'u-1', deviceUUID: STORED_DEVICE_UUID })
    // wire shape: the OperationDefinition declares the variable...
    const printed = print(captured[0].query)
    expect(printed).toContain('$deviceUUID: String')
    // ...and the mutation root field binds it — this is what reaches the
    // backend gate's event.arguments (AppSync binds declared+bound variables only)
    expect(printed).toMatch(/createPhoto\([^)]*deviceUUID: \$deviceUUID/)
  })

  test('E02-REQ-02: exempt mutation and query pass through byte-identical', async () => {
    const getter = jest.fn(async () => STORED_DEVICE_UUID)
    const { client, captured } = makeClient(getter, succeed)

    await client.mutate({ mutation: registerSecretDoc, variables: { uuid: 'u-1', nickName: 'nick' } })
    await client.query({ query: getPhotoDoc, variables: { photoId: 'p-1' } })

    expect(captured).toHaveLength(2)
    for (const entry of captured) {
      expect(Object.prototype.hasOwnProperty.call(entry.variables, 'deviceUUID')).toBe(false)
    }
    expect(printedWithoutTypename(captured[0].query)).toBe(print(registerSecretDoc))
    expect(print(captured[0].query)).not.toContain('deviceUUID')
    expect(captured[0].variables).toEqual({ uuid: 'u-1', nickName: 'nick' })
    expect(printedWithoutTypename(captured[1].query)).toBe(print(getPhotoDoc))
    expect(print(captured[1].query)).not.toContain('deviceUUID')
    expect(captured[1].variables).toEqual({ photoId: 'p-1' })
    expect(getter).not.toHaveBeenCalled()
  })

  test('INV-3: gate rejection reaches the caller as a recognizable rejected mutate', async () => {
    const getter = jest.fn(async () => STORED_DEVICE_UUID)
    const { client } = makeClient(getter, ({ subscriber }) => {
      subscriber.next({ errors: [new GraphQLError(ATTESTATION_REQUIRED_ERROR)] })
      subscriber.complete()
    })

    let caught = null
    try {
      await client.mutate({ mutation: createPhotoDoc, variables: { photoId: 'p-1', uuid: 'u-1' } })
    } catch (error) {
      caught = error
    }
    expect(caught).toBeTruthy()
    // Apollo Client 4 rejection shape: per-error list on `errors`
    expect(caught.errors.map((e) => e.message)).toContain(ATTESTATION_REQUIRED_ERROR)
    expect(isAttestationRequiredError(caught)).toBe(true)
  })

  test('E02-REQ-06: getter failure or null degrades to an unattached request without crash', async () => {
    const { client, captured } = makeClient(async () => {
      throw new Error('SecureStore unreadable')
    }, succeed)

    const result = await client.mutate({
      mutation: createPhotoDoc,
      variables: { photoId: 'p-1', uuid: 'u-1' }
    })
    expect(result.data).toEqual({ createPhoto: { id: 'photo-1' } })
    expect(captured[0].variables).toEqual({ photoId: 'p-1', uuid: 'u-1' })
    expect(printedWithoutTypename(captured[0].query)).toBe(print(createPhotoDoc))

    const { client: nullClient, captured: nullCaptured } = makeClient(async () => null, succeed)
    await nullClient.mutate({ mutation: createPhotoDoc, variables: { photoId: 'p-1', uuid: 'u-1' } })
    expect(nullCaptured[0].variables).toEqual({ photoId: 'p-1', uuid: 'u-1' })
    expect(printedWithoutTypename(nullCaptured[0].query)).toBe(print(createPhotoDoc))
  })

  test('anonymous mutation operation is left unattached', async () => {
    const getter = jest.fn(async () => STORED_DEVICE_UUID)
    const { client, captured } = makeClient(getter, succeed)
    const anonymousDoc = gql`
      mutation {
        createPhoto(photoId: "p-1") {
          id
        }
      }
    `

    await client.mutate({ mutation: anonymousDoc })

    expect(captured).toHaveLength(1)
    expect(Object.prototype.hasOwnProperty.call(captured[0].variables ?? {}, 'deviceUUID')).toBe(false)
    expect(printedWithoutTypename(captured[0].query)).toBe(print(anonymousDoc))
  })

  test('never overwrites a deviceUUID already present in variables', async () => {
    const getter = jest.fn(async () => STORED_DEVICE_UUID)
    const { client, captured } = makeClient(getter, succeed)

    await client.mutate({
      mutation: createPhotoDoc,
      variables: { photoId: 'p-1', uuid: 'u-1', deviceUUID: 'caller-provided' }
    })

    expect(captured[0].variables.deviceUUID).toBe('caller-provided')
  })

  test('idempotence: a document that already declares+binds $deviceUUID is not double-patched', async () => {
    const getter = jest.fn(async () => STORED_DEVICE_UUID)
    const { client, captured } = makeClient(getter, succeed)
    const alreadyBoundDoc = gql`
      mutation createPhoto($photoId: String!, $deviceUUID: String) {
        createPhoto(photoId: $photoId, deviceUUID: $deviceUUID) {
          id
        }
      }
    `

    await client.mutate({ mutation: alreadyBoundDoc, variables: { photoId: 'p-1' } })

    const printed = print(captured[0].query)
    expect(printed.match(/\$deviceUUID: String/g)).toHaveLength(1)
    expect(printed.match(/deviceUUID: \$deviceUUID/g)).toHaveLength(1)
    // variable still merged since it was absent
    expect(captured[0].variables).toMatchObject({ photoId: 'p-1', deviceUUID: STORED_DEVICE_UUID })
  })
})

describe('GATED_MUTATION_NAMES', () => {
  test('is exactly the 30 gated names and excludes the 6 exempt ones', () => {
    const exempt = [
      'revokeDeviceAttestation',
      'getAttestationChallenge',
      'recordDeviceAttestation',
      '_notifyPhotoUploadComplete',
      'registerSecret',
      'verifyIdentity'
    ]
    expect(GATED_MUTATION_NAMES.size).toBe(30)
    expect([...GATED_MUTATION_NAMES].sort()).toEqual([
      'acceptFriendshipRequest',
      'addPhotoToWave',
      'assignFacilitator',
      'autoGroupPhotosIntoWaves',
      'banUserFromWave',
      'createAbuseReport',
      'createComment',
      'createContactForm',
      'createFriendship',
      'createPhoto',
      'createWave',
      'createWaveInvite',
      'deleteComment',
      'deleteFriendship',
      'deletePhoto',
      'deleteWave',
      'dismissWaveReport',
      'joinOpenWave',
      'joinWaveByInvite',
      'mergeWaves',
      'revokeWaveInvite',
      'removeFacilitator',
      'removePhotoFromWave',
      'removeUserFromWave',
      'reportWavePhoto',
      'resetSecret',
      'updateSecret',
      'updateWave',
      'unwatchPhoto',
      'watchPhoto'
    ].sort())
    for (const name of exempt) {
      expect(GATED_MUTATION_NAMES.has(name)).toBe(false)
    }
  })
})

describe('isAttestationRequiredError', () => {
  test('recognizes the gate rejection off every carrier and ignores others', () => {
    expect(isAttestationRequiredError({ errors: [{ message: ATTESTATION_REQUIRED_ERROR }] })).toBe(true)
    expect(isAttestationRequiredError({ graphQLErrors: [{ message: ATTESTATION_REQUIRED_ERROR }] })).toBe(true)
    expect(isAttestationRequiredError(new Error(`GraphQL error: ${ATTESTATION_REQUIRED_ERROR}`))).toBe(true)
    expect(isAttestationRequiredError(new Error('Network error'))).toBe(false)
    expect(isAttestationRequiredError({})).toBe(false)
    expect(isAttestationRequiredError(null)).toBe(false)
  })
})
