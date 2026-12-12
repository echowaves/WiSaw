/* eslint-env jest */

// friends_helper.deleteFriendship must send BOTH friendshipUuid and the acting
// identity uuid (E02-REQ-04; the schema requires uuid: String! on every mutation
// since the 2026-12-12 backend bug fix). The deviceUUID proof is attached by the
// central link, not here — uuid (identity) and deviceUUID (device proof) are
// different identifiers and must not be conflated.

import * as CONST from '../../../consts'
import * as friendsHelper from '../friends_helper'

const { ATTESTATION_REQUIRED_ERROR } = require('../../../utils/gatedMutationLink')

const attestationRejection = () => Object.assign(
  new Error(ATTESTATION_REQUIRED_ERROR),
  { errors: [{ message: ATTESTATION_REQUIRED_ERROR }] }
)

jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async () => null),
  setItemAsync: jest.fn(async () => {}),
  deleteItemAsync: jest.fn(async () => {})
}))
jest.mock('expo-storage', () => ({
  Storage: { getItem: jest.fn(async () => null), setItem: jest.fn(async () => {}), removeItem: jest.fn(async () => {}) }
}))
jest.mock('@apollo/client', () => ({ gql: (strings) => strings }))
jest.mock('../../../consts', () => ({
  FRIENDSHIP_PREFIX: 'FRIENDSHIP-',
  gqlClient: { mutate: jest.fn() }
}))

describe('friends_helper.deleteFriendship', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    CONST.gqlClient.mutate.mockResolvedValue({ data: { deleteFriendship: 'OK' } })
  })

  test('sends friendshipUuid and the acting uuid in variables', async () => {
    await friendsHelper.deleteFriendship({ friendshipUuid: 'f-1', uuid: 'actor-uuid' })

    expect(CONST.gqlClient.mutate).toHaveBeenCalledTimes(1)
    const { mutation, variables } = CONST.gqlClient.mutate.mock.calls[0][0]
    expect(variables).toEqual({ friendshipUuid: 'f-1', uuid: 'actor-uuid' })
    // gql is the identity mock: the mutation is the template strings array
    const doc = Array.isArray(mutation) ? mutation.join(' ') : String(mutation)
    expect(doc).toContain('$friendshipUuid: String!')
    expect(doc).toContain('$uuid: String!')
    expect(doc).toContain('deleteFriendship(friendshipUuid: $friendshipUuid, uuid: $uuid)')
  })

  test('throws when the server responds non-OK', async () => {
    CONST.gqlClient.mutate.mockResolvedValue({ data: { deleteFriendship: 'FAIL' } })
    await expect(friendsHelper.deleteFriendship({ friendshipUuid: 'f-1', uuid: 'actor-uuid' }))
      .rejects.toThrow('Deleting Friendship failed')
  })

  test('removeFriend forwards the acting uuid to deleteFriendship', async () => {
    const success = await friendsHelper.removeFriend({ uuid: 'actor-uuid', friendshipUuid: 'f-1' })

    expect(success).toBe(true)
    const { variables } = CONST.gqlClient.mutate.mock.calls[0][0]
    expect(variables).toEqual({ friendshipUuid: 'f-1', uuid: 'actor-uuid' })
  })

  test('attestation rejection propagates instead of becoming false (S-07)', async () => {
    // The false-branch toast in FriendsList carries no err object, so an
    // attestation rejection swallowed here could never be recognized (and
    // suppressed) by the toast layer. removeFriend must rethrow it.
    CONST.gqlClient.mutate.mockRejectedValue(attestationRejection())

    await expect(friendsHelper.removeFriend({ uuid: 'actor-uuid', friendshipUuid: 'f-1' }))
      .rejects.toThrow(ATTESTATION_REQUIRED_ERROR)
  })

  test('ordinary failures still become false', async () => {
    CONST.gqlClient.mutate.mockRejectedValue(new Error('Network request failed'))

    await expect(friendsHelper.removeFriend({ uuid: 'actor-uuid', friendshipUuid: 'f-1' }))
      .resolves.toBe(false)
  })
})
