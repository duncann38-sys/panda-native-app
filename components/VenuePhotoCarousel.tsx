import { Image } from 'expo-image';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  NativeScrollEvent,
  NativeSyntheticEvent,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useColors } from '@/hooks/useColors';
import { PHOTO_LOAD_TIMEOUT_MS, photoLoadTimeoutAction } from '@/utils/photo-load-recovery';
import type { VenuePhotoCachePolicy, VenuePhotoItem, VenuePhotoRequestPriority } from './VenuePhoto';

function isTransientPhotoError(event: unknown): boolean {
  if (typeof event === 'string') return /\b429\b|\b5\d{2}\b|network|timeout|timed out|connection|reset|temporar/i.test(event);
  if (!event || typeof event !== 'object') return true;
  const payload = event as { error?: unknown; nativeEvent?: { error?: unknown } };
  const message = payload.nativeEvent?.error ?? payload.error;
  if (typeof message !== 'string' || !message.trim()) return true;
  return /\b429\b|\b5\d{2}\b|network|timeout|timed out|connection|reset|temporar/i.test(message);
}

function PhotoSlide({
  photo,
  venueName,
  venueId,
  index,
  photoCount,
  active,
  contentFit,
  showPreview,
  transition,
  cachePolicy,
  requestPriority,
  onLoad,
  onFailure,
}: {
  photo: VenuePhotoItem;
  venueName: string;
  venueId: string;
  index: number;
  photoCount: number;
  active: boolean;
  contentFit: 'cover' | 'contain';
  showPreview: boolean;
  transition: number;
  cachePolicy: VenuePhotoCachePolicy;
  requestPriority: VenuePhotoRequestPriority;
  onLoad: () => void;
  onFailure: () => void;
}) {
  const colors = useColors();
  const [usingFallback, setUsingFallback] = useState(false);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [retryKey, setRetryKey] = useState(0);
  const retryCount = useRef(0);
  const retryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const loadTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onFailureRef = useRef(onFailure);
  const uri = usingFallback && photo.fallbackUri ? photo.fallbackUri : photo.uri;
  const previewUri = showPreview && photo.previewUri && photo.previewUri !== uri
    ? photo.previewUri
    : undefined;

  useEffect(() => {
    onFailureRef.current = onFailure;
  }, [onFailure]);

  useEffect(() => {
    retryCount.current = 0;
    if (retryTimer.current) clearTimeout(retryTimer.current);
    retryTimer.current = null;
    setUsingFallback(false);
    setFailed(false);
    setLoading(true);
    setRetryKey(0);
  }, [photo.uri, photo.fallbackUri]);

  useEffect(() => {
    setLoading(true);
    if (loadTimeout.current) clearTimeout(loadTimeout.current);
    loadTimeout.current = setTimeout(() => {
      loadTimeout.current = null;
      const canUseFallback = Boolean(photo.fallbackUri && photo.fallbackUri !== photo.uri);
      if (photoLoadTimeoutAction(canUseFallback, usingFallback) === 'fallback' && photo.fallbackUri) {
        setUsingFallback(true);
        return;
      }
      setLoading(false);
      setFailed(true);
      onFailureRef.current();
    }, PHOTO_LOAD_TIMEOUT_MS);
    return () => {
      if (loadTimeout.current) clearTimeout(loadTimeout.current);
      loadTimeout.current = null;
    };
  }, [uri, retryKey, usingFallback, photo.uri, photo.fallbackUri]);

  useEffect(() => () => {
    if (retryTimer.current) clearTimeout(retryTimer.current);
    if (loadTimeout.current) clearTimeout(loadTimeout.current);
  }, []);

  const clearLoadTimeout = () => {
    if (loadTimeout.current) clearTimeout(loadTimeout.current);
    loadTimeout.current = null;
  };

  const retry = () => {
    clearLoadTimeout();
    if (retryTimer.current) clearTimeout(retryTimer.current);
    retryTimer.current = null;
    retryCount.current = 0;
    setUsingFallback(false);
    setFailed(false);
    setLoading(true);
    setRetryKey(value => value + 1);
  };

  return (
    <View style={[styles.page, { backgroundColor: 'transparent' }]}>
      {previewUri ? (
        <Image
          testID={'venue-photo-preview-' + venueId + '-' + index}
          source={{ uri: previewUri }}
          cachePolicy={cachePolicy}
          priority={active ? requestPriority : 'low'}
          contentFit={contentFit}
          transition={0}
          recyclingKey={venueName + '-preview-' + index}
          accessible={false}
          pointerEvents="none"
          style={StyleSheet.absoluteFillObject}
        />
      ) : null}
      <Image
        key={uri + '-' + retryKey}
        testID={'venue-photo-image-' + venueId + '-' + index}
        source={{ uri }}
        cachePolicy={cachePolicy}
        priority={active ? requestPriority : 'low'}
        contentFit={contentFit}
        transition={transition}
        recyclingKey={venueName + '-' + index}
        accessibilityLabel={venueName + ' photo ' + (index + 1) + ' of ' + photoCount}
        onLoadStart={() => setLoading(true)}
        onLoad={() => {
          clearLoadTimeout();
          setLoading(false);
          onLoad();
        }}
        onError={event => {
          if (photo.fallbackUri && photo.fallbackUri !== photo.uri && !usingFallback) {
            clearLoadTimeout();
            setUsingFallback(true);
            setLoading(true);
            return;
          }
          if (isTransientPhotoError(event) && retryCount.current < 1) {
            retryCount.current += 1;
            setLoading(true);
            retryTimer.current = setTimeout(() => {
              retryTimer.current = null;
              setRetryKey(value => value + 1);
            }, 300);
            return;
          }
          clearLoadTimeout();
          setLoading(false);
          setFailed(true);
          onFailure();
        }}
        style={StyleSheet.absoluteFillObject}
      />
      {active && loading && !failed ? (
        <View pointerEvents="none" testID={'venue-photo-loading-' + venueId + '-' + index} style={[StyleSheet.absoluteFillObject, styles.loadingOverlay]}>
          <ActivityIndicator size="small" color={colors.green700} accessibilityLabel="Loading venue photo" />
        </View>
      ) : null}
      {active && failed ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={'Retry ' + venueName + ' photo'}
          onPress={retry}
          style={[StyleSheet.absoluteFillObject, styles.failure, { backgroundColor: 'transparent' }]}
        >
          <Text style={styles.failureText}>Photo unavailable · Tap to retry</Text>
        </Pressable>
      ) : null}
    </View>
  );
}
export function VenuePhotoCarousel({
  venueId,
  venueName,
  photos,
  height,
  contentFit = 'cover',
  showPreview = false,
  transition = 160,
  cachePolicy = 'memory',
  requestPriority = 'high',
  prefetchAdjacentPhotos = false,
  showPagination = true,
  onFirstPhotoLoad,
  onIndexChange,
}: {
  venueId: string;
  venueName: string;
  photos: VenuePhotoItem[];
  height: number;
  contentFit?: 'cover' | 'contain';
  showPreview?: boolean;
  transition?: number;
  cachePolicy?: VenuePhotoCachePolicy;
  requestPriority?: VenuePhotoRequestPriority;
  prefetchAdjacentPhotos?: boolean;
  showPagination?: boolean;
  onFirstPhotoLoad?: () => void;
  onIndexChange?: (index: number) => void;
}) {
  const colors = useColors();
  const scrollRef = useRef<ScrollView>(null);
  const prefetchedPhotoUris = useRef(new Set<string>());
  const loadedPhotoUris = useRef(new Set<string>());
  const activeIndexRef = useRef(0);
  const photoSignature = photos.map(photo => photo.uri).join('|');
  const [containerWidth, setContainerWidth] = useState(0);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [underlayIndex, setUnderlayIndex] = useState<number | null>(null);

  const preloadAdjacentPhotos = useCallback((photoIndex: number) => {
    if (!prefetchAdjacentPhotos) return;
    for (const adjacentIndex of [photoIndex - 1, photoIndex + 1]) {
      const uri = photos[adjacentIndex]?.uri;
      if (!uri || prefetchedPhotoUris.current.has(uri)) continue;
      prefetchedPhotoUris.current.add(uri);
      void Image.prefetch(uri, cachePolicy).then((loaded) => {
        if (!loaded) prefetchedPhotoUris.current.delete(uri);
      }).catch(() => prefetchedPhotoUris.current.delete(uri));
    }
  }, [cachePolicy, photos, prefetchAdjacentPhotos]);

  useEffect(() => {
    prefetchedPhotoUris.current.clear();
    loadedPhotoUris.current.clear();
    activeIndexRef.current = 0;
    setSelectedIndex(0);
    setUnderlayIndex(null);
  }, [venueId, photoSignature]);

  useEffect(() => {
    const currentUri = photos[selectedIndex]?.uri;
    if (currentUri && loadedPhotoUris.current.has(currentUri)) {
      preloadAdjacentPhotos(selectedIndex);
    }
  }, [photos, preloadAdjacentPhotos, selectedIndex]);

  const handlePhotoLoad = useCallback((index: number) => {
    const uri = photos[index]?.uri;
    if (!uri) return;
    loadedPhotoUris.current.add(uri);
    if (index === activeIndexRef.current) {
      setUnderlayIndex(null);
    }
    if (index === 0) onFirstPhotoLoad?.();
    if (index === selectedIndex) preloadAdjacentPhotos(index);
  }, [onFirstPhotoLoad, photos, preloadAdjacentPhotos, selectedIndex]);

  const handlePhotoFailure = useCallback((index: number) => {
    if (index === activeIndexRef.current) setUnderlayIndex(null);
  }, []);

  const selectPageFromOffset = useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (!containerWidth || !photos.length) return;
    const next = Math.max(0, Math.min(
      photos.length - 1,
      Math.round(event.nativeEvent.contentOffset.x / containerWidth),
    ));
    if (activeIndexRef.current !== next) {
      const incomingUri = photos[next]?.uri;
      setUnderlayIndex(incomingUri && loadedPhotoUris.current.has(incomingUri)
        ? null
        : activeIndexRef.current);
      activeIndexRef.current = next;
      setSelectedIndex(next);
      onIndexChange?.(next);
    }
  }, [containerWidth, onIndexChange, photos.length]);

  const goToPhoto = useCallback((index: number) => {
    const target = Math.max(0, Math.min(photos.length - 1, index));
    if (activeIndexRef.current !== target) {
      const incomingUri = photos[target]?.uri;
      setUnderlayIndex(incomingUri && loadedPhotoUris.current.has(incomingUri)
        ? null
        : activeIndexRef.current);
      activeIndexRef.current = target;
      setSelectedIndex(target);
      onIndexChange?.(target);
    }
    if (containerWidth) {
      scrollRef.current?.scrollTo({ x: target * containerWidth, y: 0, animated: true });
    }
  }, [containerWidth, onIndexChange, photos.length]);

  return (
    <View
      testID={`venue-photo-carousel-${venueId}`}
      accessibilityLabel={`${venueName} photos`}
      onLayout={event => {
        const nextWidth = event.nativeEvent.layout.width;
        if (nextWidth > 0 && nextWidth !== containerWidth) setContainerWidth(nextWidth);
      }}
      style={[styles.shell, { height, backgroundColor: 'transparent' }]}
    >
      {underlayIndex !== null && photos[underlayIndex] ? (
        <Image
          testID={`venue-photo-underlay-${venueId}`}
          source={{ uri: photos[underlayIndex].uri }}
          cachePolicy={cachePolicy}
          priority={requestPriority}
          contentFit={contentFit}
          transition={0}
          accessible={false}
          pointerEvents="none"
          style={StyleSheet.absoluteFillObject}
        />
      ) : null}
      {containerWidth > 0 ? (
        <ScrollView
          ref={scrollRef}
          horizontal
          pagingEnabled
          bounces={false}
          directionalLockEnabled
          nestedScrollEnabled
          decelerationRate="fast"
          showsHorizontalScrollIndicator={false}
          scrollEventThrottle={16}
          onScroll={selectPageFromOffset}
          onMomentumScrollEnd={selectPageFromOffset}
          style={styles.track}
        >
          {photos.map((photo, index) => (
            <View
              key={`${photo.uri}-${index}`}
              style={{ width: containerWidth, height }}
            >
              {Math.abs(index - selectedIndex) <= (prefetchAdjacentPhotos ? 1 : 0) ? (
                <PhotoSlide
                  photo={photo}
                  venueName={venueName}
                  venueId={venueId}
                  index={index}
                  photoCount={photos.length}
                  active={index === selectedIndex}
                  contentFit={contentFit}
                  showPreview={showPreview}
                  transition={transition}
                  cachePolicy={cachePolicy}
                  requestPriority={requestPriority}
                  onLoad={() => handlePhotoLoad(index)}
                  onFailure={() => handlePhotoFailure(index)}
                />
              ) : null}
            </View>
          ))}
        </ScrollView>
      ) : null}
      {showPagination && photos.length > 1 ? (
        <View
          accessibilityLabel={`Photo ${selectedIndex + 1} of ${photos.length}`}
          style={[styles.pagination, { backgroundColor: colors.photoOverlay }]}
        >
          {photos.map((_, index) => (
            <Pressable
              key={`photo-dot-${index}`}
              testID={`venue-photo-dot-${venueId}-${index}`}
              accessibilityRole="button"
              accessibilityLabel={`Show photo ${index + 1} of ${photos.length}`}
              accessibilityState={{ selected: index === selectedIndex }}
              onPress={event => {
                event.stopPropagation();
                goToPhoto(index);
              }}
              style={styles.dotTarget}
            >
              <View
                style={[
                  styles.dot,
                  index === selectedIndex && styles.activeDot,
                  {
                    backgroundColor: colors.primaryForeground,
                    opacity: index === selectedIndex ? 1 : 0.56,
                  },
                ]}
              />
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  shell: {
    overflow: 'hidden',
    position: 'relative',
    width: '100%',
  },
  track: {
    flex: 1,
  },
  page: {
    flex: 1,
    overflow: 'hidden',
    position: 'relative',
    width: '100%',
  },
  loadingOverlay: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  failure: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  failureText: {
    backgroundColor: '#0009',
    borderRadius: 8,
    color: '#fff',
    fontSize: 10,
    overflow: 'hidden',
    paddingHorizontal: 6,
    paddingVertical: 4,
  },
  pagination: {
    alignItems: 'center',
    alignSelf: 'center',
    borderRadius: 999,
    bottom: 5,
    flexDirection: 'row',
    gap: 1,
    justifyContent: 'center',
    paddingHorizontal: 4,
    position: 'absolute',
  },
  dotTarget: {
    alignItems: 'center',
    height: 22,
    justifyContent: 'center',
    width: 14,
  },
  dot: {
    borderRadius: 99,
    height: 4,
    width: 4,
  },
  activeDot: {
    width: 10,
  },
});
