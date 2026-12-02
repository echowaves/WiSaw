import React, { useState, useRef, useCallback, useEffect } from 'react'
import { View, FlatList, ActivityIndicator, Pressable, StyleSheet } from 'react-native'
import FontAwesome5 from '@react-native-vector-icons/fontawesome5'
import CachedImage from 'expo-cached-image'
import * as Crypto from 'expo-crypto'

import * as CONST from '../../consts'

const isValidImageUri = (uri) => {
  return uri && typeof uri === 'string' && (uri.startsWith('http://') || uri.startsWith('https://'))
}

const WavePhotoStrip = ({ initialPhotos = [], fetchFn, theme, onPhotoPress, onPhotoLongPress, selectionMode, selected = new Set(), onPhotoToggle }) => {
  const [photos, setPhotos] = useState(initialPhotos)
  const [pageNumber, setPageNumber] = useState(-1)
  const [batch] = useState(() => Crypto.randomUUID())
  const [noMoreData, setNoMoreData] = useState(!fetchFn)
  const [loading, setLoading] = useState(false)
  const stopLoading = useRef(false)
  const flatListRef = useRef(null)
  // Only enable auto-scroll after the user physically scrolls (detected by momentum)
  const userHasScrolled = useRef(false)
  const [autoScrollTrigger, setAutoScrollTrigger] = useState(false)
  const prevInitialPhotosRef = useRef(initialPhotos)

  // Sync internal photos state when initialPhotos prop changes (prevents stale state after refresh)
  // Only reset pagination if the initialPhotos array is actually different (not just a new reference or reordering)
  useEffect(() => {
    // Compare by set of IDs to handle different ordering
    const prevIds = new Set(prevInitialPhotosRef.current.map(p => p.id))
    const currentIds = new Set(initialPhotos.map(p => p.id))

    // Check 1: Check if IDs changed (new/removed photos)
    let isNewPhotos = initialPhotos.length === 0 || // Empty array always triggers reset
      initialPhotos.length !== prevInitialPhotosRef.current.length ||
      initialPhotos.some(p => !prevIds.has(p.id)) ||
      prevInitialPhotosRef.current.some(p => !currentIds.has(p.id))

    // Check 2: Also check if timestamps changed (reordered photos)
    if (!isNewPhotos && prevInitialPhotosRef.current.length > 0) {
      const prevMap = new Map(prevInitialPhotosRef.current.map(p => [p.id, p.updatedAt]))
      isNewPhotos = initialPhotos.some(p => {
        const prevTs = prevMap.get(p.id)
        return prevTs && prevTs !== p.updatedAt
      })
    }

    if (isNewPhotos) {
      setPhotos(initialPhotos)
      setPageNumber(-1)
      setNoMoreData(false)
      stopLoading.current = false
      userHasScrolled.current = false
      setAutoScrollTrigger(false)
      prevInitialPhotosRef.current = initialPhotos
    }
  }, [initialPhotos])

  useEffect(() => {
    if (autoScrollTrigger) {
      flatListRef.current?.scrollToEnd({ animated: false })
      setAutoScrollTrigger(false)
    }
  }, [autoScrollTrigger])

  const handleLoadMore = useCallback(async () => {
    if (!fetchFn || noMoreData || stopLoading.current) return
    stopLoading.current = true
    setLoading(true)
    try {
      const nextPage = pageNumber + 1
      const result = await fetchFn(nextPage, batch)
      const fetched = result.photos || []
      setPhotos(prev => {
        const existingIds = new Set(prev.map(p => p.id))
        const newPhotos = fetched.filter(p => !existingIds.has(p.id))
        return [...prev, ...newPhotos]
      })
      // Only auto-scroll if user has physically scrolled (prevents mount-triggered scrolls)
      if (userHasScrolled.current) {
        setAutoScrollTrigger(true)
      }
      setPageNumber(nextPage)
      if (result.noMoreData) {
        setNoMoreData(true)
      }
    } catch (err) {
      console.error('WavePhotoStrip load error:', err)
    } finally {
      stopLoading.current = false
      setLoading(false)
    }
  }, [fetchFn, noMoreData, pageNumber, batch])

  if (photos.length === 0 && !fetchFn) {
    return (
      <View style={[styles.placeholder, { backgroundColor: theme.INTERACTIVE_BACKGROUND }]}>
        <FontAwesome5 name='water' iconStyle='solid' size={32} color={theme.TEXT_SECONDARY} />
      </View>
    )
  }

  const renderItem = ({ item, index }) => {
    if (!isValidImageUri(item.thumbUrl)) {
      return <View style={[styles.thumbnail, { backgroundColor: theme.INTERACTIVE_BACKGROUND }]} />
    }
    const image = (
      <CachedImage
        source={{ uri: item.thumbUrl }}
        cacheKey={`${item.id}-thumb`}
        style={styles.thumbnail}
        resizeMode='cover'
      />
    )
    // Selection mode: render a checkbox overlay and route taps through onPhotoToggle
    if (selectionMode && onPhotoToggle) {
      const isSelected = selected.has(item.id)
      return (
        <Pressable
          onPress={() => onPhotoToggle(item.id)}
          style={styles.selectionWrap}
        >
          {image}
          {isSelected
            ? (
              <View style={[styles.checkBadge, styles.checkBadgeSelected]}>
                <FontAwesome5 name='check-square' iconStyle='solid' size={18} color='#FFFFFF' />
              </View>
              )
            : (
              <View style={[styles.checkBadge, styles.checkBadgeUnchecked]}>
                <FontAwesome5 name='square' iconStyle='regular' size={18} color='#FFFFFF' />
              </View>
              )}
        </Pressable>
      )
    }
    if (onPhotoPress || onPhotoLongPress) {
      return (
        <Pressable
          onPress={onPhotoPress ? () => onPhotoPress(item, index) : undefined}
          onLongPress={onPhotoLongPress ? () => onPhotoLongPress(item) : undefined}
        >
          {image}
        </Pressable>
      )
    }
    return image
  }

  return (
    <FlatList
      ref={flatListRef}
      data={photos}
      renderItem={renderItem}
      keyExtractor={item => `${item.id}`}
      horizontal
      showsHorizontalScrollIndicator={false}
      onEndReached={handleLoadMore}
      onEndReachedThreshold={0.5}
      onMomentumScrollEnd={() => { userHasScrolled.current = true }}
      contentContainerStyle={styles.stripContent}
      ListFooterComponent={loading ? <ActivityIndicator size='small' color={CONST.MAIN_COLOR} style={styles.loader} /> : null}
    />
  )
}

const styles = StyleSheet.create({
  placeholder: {
    height: 80,
    alignItems: 'center',
    justifyContent: 'center'
  },
  thumbnail: {
    width: 80,
    height: 80,
    borderRadius: 8,
    marginRight: 6
  },
  selectionWrap: {
    position: 'relative',
    width: 80,
    height: 80,
    marginRight: 6
  },
  checkBadge: {
    position: 'absolute',
    top: 4,
    right: 4,
    width: 22,
    height: 22,
    borderRadius: 4,
    alignItems: 'center',
    justifyContent: 'center'
  },
  checkBadgeSelected: {
    backgroundColor: '#007AFF'
  },
  checkBadgeUnchecked: {
    backgroundColor: 'rgba(0,0,0,0.35)',
    borderWidth: 2,
    borderColor: '#007AFF'
  },
  stripContent: {
    paddingHorizontal: 4
  },
  loader: {
    width: 40,
    height: 80,
    justifyContent: 'center'
  }
})

export default WavePhotoStrip
