/* global console:readonly, setTimeout:readonly, clearTimeout:readonly, alert:readonly, __DEV__:readonly */

import { CacheManager } from 'expo-cached-image'
import { File as FSFile } from 'expo-file-system'
import * as ImageManipulator from 'expo-image-manipulator'
import { Storage } from 'expo-storage'
import * as VideoThumbnails from 'expo-video-thumbnails'
import { fetch } from 'expo/fetch'
import { Image } from 'react-native'

import { showInfoToast, showErrorToast } from '../../../utils/showToast'

import { gql } from '@apollo/client'
import { v4 as uuidv4 } from 'uuid'

import * as CONST from '../../../consts'
import isValidLocation from '../../../utils/isValidLocation'
import * as DEVICE from '../../../utils/deviceCredential'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/**
 * Query a photo by its ID, verifying ownership via device uuid.
 * Returns null if not found, not owned by the caller, or on network error.
 *
 * @param {string} photoId - The photo's UUID (primary key)
 * @param {string} uuid - The device identifier (must match photo's owner)
 * @returns {Promise<object|null>} PhotoDetails or null
 */
export const getPhotoById = async (photoId, uuid) => {
  try {
    if (!photoId || !uuid) {
      console.warn('getPhotoById called with missing photoId or uuid')
      return null
    }

    const timeoutMs = 10_000
    const result = await withTimeout(
      CONST.gqlClient.query({
        query: gql`
          query getPhotoById($photoId: String!, $uuid: String!) {
            getPhotoById(photoId: $photoId, uuid: $uuid) {
              active
              commentsCount
              watchersCount
              createdAt
              height
              id
              imgUrl
              thumbUrl
              location
              updatedAt
              uuid
              video
              width
            }
          }
        `,
        variables: { photoId, uuid }
      }),
      timeoutMs,
      'Get photo by ID query'
    )
    return result.data.getPhotoById || null
  } catch (error) {
    console.error('getPhotoById error:', error)
    return null
  }
}

/**
 * Utility: Wrap a promise with a timeout to prevent hanging uploads
 * @param {Promise<T>} promise
 * @param {number} ms
 * @param {string} label
 * @returns {Promise<T>}
 * @template T
 */
const withTimeout = (promise, ms, label = 'operation') =>
  new Promise((resolve, reject) => {
    let done = false
    const timer = setTimeout(() => {
      if (!done) reject(new Error(`${label} timed out after ${ms}ms`))
    }, ms)

    promise
      .then((res) => {
        done = true
        clearTimeout(timer)
        resolve(res)
      })
      .catch((err) => {
        done = true
        clearTimeout(timer)
        reject(err)
      })
  })

const ensurePendingUploadsFolder = async () => {
  try {
    if (!CONST.PENDING_UPLOADS_FOLDER.exists) {
      CONST.PENDING_UPLOADS_FOLDER.create({ intermediates: true })
    }
  } catch (error) {
    console.error('Failed to ensure pending uploads folder:', error)
    throw error
  }
}

const readQueue = async () => {
  let imagesInQueue = JSON.parse(await Storage.getItem({ key: CONST.PENDING_UPLOADS_KEY }))

  if (!imagesInQueue) {
    imagesInQueue = []
    await Storage.setItem({ key: CONST.PENDING_UPLOADS_KEY, value: [] })
  }

  return imagesInQueue
}

const writeQueue = async (queue) =>
  Storage.setItem({ key: CONST.PENDING_UPLOADS_KEY, value: queue })

// Single-writer lock for queue read-modify-write operations.
// expo-storage has no compare-and-swap or transactions, so concurrent
// mutations (a processing pass updating an item while a new capture enqueues)
// could interleave their reads and writes and cull an entry. Every mutation
// funnels through this promise chain; each operation re-reads the queue after
// acquiring the lock, mutates, and writes. The catch on the chain keeps it
// usable after a failed operation so the lock never deadlocks.
let queueWriteLock = Promise.resolve()
const withQueueWriteLock = (operation) => {
  const run = queueWriteLock.then(operation, operation)
  queueWriteLock = run.catch(() => {})
  return run
}

const getImageDimensionsAsync = async (uri) => {
  if (!uri || typeof uri !== 'string') {
    return null
  }

  return new Promise((resolve) => {
    Image.getSize(
      uri,
      (width, height) => {
        if (Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0) {
          resolve({ width, height })
          return
        }
        resolve(null)
      },
      () => resolve(null)
    )
  })
}

const ensurePhotoDimensions = async (photo, processedItem) => {
  if (photo && Number.isFinite(photo.width) && Number.isFinite(photo.height) && photo.width > 0 && photo.height > 0) {
    return photo
  }

  // Prefer original camera file dimensions over compressed derivatives.
  // The compressed file may have slightly different dimensions due to resize rounding.
  const candidateUris = [processedItem?.originalCameraUrl, processedItem?.localImgUrl, processedItem?.localThumbUrl]

  for (const uri of candidateUris) {
    // eslint-disable-next-line no-await-in-loop
    const dimensions = await getImageDimensionsAsync(uri)
    if (dimensions) {
      return {
        ...photo,
        width: dimensions.width,
        height: dimensions.height
      }
    }
  }

  if (photo && (photo.width === undefined || photo.height === undefined)) {
    return {
      ...photo,
      width: Number.isFinite(photo?.width) && photo.width > 0 ? photo.width : 1,
      height: Number.isFinite(photo?.height) && photo.height > 0 ? photo.height : 1
    }
  }

  return photo
}

const genLocalThumbs = async (image) => {
  try {
    if (image.type === 'image') {
      const manipResult = await ImageManipulator.manipulateAsync(
        image.localImgUrl,
        [{ resize: { height: 300 } }],
        { compress: 1.0, format: ImageManipulator.SaveFormat.WEBP }
      )
      return {
        ...image,
        localThumbUrl: manipResult.uri
      }
    }

    const { uri } = await VideoThumbnails.getThumbnailAsync(image.localImgUrl)

    const manipResult = await ImageManipulator.manipulateAsync(uri, [{ resize: { height: 300 } }], {
      compress: 1.0,
      format: ImageManipulator.SaveFormat.WEBP
    })

    return {
      ...image,
      localVideoUrl: image.localImgUrl,
      localThumbUrl: manipResult.uri,
      localImgUrl: uri
    }
  } catch (error) {
    console.error('Thumbnail generation failed', error)
  }

  return {
    image: null,
    localVideoUrl: '',
    localThumbUrl: '',
    localImgUrl: ''
  }
}

export const removeFromQueue = (imageToRemove) =>
  withQueueWriteLock(async () => {
    try {
      // Re-read under the lock: another mutation may have landed since the
      // caller last observed the queue.
      const pendingImagesBefore = await readQueue()
      const photoId = imageToRemove?.photoId

      if (!photoId) {
        if (__DEV__) {
          console.warn('[queue] removeFromQueue called without photoId, no item removed', imageToRemove)
        }
        return
      }

      // Match by stable photoId — the stored entry may be an enriched version
      // (localImgUrl/localThumbUrl/photo added during processing), so whole-object
      // JSON equality would silently fail to match.
      const pendingImagesAfter = pendingImagesBefore.filter(
        (imageInTheQueue) => imageInTheQueue.photoId !== photoId
      )

      if (pendingImagesAfter.length === pendingImagesBefore.length && __DEV__) {
        console.warn(`[queue] removeFromQueue: no queue entry matched photoId ${photoId}`)
      }

      await writeQueue(pendingImagesAfter)
    } catch (error) {
      console.error('Error removing item from queue', error)
    }
  })

// Best-effort deletion of a queue item's local files: the compressed image,
// generated thumbnail, video, and the stable original copy in the
// pending-uploads folder. Each file is deleted independently; a failure
// (e.g., file already gone) is logged and never re-thrown.
//
// @param {object} item - Queue item carrying local file URLs
const deleteItemLocalFiles = (item) => {
  if (!item) {
    return
  }

  const uris = [item.localImgUrl, item.localThumbUrl, item.originalCameraUrl]
  if (item.localVideoUrl && item.localVideoUrl !== item.localImgUrl) {
    uris.push(item.localVideoUrl)
  }

  for (const uri of uris) {
    if (!uri) {
      continue
    }
    try {
      new FSFile(uri).delete()
    } catch (error) {
      // Local cleanup is best-effort; the file may already be gone.
      console.log('Skipped local artifact deletion for %s', uri, error)
    }
  }
}

export const clearQueue = () =>
  withQueueWriteLock(async () => {
    try {
      // Re-read under the lock so we delete files for the current entries.
      const currentQueue = await readQueue()

      for (const item of currentQueue) {
        deleteItemLocalFiles(item)
      }

      await writeQueue([])
    } catch (error) {
      console.error('Error clearing queue', error)
    }
  })

/**
 * Best-effort deletion of a queue item's local artifacts (compressed image,
 * generated thumbnail, video, and the stable original file in the
 * pending-uploads folder).
 *
 * @param {object} item - Queue item carrying local file URLs
 */
export const deleteLocalArtifacts = (item) => {
  deleteItemLocalFiles(item)
}

export const getQueue = async () => {
  try {
    return await readQueue()
  } catch (error) {
    console.error('Error reading queue', error)
    return []
  }
}

export const addToQueue = (image) =>
  withQueueWriteLock(async () => {
    try {
      // Re-read under the lock so a concurrent update/remove/clear that
      // landed between the caller's last read and now is not clobbered.
      const pendingImages = await readQueue()
      await writeQueue([...pendingImages, image])
    } catch (error) {
      console.error('Error adding item to queue', error)
    }
  })

export const updateQueueItem = (originalItem, updatedItem) =>
  withQueueWriteLock(async () => {
    // Re-read under the lock for the same reason addToQueue does.
    const pendingImages = await readQueue()
    const photoId = originalItem?.photoId

    if (!photoId) {
      throw new Error('Cannot update upload queue item without photoId')
    }

    // Match by stable photoId for the same reason removeFromQueue does: the
    // stored entry may already be an enriched version of originalItem.
    let matched = false
    const updatedQueue = pendingImages.map((item) => {
      if (item.photoId !== photoId) return item
      matched = true
      return updatedItem
    })

    if (!matched) {
      throw new Error(`Cannot update upload queue item ${photoId}: item is no longer queued`)
    }

    await writeQueue(updatedQueue)
  })

export const getStagedVideoUri = (item) => {
  if (!item?.localImageName) {
    return null
  }

  return new FSFile(CONST.PENDING_UPLOADS_FOLDER, item.localImageName).uri
}

export const recoverStagedVideo = async (item) => {
  if (item?.type !== 'video') {
    return item
  }

  const stagedVideoUri = getStagedVideoUri(item)
  const stagedVideoExists = stagedVideoUri && await ensureFileExists(stagedVideoUri)
  const savedVideoExists = item.localVideoUrl && await ensureFileExists(item.localVideoUrl)
  const originalVideoExists = item.originalCameraUrl && await ensureFileExists(item.originalCameraUrl)
  const videoUri = stagedVideoExists ? stagedVideoUri : savedVideoExists ? item.localVideoUrl : null
  const videoExists = Boolean(videoUri || originalVideoExists)

  if (!videoExists) {
    return item
  }

  const imageExists = item.localImgUrl && await ensureFileExists(item.localImgUrl)
  const thumbnailExists = item.localThumbUrl && await ensureFileExists(item.localThumbUrl)
  const updatedItem = { ...item }

  if (videoUri && updatedItem.localVideoUrl !== videoUri) {
    updatedItem.localVideoUrl = videoUri
  }
  if ((!imageExists || !thumbnailExists) && (item.localImgUrl || item.localThumbUrl)) {
    updatedItem.localImgUrl = undefined
    updatedItem.localThumbUrl = undefined
  }
  if (updatedItem.unrecoverable && updatedItem.unrecoverableReason === 'missing-file') {
    updatedItem.unrecoverable = false
    delete updatedItem.unrecoverableReason
  }

  const changed = Object.keys(updatedItem).some((key) => updatedItem[key] !== item[key]) ||
    Object.keys(item).some((key) => !(key in updatedItem))
  if (changed) {
    await updateQueueItem(item, updatedItem)
  }

  return updatedItem
}

export const processQueuedFile = async ({ queuedItem, topOffset = 100 }) => {
  try {
    await ensurePendingUploadsFolder()

    const localImgUrl = new FSFile(CONST.PENDING_UPLOADS_FOLDER, queuedItem.localImageName).uri
    let processedImage

    if (queuedItem.type === 'image') {
      const compressedResult = await ImageManipulator.manipulateAsync(
        queuedItem.originalCameraUrl,
        [{ resize: { height: 3000 } }],
        { compress: 1.0, format: ImageManipulator.SaveFormat.WEBP }
      )

      try {
        const src = new FSFile(compressedResult.uri)
        const dest = new FSFile(CONST.PENDING_UPLOADS_FOLDER, queuedItem.localImageName)

        if (dest.exists) {
          try {
            src.delete()
          } catch (deleteErr) {
            console.warn('Could not delete temp compressed file:', deleteErr)
          }
        } else {
          await src.move(dest)
        }
      } catch (error) {
        showErrorToast('Error processing image', { text2: error.message || `${error}`, err: error, visibilityTime: 4000, topOffset })

        const fallbackSrc = new FSFile(compressedResult.uri)
        const fallbackDest = new FSFile(localImgUrl)
        await fallbackSrc.move(fallbackDest)
      }
    } else {
      const stagedVideoUri = getStagedVideoUri(queuedItem)
      const stagedVideo = stagedVideoUri && new FSFile(stagedVideoUri)
      if (!stagedVideoUri) {
        throw new Error('Unable to determine the staged video path')
      }

      if (!stagedVideo.exists) {
        if (!(await ensureFileExists(queuedItem.originalCameraUrl))) {
          throw new Error('Original video file is missing and no staged video was found')
        }
        await new FSFile(queuedItem.originalCameraUrl).move(stagedVideo)
      }

      const stagedItem = {
        ...queuedItem,
        localVideoUrl: stagedVideoUri,
        localImgUrl: undefined,
        localThumbUrl: undefined
      }
      await updateQueueItem(queuedItem, stagedItem)
      processedImage = { ...stagedItem, localImgUrl: stagedVideoUri }
    }

    if (!processedImage) {
      processedImage = {
        ...queuedItem,
        localImgUrl
      }
    }

    const thumbEnhancedImage = await genLocalThumbs(processedImage)
    if (queuedItem.type === 'video') {
      if (!thumbEnhancedImage?.localImgUrl || !thumbEnhancedImage?.localThumbUrl || !thumbEnhancedImage?.localVideoUrl) {
        throw new Error('Unable to generate local video thumbnails')
      }
      await updateQueueItem(queuedItem, thumbEnhancedImage)
    }

    try {
      await CacheManager.addToCache({
        file: thumbEnhancedImage.localThumbUrl,
        key: thumbEnhancedImage.localCacheKey
      })
    } catch (cacheError) {
      if (!`${cacheError}`.toLowerCase().includes('already exists')) {
        console.warn('Cache error for thumbnail:', cacheError)
      }
    }

    return thumbEnhancedImage
  } catch (error) {
    console.error('Error processing queued file:', error)
    throw error
  }
}

export const queueFileForUpload = async ({ cameraImgUrl, type, location, waveUuid }) => {
  try {
    console.log('[queueFileForUpload] Starting, cameraImgUrl:', cameraImgUrl)
    const photoId = uuidv4()
    console.log('[queueFileForUpload] Generated photoId:', photoId)

    // Capture-time signing: the signed record is minted inside the queue-file
    // flow (where the photo file exists), never later. The secret is read
    // read-only here — minting is the app-start/Secret-init path's job, and a
    // missing/corrupt secret aborts the enqueue instead of persisting an
    // unverifiable queue entry.
    const secret = await DEVICE.getStoredDeviceSecret()
    if (!secret) {
      throw new Error('Device credential unavailable — cannot sign the capture. Restart the app and try again.')
    }

    // Copy the capture into the pending-uploads folder BEFORE persisting the
    // queue entry. The OS can evict camera temp files at any time (aggressively
    // on Android), so the pipeline must reference a durable path. The name is a
    // fixed <photoId>.src — deliberately NOT parsed from the source URI, which
    // carries no extension on Android (content:// MediaStore URIs).
    // File.copy() handles both the iOS temp file:// path and the Android
    // content:// URI. Path-style ops (.exists etc.) are never run on the raw
    // camera URI — only on the stable destination.
    await ensurePendingUploadsFolder()
    const stableOriginalFile = new FSFile(CONST.PENDING_UPLOADS_FOLDER, `${photoId}.src`)
    await new FSFile(cameraImgUrl).copy(stableOriginalFile, { overwrite: true })

    try {
      // Hash the durable bytes and sign the canonical record — nonce, capturedAt,
      // photoHash, and hmac — with the device secret. The signed record rides
      // through the offline queue unchanged and is what the upload presents.
      //
      // photoHash covers the ORIGINAL capture, not the object that gets uploaded:
      // the pipeline recompresses to a 3000px WebP below (processQueuedFile), and
      // those recompressed bytes do not exist yet at capture time. Signing them
      // would mean signing inside the upload step, which this record must never
      // do. The hash is forensic evidence of what the device captured — the
      // backend never re-hashes it, having no bytes to compare against.
      const photoHash = await DEVICE.hashPhotoFile(stableOriginalFile.uri)
      const nonce = uuidv4()
      const capturedAt = Date.now()
      // Sign the `type` BOTH verifiers can rebuild, not the raw picker asset type.
      // `type` is not stored on the queue entry: at verify time this app folds it back
      // from the `video` boolean it passes to generatePhoto, and the backend does the
      // same in captureRecord.ts.
      // The picker's asset type is wider than that ('livePhoto' | 'pairedVideo' | null on
      // some Android providers), and signing one of those would produce bytes neither
      // verifier can reproduce — an unverifiable capture wearing a "stale secret" error.
      const signedType = type === 'video' ? 'video' : 'image'
      const hmac = await DEVICE.signCaptureRecord(secret, { photoId, nonce, capturedAt, photoHash, type: signedType })
      const captureRecord = { photoId, nonce, capturedAt, photoHash, hmac }

      // The queue entry keeps its historical localImageName shape (basename of
      // the source URI, possibly extensionless on Android); the pipeline keys
      // off photoId, not this name.
      const localImageName = cameraImgUrl.substr(cameraImgUrl.lastIndexOf('/') + 1)
      const localCacheKey = localImageName.split('.')[0]

      const image = {
        photoId,
        originalCameraUrl: stableOriginalFile.uri,
        localImageName,
        type,
        location,
        localCacheKey,
        waveUuid,
        captureRecord
      }

      console.log('[queueFileForUpload] Adding to queue:', image)
      await addToQueue(image)
      console.log('[queueFileForUpload] Added to queue successfully')
    } catch (signError) {
      // Never persist a partial entry: a failed signing/queueing must leave no
      // unverifiable photo at a durable path. Best-effort delete, then rethrow
      // so the caller surfaces the error and the capture can be retried.
      try {
        new FSFile(stableOriginalFile.uri).delete()
      } catch (deleteError) {
        console.warn('[queueFileForUpload] Could not delete stable copy after signing failure:', deleteError)
      }
      throw signError
    }
  } catch (error) {
    // Rethow before addToQueue ran (or after it failed) so no entry with a
    // dead path is ever persisted. The caller (enqueueCapture → useCameraCapture)
    // surfaces the error to the user; the capture can be retried.
    console.error('[queueFileForUpload] Error queueing file:', error)
    throw error
  }
}

export const ensureFileExists = async (uri) => {
  try {
    return new FSFile(uri).exists
  } catch (error) {
    return false
  }
}

const uploadFile = async ({
  assetKey,
  contentType,
  assetUri,
  topOffset = 100,
  retries = 3,
  timeoutMs = 180_000
}) => {
  for (let attempt = 1; attempt <= retries; attempt += 1) {
    try {
      const exists = await ensureFileExists(assetUri)
      if (!exists) {
        throw new Error(`Local file not found: ${assetUri}`)
      }

      const uploadUrl = (
        await CONST.gqlClient.query({
          query: gql`
            query generateUploadUrl($assetKey: String!, $contentType: String!) {
              generateUploadUrl(assetKey: $assetKey, contentType: $contentType)
            }
          `,
          variables: {
            assetKey,
            contentType
          }
        })
      ).data.generateUploadUrl

      const responseData = await withTimeout(
        fetch(uploadUrl, {
          method: 'PUT',
          headers: {
            'Content-Type': contentType
          },
          body: new FSFile(assetUri)
        }),
        timeoutMs,
        `Upload ${assetKey}`
      )

      if (!responseData || responseData.status !== 200) {
        throw new Error(`Upload failed with status ${responseData?.status || 'unknown'}`)
      }

      return { responseData }
    } catch (error) {
      console.error('Upload attempt %d/%d failed:', attempt, retries, { error })

      if (attempt === retries) {
        showErrorToast('Upload failed after retries', { text2: `${error}`, err: error, topOffset })
        return null
      }

      await new Promise((resolve) => setTimeout(resolve, 1000 * attempt))
    }
  }

  return null
}

/**
 * Generate a human-readable wave name from coordinates.
 * Format: "Lat°N Lon°W - Month Day, Year" (e.g., "40.71°N 74.01°W - May 21, 2026")
 */
export const generateWaveName = (lat, lon) => {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return 'New Wave'

  const latDir = lat >= 0 ? 'N' : 'S'
  const lonDir = lon >= 0 ? 'E' : 'W'
  const date = new Date()
  const month = MONTHS[date.getMonth()]
  const day = date.getDate()
  const year = date.getFullYear()

  return `${Math.abs(lat).toFixed(2)}°${latDir} ${Math.abs(lon).toFixed(2)}°${lonDir} - ${month} ${day}, ${year}`
}

export const uploadItem = async ({ item }) => {
  try {
    // Use photoId if available (stable across retries), fallback to photo.id
    const assetPhotoId = item.photoId || item.photo?.id

    if (item.type === 'video') {
      const videoResponse = await uploadFile({
        assetKey: `${assetPhotoId}.mov`,
        contentType: 'video/mov',
        assetUri: item.localVideoUrl
      })

      if (!videoResponse || videoResponse?.responseData?.status !== 200) {
        return {
          responseData: 'Unable to upload video asset.',
          status: videoResponse?.responseData?.status
        }
      }
    }

    const response = await uploadFile({
      assetKey: `${assetPhotoId}.upload`,
      // The local image is encoded as WebP (ImageManipulator.SaveFormat.WEBP),
      // so the uploaded object's content type must be WebP, not JPEG.
      contentType: 'image/webp',
      assetUri: item.localImgUrl
    })

    return { responseData: response?.responseData }
  } catch (error) {
    console.error('Upload item failed', error)
    return {
      responseData: `Unable to upload asset ${JSON.stringify(error)}`
    }
  }
}

export const generatePhoto = async ({ photoId, uuid, lat, lon, video, captureRecord }) => {
  try {
    if (!photoId) {
      throw new Error('photoId is required for photo creation')
    }
    if (!uuid || typeof uuid !== 'string' || uuid.trim() === '') {
      throw new Error(`Invalid UUID provided: "${uuid}". UUID cannot be empty.`)
    }
    // Never fall back to the un-verifiable path: a record-less item must abort.
    if (
      !captureRecord ||
      !captureRecord.photoId ||
      !captureRecord.nonce ||
      !captureRecord.capturedAt ||
      !captureRecord.photoHash ||
      !captureRecord.hmac
    ) {
      throw new Error('Missing signed capture record — refusing to create an unverifiable photo.')
    }
    if (captureRecord.photoId !== photoId) {
      throw new Error(`Capture record photoId ${captureRecord.photoId} does not match queue item photoId ${photoId}.`)
    }

    // Stale-record gate: the server will hold at most the CURRENT device
    // secret, so a record that fails to verify against it can never be
    // accepted — present it anyway and the queue retries forever behind an
    // item that cannot succeed (e.g. queued before a corrupt-store re-mint;
    // identity resets keep the secret and are NOT staleness). The caller
    // classifies this as unrecoverable. A missing/unreadable secret is
    // NOT staleness: that error stays untagged so the item stays queued.
    const currentSecret = await DEVICE.getStoredDeviceSecret()
    if (!currentSecret) {
      throw new Error('Device credential unavailable — cannot verify the capture record.')
    }
    // Rebuild the exact record signed at capture time: `type` is not stored on
    // the queue entry, it is folded back from the video boolean — same
    // derivation the backend uses.
    const signedRecord = {
      photoId: captureRecord.photoId,
      nonce: captureRecord.nonce,
      capturedAt: captureRecord.capturedAt,
      photoHash: captureRecord.photoHash,
      type: video ? 'video' : 'image'
    }
    if (!(await DEVICE.verifyCaptureRecord(currentSecret, signedRecord, captureRecord.hmac))) {
      const staleError = new Error('Capture record was signed with a superseded device secret.')
      staleError.code = 'STALE_CAPTURE_RECORD'
      throw staleError
    }

    const timeoutMs = 30_000

    const photo = (
      await withTimeout(
        CONST.gqlClient.mutate({
          mutation: gql`
            mutation createPhoto(
              $photoId: String!
              $lat: Float!
              $lon: Float!
              $uuid: String!
              $video: Boolean
              $captureNonce: String!
              $captureCapturedAt: Float!
              $capturePhotoHash: String!
              $captureHmac: String!
            ) {
              createPhoto(
                photoId: $photoId
                lat: $lat
                lon: $lon
                uuid: $uuid
                video: $video
                captureNonce: $captureNonce
                captureCapturedAt: $captureCapturedAt
                capturePhotoHash: $capturePhotoHash
                captureHmac: $captureHmac
              ) {
                active
                commentsCount
                watchersCount
                createdAt
                id
                imgUrl
                thumbUrl
                location
                updatedAt
                uuid
                video
              }
            }
          `,
          variables: {
            photoId,
            uuid,
            lat,
            lon,
            video,
            captureNonce: captureRecord.nonce,
            captureCapturedAt: captureRecord.capturedAt,
            capturePhotoHash: captureRecord.photoHash,
            captureHmac: captureRecord.hmac
          }
        }),
        timeoutMs,
        'Generate photo mutation'
      )
    ).data.createPhoto

    return photo
  } catch (error) {
    console.error('generatePhoto error:', error)

    const errorMessage = `${error}`.toLowerCase()
    if (errorMessage.includes('timeout') || errorMessage.includes('network')) {
      throw new Error('Photo creation timed out. Please check your connection and try again.')
    }

    throw error
  }
}

export const processCompleteUpload = async ({ item, uuid, topOffset = 100, netAvailable = true }) => {
  try {
    let processedItem = item?.type === 'video' ? await recoverStagedVideo(item) : item

    // Step 1: Process queued file (compress, generate thumbnails) — local operation only
    if (!processedItem.localImgUrl) {
      // Defensive fallback: the processing loop pre-checks file existence and
      // marks missing files unrecoverable. This only fires on a race (e.g.,
      // the file disappeared between the pre-check and now, or the queue was
      // cleared mid-pass). Never delete the queue entry — return null and let
      // the loop classify the item on its next pass.
      const videoSourceUri = processedItem.type === 'video'
        ? processedItem.localVideoUrl || getStagedVideoUri(processedItem)
        : null
      const hasVideoSource = processedItem.type === 'video' && (
        await ensureFileExists(videoSourceUri) || await ensureFileExists(processedItem.originalCameraUrl)
      )
      if (processedItem.type === 'video' ? !hasVideoSource : !(await ensureFileExists(processedItem.originalCameraUrl))) {
        console.error('Original file missing; item left in queue for the loop to classify:', item.localImageName)
        return null
      }

      processedItem = await processQueuedFile({ queuedItem: processedItem, topOffset })
    }

    if (!processedItem) {
      console.error('processedItem is null after processing')
      return null
    }

    if (!isValidLocation(processedItem.location)) {
      // Defensive fallback for the loop's pre-check; the entry is never
      // deleted here — the loop classifies it as unrecoverable.
      console.error('Invalid location for upload; item left in queue for the loop to classify:', processedItem.location)
      return null
    }

    // Step 2: Get photoId and uuid for state detection
    const photoId = processedItem.photoId
    const deviceUuid = uuid?.trim()

    if (!photoId) {
      console.error('photoId missing from queue item:', processedItem.localImageName)
      return null
    }

    // Step 3: Three-state photo detection (ACTIVE / INACTIVE / MISSING)
    let existingPhoto = null
    try {
      existingPhoto = await getPhotoById(photoId, deviceUuid)
    } catch (getError) {
      // Network error: treat as "missing" and proceed to create
      console.warn('getPhotoById failed, proceeding to create:', getError.message)
    }

    if (existingPhoto && existingPhoto.active) {
      // State ACTIVE: photo exists, is active, AND is owned by the calling device
      // Skip upload entirely, remove from queue, return existing photo
      console.log('[upload] Photo already active, skipping:', photoId)
      try {
        await removeFromQueue(item)
      } catch (removeError) {
        console.error('Failed to remove active photo from queue:', removeError)
      }
      return existingPhoto
    }

    if (existingPhoto && !existingPhoto.active) {
      // State INACTIVE: photo exists but S3 upload failed
      // Skip createPhoto, proceed directly to S3 upload
      console.log('[upload] Photo exists but inactive, uploading S3 only:', photoId)
      const enrichedExisting = await ensurePhotoDimensions(existingPhoto, processedItem)
      processedItem = { ...processedItem, photo: enrichedExisting, photoId }
      await updateQueueItem(item, processedItem)
    }

    // Step 4: Create photo if not exists (State MISSING)
    let { photo } = processedItem
    if (!photo) {
      if (!deviceUuid) {
        console.error('Invalid UUID provided for photo generation:', uuid)
        showErrorToast('Upload Error', { text2: 'Invalid user ID. Please try again.', topOffset })
        return null
      }

      // Validate the signed capture record before any network call: an item
      // without a verifiable record must never fall back to the un-verifiable
      // path. The item stays queued for the loop to classify/retry.
      const captureRecord = processedItem.captureRecord
      if (
        !captureRecord ||
        !captureRecord.photoId ||
        !captureRecord.nonce ||
        !captureRecord.capturedAt ||
        !captureRecord.photoHash ||
        !captureRecord.hmac ||
        captureRecord.photoId !== photoId
      ) {
        console.error('[upload] Missing or mismatched capture record; refusing to create photo:', processedItem.localImageName)
        showErrorToast('Upload Error', {
          text2: 'This photo was captured without a signed capture record and cannot be verified. It will be skipped — re-submit only photos taken after the upgrade.',
          topOffset
        })
        // A record-less photo can never become verifiable — classify it
        // unrecoverable like missing-file/invalid-location so the loop skips
        // it instead of looping on queue[0] forever.
        try {
          await updateQueueItem(item, { ...processedItem, unrecoverable: true, unrecoverableReason: 'missing-capture-record' })
        } catch (classifyError) {
          console.warn('[upload] Could not mark item unrecoverable:', classifyError)
        }
        return null
      }

      try {
        // Register the device secret lazily, at the first upload of this
        // device — one network call exactly when it is needed. The flag is
        // cleared whenever the secret is re-minted (fresh trust anchor).
        const registered = await DEVICE.ensureDeviceSecretRegistered(deviceUuid)
        if (registered) {
          console.log('[upload] Device secret registered with backend')
        }

        photo = await generatePhoto({
          photoId,
          uuid: deviceUuid,
          lat: processedItem.location.coords.latitude,
          lon: processedItem.location.coords.longitude,
          video: processedItem?.type === 'video',
          captureRecord
        })

        // Cache thumbnails
        try {
          CacheManager.addToCache({
            file: processedItem.localThumbUrl,
            key: `${photo.id}-thumb`
          })
        } catch (cacheError1) {
          if (!`${cacheError1}`.toLowerCase().includes('already exists')) {
            console.warn('Cache error for photo thumbnail:', cacheError1)
          }
        }

        try {
          CacheManager.addToCache({
            file: processedItem.localImgUrl,
            key: `${photo.id}`
          })
        } catch (cacheError2) {
          if (!`${cacheError2}`.toLowerCase().includes('already exists')) {
            console.warn('Cache error for photo image:', cacheError2)
          }
        }

        processedItem = { ...processedItem, photo, photoId }
        await updateQueueItem(item, processedItem)
      } catch (photoGenError) {
        showErrorToast('Unable to create photo', { text2: photoGenError.message || `${photoGenError}`, err: photoGenError, visibilityTime: 4000, topOffset })
        console.error('Photo generation failed:', photoGenError)

        // A record signed with a superseded secret can never verify — skip it
        // like other unrecoverable items instead of looping on queue[0].
        if (photoGenError?.code === 'STALE_CAPTURE_RECORD') {
          try {
            await updateQueueItem(item, { ...processedItem, unrecoverable: true, unrecoverableReason: 'stale-capture-record' })
          } catch (classifyError) {
            console.warn('[upload] Could not mark stale-record item unrecoverable:', classifyError)
          }
        }

        const errorMsg = `${photoGenError}`.toLowerCase()
        if (errorMsg.includes('timeout') || errorMsg.includes('network')) {
          showInfoToast('Upload delayed', { text2: 'Connection issues. Will retry automatically.', topOffset })
        }

        // The server refuses an upload whose device has no anchor on file, and
        // that refusal is permanent for as long as the local registration flag
        // says "registered" — the flag is what suppresses re-registration. Drop
        // it so the next pass registers again instead of retrying a create the
        // server will answer the same way forever. Not marked unrecoverable:
        // unlike a stale record this one CAN become valid, and marking it would
        // discard a photo the user took. A wrong clear costs one extra
        // registerDeviceSecret round-trip; a wrong keep costs the whole queue.
        if (errorMsg.includes('unregistered device')) {
          const cleared = await DEVICE.clearDeviceSecretRegistration()
          console.warn('[upload] Device anchor missing server-side; registration flag cleared:', cleared)
        }
        return null
      }
    }

    // Step 5: Upload S3 files
    const { responseData } = await uploadItem({ item: processedItem })

    if (responseData?.status === 200) {
      const enrichedPhoto = await ensurePhotoDimensions(photo, processedItem)
      if (enrichedPhoto !== photo) {
        processedItem = { ...processedItem, photo: enrichedPhoto }
      }

      // Confirmed success: this is the one legitimate automatic removal.
      try {
        await removeFromQueue(item)
      } catch (removeError) {
        console.error('Failed to remove successfully uploaded photo from queue:', removeError)
      }

      // Add to wave if waveUuid was provided at capture time
      if (processedItem.waveUuid) {
        try {
          await CONST.gqlClient.mutate({
            mutation: gql`
              mutation addPhotoToWave($waveUuid: String!, $photoId: String!, $uuid: String!) {
                addPhotoToWave(waveUuid: $waveUuid, photoId: $photoId, uuid: $uuid)
              }
            `,
            variables: {
              waveUuid: processedItem.waveUuid,
              photoId: photo.id,
              uuid: deviceUuid
            }
          })
        } catch (waveError) {
          console.error('Failed to add photo to wave:', waveError)
          showInfoToast('Warning', { text2: 'Photo uploaded but failed to add to wave.', topOffset })
        }
      }

      return enrichedPhoto
    }

    showInfoToast('Upload is going slooooow...', { text2: 'Still trying to upload.', visibilityTime: 500, topOffset })
    return null
  } catch (error) {
    console.error('Complete upload process error:', error)
    showErrorToast('Complete upload process error', { text2: error.message || `${error}`, err: error, topOffset })

    // Never delete the queue entry based on an error message — transient
    // server/network errors can mention "not found" or "missing". The loop
    // re-checks the actual file and classifies the item on the next pass.
    return null
  }
}

const SOURCE_SUFFIX = '.src'

// Which durable source copies no queue entry claims any more. A capture is copied to
// <photoId>.src BEFORE its queue entry is persisted, so a crash or a failed
// addToQueue between those two steps leaves a file nothing will ever reference.
const findOrphanedSourceCopies = (entries, queue) => {
  const claimed = new Set(
    queue
      .map((item) => item?.originalCameraUrl)
      .filter(Boolean)
      .map((uri) => uri.slice(uri.lastIndexOf('/') + 1))
  )
  return entries.filter((entry) => {
    const name = entry?.name
    return typeof name === 'string' && name.endsWith(SOURCE_SUFFIX) && !claimed.has(name)
  })
}

// Delete them. Nothing else in the app reclaims these: initPendingUploads only
// warns about queue entries whose file went MISSING, never the reverse.
const removeOrphanedSourceCopies = (orphans) => {
  for (const orphan of orphans) {
    try {
      orphan.delete()
    } catch (error) {
      console.warn('[upload] Could not delete orphaned source copy:', orphan?.name, error)
    }
  }
}

export const initPendingUploads = async () => {
  try {
    const pendingImages = await readQueue()

    // Sweep before the queue is trusted for anything else: an orphan costs the
    // user their storage, and the copy that IS claimed is never a candidate.
    if (CONST.PENDING_UPLOADS_FOLDER.exists) {
      try {
        const orphans = findOrphanedSourceCopies(CONST.PENDING_UPLOADS_FOLDER.list(), pendingImages ?? [])
        if (orphans.length > 0) {
          removeOrphanedSourceCopies(orphans)
          console.warn('[upload] Removed %d orphaned source copies with no queue entry', orphans.length)
        }
      } catch (sweepError) {
        // Never let a sweep failure stop startup: the queue below is what matters.
        console.warn('[upload] Source-copy sweep failed:', sweepError)
      }
    }

    if (pendingImages && pendingImages.length > 0) {
      console.log('Found %d pending uploads in queue', pendingImages.length)

      const stuckItems = pendingImages.filter((item) => !item.localImgUrl && item.photo)
      if (stuckItems.length > 0) {
        console.warn('Found %d potentially stuck upload items', stuckItems.length)
      }

      for (let i = 0; i < pendingImages.length; i += 1) {
        const item = pendingImages[i]
        if (item.originalCameraUrl) {
          try {
            if (!new FSFile(item.originalCameraUrl).exists) {
              console.warn('Pending upload has missing original file: %s', item.localImageName)
            }
          } catch (error) {
            console.warn('Cannot check file status for: %s', item.localImageName, error)
          }
        }
      }
    }
  } catch (error) {
    // Log only: the stored queue must survive a transient read failure.
    console.error('initPendingUploads error', error)
  }
}
