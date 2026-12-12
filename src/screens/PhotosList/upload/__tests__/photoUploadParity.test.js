/* eslint-env jest */

// Queue parity (E02-REQ-03, epic-app-attaches-proofs story 1): an offline-queued
// upload replayed via photoUploadService.generatePhoto must go through the SAME
// link chain as live mutations, so the replayed createPhoto carries deviceUUID
// both in variables and in the serialized operation document. Uses the REAL
// ApolloClient + the deviceUUID link with a document-capturing terminal link;
// streams are built from the `Observable` re-exported by
// `@apollo/client/utilities` (rxjs is not a declared dependency and must not be
// required directly).

import { ApolloClient, ApolloLink, InMemoryCache } from '@apollo/client'
import { Observable } from '@apollo/client/utilities'
import { print } from 'graphql'

import { createDeviceUUIDLink } from '../../../../utils/gatedMutationLink'
import * as photoUploadService from '../photoUploadService'

// The service references the React Native __DEV__ global inside its functions;
// define it before the service runs (not at module load, so imports stay on top).
global.__DEV__ = false

jest.mock('expo-cached-image', () => ({ CacheManager: { addToCache: jest.fn() } }))
// uuid is ESM-only; same mock as the sibling photoUploadService.test.js
jest.mock('uuid', () => ({ v4: () => 'fixed-photo-id' }))
jest.mock('expo-image-manipulator', () => ({ manipulateAsync: jest.fn(), SaveFormat: { WEBP: 'webp' } }))
jest.mock('expo-video-thumbnails', () => ({ getThumbnailAsync: jest.fn() }))
jest.mock('expo/fetch', () => ({ fetch: jest.fn() }))
jest.mock('expo-storage', () => ({ Storage: { getItem: jest.fn(), setItem: jest.fn(), removeItem: jest.fn() } }))
jest.mock('expo-file-system', () => ({ File: class {} }))
jest.mock('react-native', () => ({ Image: { getSize: jest.fn() } }))
jest.mock('../../../../utils/showToast', () => ({ showInfoToast: jest.fn(), showErrorToast: jest.fn() }))
// Same rationale as photoUploadService.test.js: keep async-storage/expo-updates out.
jest.mock('../../../../utils/attestationRecovery', () => ({
  handleAttestationRejection: jest.fn(async () => true)
}))

const STORED_DEVICE_UUID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'

let capturedOperations = []
let terminalResult

const realClient = () => new ApolloClient({
  link: createDeviceUUIDLink(async () => STORED_DEVICE_UUID).concat(
    new ApolloLink((operation) => new Observable((subscriber) => {
      capturedOperations.push({ query: operation.query, variables: operation.variables })
      terminalResult({ subscriber })
    }))
  ),
  cache: new InMemoryCache(),
  defaultOptions: { mutate: { fetchPolicy: 'no-cache' } }
})

jest.mock('../../../../consts', () => ({
  PENDING_UPLOADS_KEY: 'PENDING_UPLOADS',
  PENDING_UPLOADS_FOLDER: { uri: 'file:///docs/pendingUploads', exists: true, create: jest.fn() },
  // Built lazily via a global set in beforeEach: generatePhoto references
  // CONST.gqlClient at call time, so the client only needs to exist by then.
  get gqlClient () { return global.__PARITY_CLIENT }
}))

describe('photoUploadService.generatePhoto queue parity', () => {
  beforeEach(() => {
    capturedOperations = []
    terminalResult = ({ subscriber }) => {
      subscriber.next({ data: { createPhoto: { id: 'photo-1' } } })
      subscriber.complete()
    }
    global.__PARITY_CLIENT = realClient()
  })

  test('replayed createPhoto carries deviceUUID in variables AND in the serialized document', async () => {
    const photo = await photoUploadService.generatePhoto({
      photoId: 'p-1',
      uuid: 'u-1',
      lat: 1,
      lon: 2,
      video: false
    })

    expect(photo).toEqual({ id: 'photo-1' })
    expect(capturedOperations).toHaveLength(1)
    const sent = capturedOperations[0]
    expect(sent.variables).toMatchObject({
      photoId: 'p-1',
      uuid: 'u-1',
      lat: 1,
      lon: 2,
      video: false,
      deviceUUID: STORED_DEVICE_UUID
    })
    const printed = print(sent.query)
    expect(printed).toContain('$deviceUUID: String')
    expect(printed).toMatch(/createPhoto\([^)]*deviceUUID: \$deviceUUID/)
  })
})
