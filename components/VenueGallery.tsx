import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Image } from 'expo-image';
import Animated, {
  cancelAnimation,
  interpolate,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import {
  ActivityIndicator,
  BackHandler,
  PanResponder,
  Platform,
  Pressable,
  StatusBar,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { PandaIcon } from './PandaIcon';
import { useColors } from '@/hooks/useColors';
import { useVenueCardDesign } from '@/hooks/useVenueCardDesign';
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

function photoUriAtSize(uri: string, dimension: number) {
  if (!uri.includes('/api/place-photo') && !uri.includes('/api/partner/venues/')) return uri;
  const maxParameter = /([?&]max=)\d+/;
  if (maxParameter.test(uri)) return uri.replace(maxParameter, `$1${dimension}`);
  return `${uri}${uri.includes('?') ? '&' : '?'}max=${dimension}`;
}

function creditName(value: unknown): string {
  if (typeof value === 'string') return value === '[object Object]' ? '' : value;
  if (Array.isArray(value)) return value.map(creditName).filter(Boolean).join(', ');
  if (!value || typeof value !== 'object') return '';
  const fields = value as Record<string, unknown>;
  return creditName(fields.displayName || fields.label || fields.name || fields.text || fields.authorAttributions);
}

function clampGalleryIndex(value: number, photoCount: number): number {
  return Math.max(0, Math.min(Math.max(0, photoCount - 1), value));
}

export function VenueGallery({
  photos,
  venueName,
  heroCaption,
  heroHeight,
  initialIndex,
  visible,
  onOpen,
  onClose,
}: {
  photos: VenuePhotoItem[];
  venueName: string;
  heroCaption: string;
  heroHeight: number;
  initialIndex: number;
  visible: boolean;
  onOpen: () => void;
  onClose: () => void;
}) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const colors = useColors();
  const { cardColors, fonts } = useVenueCardDesign('light');
  const photoSignature = useMemo(() => photos.map(photo => photo.uri).join('|'), [photos]);
  const [transitionState, setTransitionState] = useState(() =>
    createGalleryTransition(photos.length ? clampGalleryIndex(initialIndex, photos.length) : null));
  const transitionRef = useRef(transitionState);
  const [fallbackSlots, setFallbackSlots] = useState<[boolean, boolean]>([false, false]);
  const [loadedIndex, setLoadedIndex] = useState<number | null>(null);
  const [failedIndex, setFailedIndex] = useState<number | null>(null);
  const [retryKeys, setRetryKeys] = useState<[number, number]>([0, 0]);
  const prefetchedPhotoUris = useRef(new Set<string>());
  const swipeStartIndex = useRef<number | null>(null);
  const requestedSwipeTarget = useRef<number | null>(null);
  const [expanded, setExpanded] = useState(visible);
  const expandProgress = useSharedValue(visible ? 1 : 0);
  const android = Platform.OS === 'android';
  const top = Math.max(insets.top, android ? StatusBar.currentHeight || 24 : 0) + 16;
  const bottom = Math.max(insets.bottom, android ? 20 : 0);
  const frameAnimatedStyle = useAnimatedStyle(() => ({
    height: interpolate(expandProgress.value, [0, 1], [heroHeight, height]),
    borderRadius: interpolate(expandProgress.value, [0, 1], [16, 0]),
  }));
  const imageStageAnimatedStyle = useAnimatedStyle(() => ({
    top: interpolate(expandProgress.value, [0, 1], [0, top + 50]),
    bottom: interpolate(expandProgress.value, [0, 1], [0, bottom + 94]),
  }));
  const activeIndex = visibleGalleryPhotoIndex(transitionState);
  const selectedIndex = selectedGalleryPhotoIndex(transitionState);
  const activePhoto = activeIndex === null ? undefined : photos[activeIndex];
  const credit = creditName(activePhoto?.attribution);
  const loading = Boolean(visible && activePhoto && (
    transitionState.pendingSlot === null
    && loadedIndex !== activeIndex
    && failedIndex !== activeIndex
  ));

  useEffect(() => {
    prefetchedPhotoUris.current.clear();
  }, [photoSignature]);

  useEffect(() => {
    expandProgress.value = withTiming(visible ? 1 : 0, { duration: visible ? 260 : 220 }, (finished) => {
      if (finished) runOnJS(setExpanded)(visible);
    });
    return () => cancelAnimation(expandProgress);
  }, [expandProgress, visible]);

  useEffect(() => {
    if (!visible || Platform.OS !== 'android') return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      onClose();
      return true;
    });
    return () => subscription.remove();
  }, [onClose, visible]);

  const updateTransition = useCallback((next: ReturnType<typeof createGalleryTransition>) => {
    transitionRef.current = next;
    setTransitionState(next);
  }, []);

  const movePhoto = useCallback((next: number) => {
    const current = transitionRef.current;
    const updated = requestGalleryPhoto(current, next, photos.length);
    if (updated === current) return;
    updateTransition(updated);
    setFailedIndex(null);
    if (updated.pendingSlot === null && updated.visibleSlot !== current.visibleSlot) {
      const reusedIndex = visibleGalleryPhotoIndex(updated);
      if (reusedIndex !== null) setLoadedIndex(reusedIndex);
    }
    if (updated.pendingSlot !== null) {
      const slot = updated.pendingSlot;
      setFallbackSlots((currentFallbacks) => {
        const nextFallbacks: [boolean, boolean] = [...currentFallbacks];
        nextFallbacks[slot] = false;
        return nextFallbacks;
      });
    }
  }, [photos.length, updateTransition]);

  const preloadAdjacentPhotos = (photoIndex: number) => {
    for (const adjacentIndex of [photoIndex - 1, photoIndex + 1]) {
      const photo = photos[adjacentIndex];
      if (!photo) continue;
      const uri = photoUriAtSize(photo.uri, 1200);
      if (prefetchedPhotoUris.current.has(uri)) continue;
      prefetchedPhotoUris.current.add(uri);
      void Image.prefetch(uri, 'memory').then((loaded) => {
        if (!loaded) prefetchedPhotoUris.current.delete(uri);
      }).catch(() => prefetchedPhotoUris.current.delete(uri));
    }
  };

  const retryPhoto = () => {
    if (failedIndex === null) return;
    const currentlyVisible = visibleGalleryPhotoIndex(transitionRef.current);
    setFailedIndex(null);
    if (failedIndex === currentlyVisible) {
      setLoadedIndex(null);
      setFallbackSlots((currentFallbacks) => {
        const nextFallbacks: [boolean, boolean] = [...currentFallbacks];
        nextFallbacks[transitionRef.current.visibleSlot] = false;
        return nextFallbacks;
      });
      setRetryKeys((currentKeys) => {
        const nextKeys: [number, number] = [...currentKeys];
        nextKeys[transitionRef.current.visibleSlot] += 1;
        return nextKeys;
      });
      return;
    }
    movePhoto(failedIndex);
  };

  const handleImageLoad = (slot: 0 | 1, photoIndex: number, requestId: number) => {
    const current = transitionRef.current;
    if (current.photoIndexes[slot] !== photoIndex || current.requestIds[slot] !== requestId) return;
    preloadAdjacentPhotos(photoIndex);
    if (current.pendingSlot === slot) {
      const updated = completeGalleryPhotoLoad(current, slot, photoIndex, requestId);
      if (updated === current) return;
      updateTransition(updated);
      setLoadedIndex(photoIndex);
      setFailedIndex(null);
      setFallbackSlots((currentFallbacks) => {
        const nextFallbacks: [boolean, boolean] = [...currentFallbacks];
        nextFallbacks[current.visibleSlot] = false;
        return nextFallbacks;
      });
      return;
    }

    if (current.visibleSlot === slot) {
      setLoadedIndex(photoIndex);
      setFailedIndex(null);
    }
  };

  const handleImageError = (slot: 0 | 1, photoIndex: number, requestId: number) => {
    const current = transitionRef.current;
    if (current.photoIndexes[slot] !== photoIndex || current.requestIds[slot] !== requestId) return;
    const photo = photos[photoIndex];
    if (photo?.fallbackUri && photo.fallbackUri !== photo.uri && !fallbackSlots[slot]) {
      setFallbackSlots((currentFallbacks) => {
        const nextFallbacks: [boolean, boolean] = [...currentFallbacks];
        nextFallbacks[slot] = true;
        return nextFallbacks;
      });
      return;
    }

    setFailedIndex(photoIndex);
    if (current.pendingSlot === slot) {
      updateTransition(failGalleryPhotoLoad(current, slot, photoIndex, requestId));
    } else if (current.visibleSlot === slot) {
      setLoadedIndex(null);
    }
  };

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

  return (
    <View
      testID="venue-gallery"
      pointerEvents={visible ? 'auto' : 'box-none'}
      style={[
        StyleSheet.absoluteFillObject,
        styles.layer,
        { zIndex: visible ? 1000 : 1, elevation: visible ? 1000 : 1 },
      ]}
    >
      <Animated.View
        style={[
          styles.frame,
          {
            width,
            backgroundColor: visible ? colors.photoViewerBackground : colors.green950,
          },
          frameAnimatedStyle,
        ]}
      >
        {visible ? <StatusBar barStyle="light-content" backgroundColor={colors.photoViewerBackground} /> : null}
        <View
          style={[StyleSheet.absoluteFillObject, imageStageAnimatedStyle]}
          {...panResponder.panHandlers}
        >
          {transitionState.photoIndexes.map((photoIndex, slot) => {
            if (photoIndex === null) return null;
            // Keep the current hero image mounted while collapsed. Only render
            // the second slot while the full-screen viewer is open.
            if (!visible && slot !== transitionState.visibleSlot) return null;
            const photo = photos[photoIndex];
            if (!photo) return null;
            const slotIndex = slot as 0 | 1;
            const sourceUri = fallbackSlots[slot] && photo.fallbackUri ? photo.fallbackUri : photo.uri;
            // Keep both the view and its request URI stable while it expands.
            const imageUri = photoUriAtSize(sourceUri, 1200);
            const requestId = transitionState.requestIds[slotIndex];
            return (
              <AnimatedGalleryPhoto
                testID={`gallery-photo-${photoIndex}`}
                key={`gallery-slot-${slotIndex}-${requestId}-${retryKeys[slotIndex]}`}
                uri={imageUri}
                contentFit={expanded ? 'contain' : 'cover'}
                accessibilityLabel={`${venueName} full photo ${photoIndex + 1} of ${photos.length}`}
                visible={transitionState.visibleSlot === slotIndex}
                backgroundColor={visible ? colors.photoViewerBackground : colors.green950}
                onLoadStart={() => {
                  const current = transitionRef.current;
                  if (current.photoIndexes[slotIndex] === photoIndex
                    && current.visibleSlot === slotIndex
                    && current.pendingSlot !== slotIndex) {
                    setLoadedIndex(null);
                  }
                }}
                onLoad={() => handleImageLoad(slotIndex, photoIndex, requestId)}
                onError={() => handleImageError(slotIndex, photoIndex, requestId)}
              />
            );
          })}
          {!visible ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Open ${venueName} full-screen photos`}
              testID="gallery-open"
              onPress={onOpen}
              style={StyleSheet.absoluteFillObject}
            />
          ) : null}
        </View>

        {visible && loading ? (
          <View pointerEvents="none" style={styles.loadingOverlay}>
            <ActivityIndicator size="small" color={colors.goldDeep} />
          </View>
        ) : null}

        {visible && failedIndex === activeIndex ? (
          <View pointerEvents="box-none" style={styles.failureOverlay}>
            <View style={[styles.failureCard, { backgroundColor: colors.green900, borderColor: colors.goldLine }]}>
              <PandaIcon name="image" size={24} color={colors.goldDeep} />
              <Text style={[styles.failureText, { color: colors.photoCredit }]}>This photo did not load.</Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Try loading this photo again"
                testID="gallery-retry"
                onPress={retryPhoto}
                style={[styles.retryButton, { backgroundColor: colors.card }]}
              >
                <Text style={[styles.retryText, { color: colors.foreground }]}>Try again</Text>
              </Pressable>
            </View>
          </View>
        ) : null}

        {visible && !activePhoto ? (
          <View style={styles.emptyOverlay}>
            <PandaIcon name="image" size={28} color={colors.goldDeep} />
            <Text style={[styles.emptyText, { color: colors.photoCredit }]}>No photos are available for this venue.</Text>
          </View>
        ) : null}

        {visible && photos.length > 1 ? (
          <>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Previous photo"
              accessibilityState={{ disabled: selectedIndex === 0 }}
              testID="gallery-previous"
              disabled={selectedIndex === 0}
              onPress={() => movePhoto((selectedIndex ?? 0) - 1)}
              hitSlop={8}
              style={[
                styles.navButton,
                styles.previousButton,
                { top: height * 0.5 - 24, backgroundColor: colors.photoOverlay, borderColor: colors.goldLine },
                selectedIndex === 0 && styles.disabledButton,
              ]}
            >
              <PandaIcon name="arrow-left" color={colors.photoCredit} size={23} />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Next photo"
              accessibilityState={{ disabled: selectedIndex === photos.length - 1 }}
              testID="gallery-next"
              disabled={selectedIndex === photos.length - 1}
              onPress={() => movePhoto((selectedIndex ?? 0) + 1)}
              hitSlop={8}
              style={[
                styles.navButton,
                styles.nextButton,
                { top: height * 0.5 - 24, backgroundColor: colors.photoOverlay, borderColor: colors.goldLine },
                selectedIndex === photos.length - 1 && styles.disabledButton,
              ]}
            >
              <PandaIcon name="arrow-left" color={colors.photoCredit} size={23} />
            </Pressable>
          </>
        ) : null}

        {visible ? (
          <>
            <Pressable
              testID="gallery-close"
              accessibilityLabel="Close gallery"
              accessibilityRole="button"
              hitSlop={12}
              onPress={onClose}
              style={[
                styles.closeButton,
                { top, right: 20, backgroundColor: colors.card, borderColor: colors.goldLine },
              ]}
            >
              <PandaIcon name="x" size={23} color={colors.foreground} />
            </Pressable>
            <View
              pointerEvents="none"
              style={[
                styles.caption,
                { bottom: bottom + 12, backgroundColor: colors.green900, borderColor: colors.goldLine },
              ]}
            >
              <View style={styles.captionTop}>
                <Text style={[styles.venueName, { color: colors.photoCredit }]} numberOfLines={1}>
                  {venueName}
                </Text>
                {activePhoto ? (
                  <Text style={[styles.counter, { color: colors.goldDeep }]}>{(activeIndex ?? 0) + 1} / {photos.length}</Text>
                ) : null}
              </View>
              <Text style={[styles.attribution, { color: colors.photoCredit }]} numberOfLines={2}>
                {activePhoto ? (credit ? `Photo by ${credit}` : 'Google Maps photo') : 'No photo credit available'}
              </Text>
            </View>
          </>
        ) : (
          <>
            <LinearGradient
              pointerEvents="none"
              colors={['transparent', cardColors.photoShade]}
              locations={[0.35, 1]}
              style={StyleSheet.absoluteFillObject}
            />
            <View pointerEvents="none" style={styles.heroOverlay}>
              <View style={styles.heroCaptionBlock}>
                {credit ? (
                  <View style={[styles.heroCredit, { backgroundColor: cardColors.photoCreditBackground }]}>
                    <Text
                      numberOfLines={2}
                      style={[
                        styles.heroCreditText,
                        { color: cardColors.photoCreditForeground, fontFamily: fonts.medium },
                      ]}
                    >
                      {credit}
                    </Text>
                  </View>
                ) : null}
                <Text
                  numberOfLines={1}
                  style={[styles.heroCaption, { color: cardColors.onGreen, fontFamily: fonts.display }]}
                >
                  {heroCaption}
                </Text>
              </View>
              {photos.length > 1 ? (
                <View style={styles.pagination}>
                  {photos.map((_, index) => (
                    <View
                      key={index}
                      style={[
                        styles.dot,
                        {
                          backgroundColor: index === activeIndex ? '#FFF' : 'rgba(255,255,255,0.4)',
                          width: index === activeIndex ? 18 : 6,
                        },
                      ]}
                    />
                  ))}
                </View>
              ) : null}
            </View>
          </>
        )}
      </Animated.View>
    </View>
  );
}

function AnimatedGalleryPhoto({
  testID,
  uri,
  contentFit,
  accessibilityLabel,
  visible,
  backgroundColor,
  onLoadStart,
  onLoad,
  onError,
}: {
  testID: string;
  uri: string;
  contentFit: 'cover' | 'contain';
  accessibilityLabel: string;
  visible: boolean;
  backgroundColor: string;
  onLoadStart: () => void;
  onLoad: () => void;
  onError: () => void;
}) {
  const opacity = useSharedValue(visible ? 1 : 0);
  const animatedStyle = useAnimatedStyle(() => ({ opacity: opacity.value }));

  useEffect(() => {
    opacity.value = withTiming(visible ? 1 : 0, { duration: 170 });
  }, [opacity, visible]);

  return (
    <Animated.View
      pointerEvents="none"
      style={[StyleSheet.absoluteFillObject, { backgroundColor }, animatedStyle]}
    >
      <Image
        testID={testID}
        source={{ uri }}
        contentFit={contentFit}
        cachePolicy="memory"
        priority="high"
        transition={visible ? 140 : 0}
        accessibilityLabel={accessibilityLabel}
        onLoadStart={onLoadStart}
        onLoad={onLoad}
        onError={onError}
        style={StyleSheet.absoluteFillObject}
      />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  layer: {
    overflow: 'visible',
  },
  frame: {
    left: 0,
    overflow: 'hidden',
    position: 'absolute',
    top: 0,
  },
  heroOverlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'flex-start',
    bottom: 18,
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingBottom: 3,
  },
  heroCaptionBlock: {
    alignItems: 'flex-start',
    alignSelf: 'flex-end',
    flex: 1,
    gap: 6,
  },
  heroCredit: {
    borderRadius: 999,
    maxWidth: '90%',
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  heroCreditText: {
    fontSize: 10,
    letterSpacing: 0.2,
  },
  heroCaption: {
    fontSize: 18,
    lineHeight: 22,
  },
  pagination: {
    alignSelf: 'flex-end',
    flexDirection: 'row',
    gap: 5,
    marginBottom: 7,
    marginLeft: 12,
  },
  dot: {
    borderRadius: 4,
    height: 6,
  },
  photo: {
    width: '100%',
    height: '100%',
  },
  loadingOverlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  failureOverlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 64,
  },
  failureCard: {
    alignItems: 'center',
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 12,
    maxWidth: 300,
    paddingHorizontal: 24,
    paddingVertical: 22,
  },
  failureText: {
    fontFamily: 'Inter_600SemiBold',
    fontSize: 14,
    textAlign: 'center',
  },
  retryButton: {
    alignItems: 'center',
    borderRadius: 999,
    minHeight: 44,
    justifyContent: 'center',
    minWidth: 112,
    paddingHorizontal: 18,
  },
  retryText: {
    fontFamily: 'Inter_600SemiBold',
    fontSize: 13,
  },
  emptyOverlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    paddingHorizontal: 40,
  },
  emptyText: {
    fontFamily: 'Inter_500Medium',
    fontSize: 14,
    textAlign: 'center',
  },
  navButton: {
    alignItems: 'center',
    borderRadius: 24,
    borderWidth: StyleSheet.hairlineWidth,
    height: 48,
    justifyContent: 'center',
    position: 'absolute',
    width: 48,
  },
  previousButton: {
    left: 14,
  },
  nextButton: {
    right: 14,
    transform: [{ rotate: '180deg' }],
  },
  disabledButton: {
    opacity: 0.38,
  },
  closeButton: {
    alignItems: 'center',
    borderRadius: 25,
    borderWidth: StyleSheet.hairlineWidth,
    elevation: 6,
    height: 50,
    justifyContent: 'center',
    position: 'absolute',
    width: 50,
  },
  caption: {
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    left: 18,
    paddingHorizontal: 18,
    paddingVertical: 15,
    position: 'absolute',
    right: 18,
  },
  captionTop: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 10,
    justifyContent: 'space-between',
  },
  venueName: {
    flex: 1,
    fontFamily: 'Inter_700Bold',
    fontSize: 16,
  },
  counter: {
    fontFamily: 'Inter_700Bold',
    fontSize: 12,
    letterSpacing: 0.7,
  },
  attribution: {
    fontFamily: 'Inter_500Medium',
    fontSize: 12,
    lineHeight: 17,
    marginTop: 5,
  },
});
