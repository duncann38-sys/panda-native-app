import { Image } from 'expo-image';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';
import { useColors } from '@/hooks/useColors';
import type { VenuePhotoItem } from './VenuePhoto';
import {
  completeGalleryPhotoLoad,
  createGalleryTransition,
  failGalleryPhotoLoad,
  gallerySwipeTargetIndex,
  requestGalleryPhoto,
  selectedGalleryPhotoIndex,
  visibleGalleryPhotoIndex,
} from '@/utils/gallery-transition';

function isTransientPhotoError(event: unknown): boolean {
  if (typeof event === 'string') return /\b429\b|\b5\d{2}\b|network|timeout|timed out|connection|reset|temporar/i.test(event);
  if (!event || typeof event !== 'object') return true;
  const payload = event as { error?: unknown; nativeEvent?: { error?: unknown } };
  const message = payload.nativeEvent?.error ?? payload.error;
  if (typeof message !== 'string' || !message.trim()) return true;
  return /\b429\b|\b5\d{2}\b|network|timeout|timed out|connection|reset|temporar/i.test(message);
}

function PhotoLayer({
  uri,
  venueName,
  photoIndex,
  photoCount,
  visible,
  backgroundColor,
  transition,
  cachePolicy,
  onLoad,
  onError,
}: {
  uri: string;
  venueName: string;
  photoIndex: number;
  photoCount: number;
  visible: boolean;
  backgroundColor: string;
  transition: number;
  cachePolicy: 'none' | 'memory';
  onLoad: () => void;
  onError: (event: unknown) => void;
}) {
  const opacity = useSharedValue(visible ? 1 : 0);
  const animatedStyle = useAnimatedStyle(() => ({ opacity: opacity.value }));

  useEffect(() => {
    opacity.value = withTiming(visible ? 1 : 0, { duration: visible ? transition : 0 });
  }, [opacity, transition, visible]);

  return (
    <Animated.View
      pointerEvents="none"
      style={[StyleSheet.absoluteFillObject, { backgroundColor }, animatedStyle]}
    >
      <Image
        source={{ uri }}
        cachePolicy={cachePolicy}
        priority="high"
        contentFit="cover"
        transition={0}
        recyclingKey={`${venueName}-${photoIndex}`}
        accessibilityLabel={`${venueName} photo ${photoIndex + 1} of ${photoCount}`}
        onLoad={onLoad}
        onError={onError}
        style={StyleSheet.absoluteFillObject}
      />
    </Animated.View>
  );
}

export function VenuePhotoCarousel({
  venueId,
  venueName,
  photos,
  height,
  backgroundColor,
  transition = 180,
  prefetchAdjacentPhotos = false,
  showPagination = true,
}: {
  venueId: string;
  venueName: string;
  photos: VenuePhotoItem[];
  height: number;
  backgroundColor: string;
  transition?: number;
  prefetchAdjacentPhotos?: boolean;
  showPagination?: boolean;
}) {
  const photoSignature = useMemo(() => photos.map(photo => photo.uri).join('|'), [photos]);
  const colors = useColors();
  const [transitionState, setTransitionState] = useState(() =>
    createGalleryTransition(photos.length ? 0 : null));
  const transitionRef = useRef(transitionState);
  const [fallbackSlots, setFallbackSlots] = useState<[boolean, boolean]>([false, false]);
  const [retryKeys, setRetryKeys] = useState<[number, number]>([0, 0]);
  const [failedIndex, setFailedIndex] = useState<number | null>(null);
  const retryCounts = useRef<[number, number]>([0, 0]);
  const retryTimers = useRef<[ReturnType<typeof setTimeout> | null, ReturnType<typeof setTimeout> | null]>([null, null]);
  const prefetchedPhotoUris = useRef(new Set<string>());
  const swipeStartIndex = useRef<number | null>(null);
  const requestedSwipeTarget = useRef<number | null>(null);

  const updateTransition = useCallback((next: ReturnType<typeof createGalleryTransition>) => {
    transitionRef.current = next;
    setTransitionState(next);
  }, []);

  useEffect(() => {
    const initial = createGalleryTransition(photos.length ? 0 : null);
    transitionRef.current = initial;
    setTransitionState(initial);
    setFallbackSlots([false, false]);
    setRetryKeys([0, 0]);
    setFailedIndex(null);
    retryCounts.current = [0, 0];
    prefetchedPhotoUris.current.clear();
    return () => {
      retryTimers.current.forEach(timer => timer && clearTimeout(timer));
    };
  }, [venueId, photoSignature, photos.length]);

  const movePhoto = useCallback((target: number) => {
    const current = transitionRef.current;
    const updated = requestGalleryPhoto(current, target, photos.length);
    if (updated === current) return;
    updateTransition(updated);
    setFailedIndex(null);
    if (updated.pendingSlot === null && updated.visibleSlot !== current.visibleSlot) {
      setFallbackSlots(currentFallbacks => {
        const nextFallbacks: [boolean, boolean] = [...currentFallbacks];
        nextFallbacks[updated.visibleSlot] = false;
        return nextFallbacks;
      });
      retryCounts.current[updated.visibleSlot] = 0;
    }
    if (updated.pendingSlot !== null) {
      const slot = updated.pendingSlot;
      setFallbackSlots(currentFallbacks => {
        const nextFallbacks: [boolean, boolean] = [...currentFallbacks];
        nextFallbacks[slot] = false;
        return nextFallbacks;
      });
      retryCounts.current[slot] = 0;
    }
  }, [photos.length, updateTransition]);

  const preloadAdjacentPhotos = useCallback((photoIndex: number) => {
    if (!prefetchAdjacentPhotos) return;
    for (const adjacentIndex of [photoIndex - 1, photoIndex + 1]) {
      const uri = photos[adjacentIndex]?.uri;
      if (!uri || prefetchedPhotoUris.current.has(uri)) continue;
      prefetchedPhotoUris.current.add(uri);
      void Image.prefetch(uri, 'memory').then((loaded) => {
        if (!loaded) prefetchedPhotoUris.current.delete(uri);
      }).catch(() => prefetchedPhotoUris.current.delete(uri));
    }
  }, [photos, prefetchAdjacentPhotos]);

  const handleLoad = useCallback((slot: 0 | 1, photoIndex: number, requestId: number) => {
    const current = transitionRef.current;
    if (current.photoIndexes[slot] !== photoIndex || current.requestIds[slot] !== requestId) return;
    preloadAdjacentPhotos(photoIndex);
    retryCounts.current[slot] = 0;
    const timer = retryTimers.current[slot];
    if (timer) clearTimeout(timer);
    retryTimers.current[slot] = null;
    if (current.pendingSlot === slot) {
      updateTransition(completeGalleryPhotoLoad(current, slot, photoIndex, requestId));
      setFailedIndex(null);
    }
  }, [preloadAdjacentPhotos, updateTransition]);

  const handleError = useCallback((slot: 0 | 1, photoIndex: number, requestId: number, event: unknown) => {
    const current = transitionRef.current;
    if (current.photoIndexes[slot] !== photoIndex || current.requestIds[slot] !== requestId) return;
    const photo = photos[photoIndex];
    if (photo?.fallbackUri && photo.fallbackUri !== photo.uri && !fallbackSlots[slot]) {
      setFallbackSlots(currentFallbacks => {
        const nextFallbacks: [boolean, boolean] = [...currentFallbacks];
        nextFallbacks[slot] = true;
        return nextFallbacks;
      });
      return;
    }
    if (isTransientPhotoError(event) && retryCounts.current[slot] < 1) {
      retryCounts.current[slot] += 1;
      retryTimers.current[slot] = setTimeout(() => {
        retryTimers.current[slot] = null;
        setRetryKeys(currentKeys => {
          const nextKeys: [number, number] = [...currentKeys];
          nextKeys[slot] += 1;
          return nextKeys;
        });
      }, 300);
      return;
    }
    setFailedIndex(photoIndex);
    if (current.pendingSlot === slot) {
      updateTransition(failGalleryPhotoLoad(current, slot, photoIndex, requestId));
    }
  }, [fallbackSlots, photos, updateTransition]);

  const activeIndex = visibleGalleryPhotoIndex(transitionState);
  const selectedIndex = selectedGalleryPhotoIndex(transitionState);
  const activePhoto = activeIndex === null ? undefined : photos[activeIndex];
  const panResponder = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => false,
    onMoveShouldSetPanResponder: (_event, gesture) =>
      Math.abs(gesture.dx) > 18 && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.2,
    onMoveShouldSetPanResponderCapture: (_event, gesture) =>
      Math.abs(gesture.dx) > 18 && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.2,
    onPanResponderGrant: () => {
      const current = transitionRef.current;
      swipeStartIndex.current = selectedGalleryPhotoIndex(current)
        ?? visibleGalleryPhotoIndex(current)
        ?? 0;
      requestedSwipeTarget.current = null;
    },
    onPanResponderMove: (_event, gesture) => {
      const startIndex = swipeStartIndex.current;
      if (startIndex === null) return;
      const target = gallerySwipeTargetIndex(startIndex, gesture.dx, photos.length);
      if (target === null) {
        if (requestedSwipeTarget.current !== null) {
          requestedSwipeTarget.current = null;
          movePhoto(startIndex);
        }
        return;
      }
      if (requestedSwipeTarget.current === target) return;
      requestedSwipeTarget.current = target;
      movePhoto(target);
    },
    onPanResponderRelease: (_event, gesture) => {
      const current = transitionRef.current;
      const startIndex = swipeStartIndex.current
        ?? selectedGalleryPhotoIndex(current)
        ?? visibleGalleryPhotoIndex(current)
        ?? 0;
      const target = gallerySwipeTargetIndex(startIndex, gesture.dx, photos.length);
      const requestedTarget = requestedSwipeTarget.current;
      swipeStartIndex.current = null;
      requestedSwipeTarget.current = null;
      if (target !== requestedTarget) movePhoto(target ?? startIndex);
    },
    onPanResponderTerminate: () => {
      const startIndex = swipeStartIndex.current;
      if (startIndex !== null && requestedSwipeTarget.current !== null) movePhoto(startIndex);
      swipeStartIndex.current = null;
      requestedSwipeTarget.current = null;
    },
    onPanResponderTerminationRequest: () => false,
  }), [movePhoto, photos.length]);

  const retryActivePhoto = () => {
    if (failedIndex !== activeIndex || activeIndex === null) return;
    const slot = transitionState.visibleSlot;
    setFailedIndex(null);
    setFallbackSlots(currentFallbacks => {
      const nextFallbacks: [boolean, boolean] = [...currentFallbacks];
      nextFallbacks[slot] = false;
      return nextFallbacks;
    });
    retryCounts.current[slot] = 0;
    setRetryKeys(currentKeys => {
      const nextKeys: [number, number] = [...currentKeys];
      nextKeys[slot] += 1;
      return nextKeys;
    });
  };

  return (
    <View
      {...panResponder.panHandlers}
      testID={`venue-photo-carousel-${venueId}`}
      accessibilityLabel={`${venueName} photos`}
      style={[styles.shell, { height, backgroundColor }]}
    >
      {transitionState.photoIndexes.map((photoIndex, rawSlot) => {
        if (photoIndex === null) return null;
        const slot = rawSlot as 0 | 1;
        const photo = photos[photoIndex];
        if (!photo) return null;
        const uri = fallbackSlots[slot] && photo.fallbackUri ? photo.fallbackUri : photo.uri;
        const requestId = transitionState.requestIds[slot];
        return (
          <PhotoLayer
            key={`photo-slot-${slot}-${requestId}-${retryKeys[slot]}`}
            uri={uri}
            venueName={venueName}
            photoIndex={photoIndex}
            photoCount={photos.length}
            visible={slot === transitionState.visibleSlot}
            backgroundColor={backgroundColor}
            transition={transition}
            cachePolicy={prefetchAdjacentPhotos ? 'memory' : 'none'}
            onLoad={() => handleLoad(slot, photoIndex, requestId)}
            onError={event => handleError(slot, photoIndex, requestId, event)}
          />
        );
      })}
      {failedIndex === activeIndex && activePhoto ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Retry ${venueName} photo`}
          onPress={retryActivePhoto}
          style={[StyleSheet.absoluteFillObject, styles.failure, { backgroundColor }]}
        >
          <Text style={styles.failureText}>Photo unavailable · Tap to retry</Text>
        </Pressable>
      ) : null}
      {showPagination && photos.length > 1 && selectedIndex !== null ? (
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
                movePhoto(index);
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
