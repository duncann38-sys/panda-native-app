import { useEffect, useRef, useState } from 'react';
import { Image } from 'expo-image';
import {
  ActivityIndicator,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { PandaIcon } from './PandaIcon';
import { useColors } from '@/hooks/useColors';
import type { VenuePhotoItem } from './VenuePhoto';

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

export function VenueGallery({ photos, venueName, initialIndex, visible, onClose, onIndexChange }: {
  photos: VenuePhotoItem[];
  venueName: string;
  initialIndex: number;
  visible: boolean;
  onClose: () => void;
  onIndexChange?: (index: number) => void;
}) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const colors = useColors();
  const scroll = useRef<ScrollView>(null);
  const wasVisible = useRef(false);
  const indexRef = useRef(initialIndex);
  const initialIndexRef = useRef(initialIndex);
  initialIndexRef.current = initialIndex;
  const [index, setIndex] = useState(() => clampGalleryIndex(initialIndex, photos.length));
  const [loadedIndex, setLoadedIndex] = useState<number | null>(null);
  const [failedIndex, setFailedIndex] = useState<number | null>(null);
  const [usingFallback, setUsingFallback] = useState(false);
  const [retryKey, setRetryKey] = useState(0);
  const android = Platform.OS === 'android';
  const top = Math.max(insets.top, android ? StatusBar.currentHeight || 24 : 0) + 16;
  const bottom = Math.max(insets.bottom, android ? 20 : 0);
  const activeIndex = visible && !wasVisible.current
    ? clampGalleryIndex(initialIndex, photos.length)
    : clampGalleryIndex(index, photos.length);
  const activePhoto = photos[activeIndex];
  const credit = creditName(activePhoto?.attribution);
  const sourceUri = activePhoto
    ? usingFallback && activePhoto.fallbackUri ? activePhoto.fallbackUri : activePhoto.uri
    : undefined;
  const imageUri = sourceUri ? photoUriAtSize(sourceUri, 1600) : undefined;
  const loading = Boolean(
    visible && activePhoto && loadedIndex !== activeIndex && failedIndex !== activeIndex,
  );

  useEffect(() => {
    if (!visible) {
      wasVisible.current = false;
      return;
    }

    const opening = !wasVisible.current;
    const previous = indexRef.current;
    const target = clampGalleryIndex(opening ? initialIndexRef.current : previous, photos.length);
    wasVisible.current = true;
    const shouldResync = opening || target !== previous;
    if (shouldResync) {
      indexRef.current = target;
      setIndex(target);
    }
    if (opening) {
      setLoadedIndex(null);
      setFailedIndex(null);
      setUsingFallback(false);
    }

    if (!shouldResync) return;
    const frame = requestAnimationFrame(() => {
      scroll.current?.scrollTo({ x: target * width, animated: false });
    });
    return () => cancelAnimationFrame(frame);
  }, [visible, photos.length, width]);

  const updateVisibleIndex = (next: number) => {
    const target = clampGalleryIndex(next, photos.length);
    if (target === indexRef.current) return;
    indexRef.current = target;
    setIndex(target);
    setLoadedIndex(null);
    setFailedIndex(null);
    setUsingFallback(false);
  };

  const commitIndex = (next: number) => {
    const target = clampGalleryIndex(next, photos.length);
    updateVisibleIndex(target);
    onIndexChange?.(target);
  };

  const movePhoto = (next: number) => {
    const target = clampGalleryIndex(next, photos.length);
    commitIndex(target);
    scroll.current?.scrollTo({ x: target * width, animated: true });
  };

  const retryPhoto = () => {
    setLoadedIndex(null);
    setFailedIndex(null);
    setUsingFallback(false);
    setRetryKey(current => current + 1);
  };

  const handlePhotoError = () => {
    if (!visible || (wasVisible.current && indexRef.current !== activeIndex)) return;
    if (activePhoto?.fallbackUri && !usingFallback) {
      setLoadedIndex(null);
      setUsingFallback(true);
      return;
    }
    setLoadedIndex(null);
    setFailedIndex(activeIndex);
  };

  return (
    <Modal
      visible={visible}
      onRequestClose={onClose}
      onShow={() => {
        const target = clampGalleryIndex(initialIndexRef.current, photos.length);
        indexRef.current = target;
        setIndex(target);
        scroll.current?.scrollTo({ x: target * width, animated: false });
      }}
      animationType="fade"
      presentationStyle="fullScreen"
      statusBarTranslucent={android}
      navigationBarTranslucent={android}
      transparent={false}
      testID="venue-gallery-modal"
    >
      <View style={[styles.screen, { backgroundColor: colors.green950 }]}>
        {visible ? <StatusBar barStyle="light-content" backgroundColor={colors.green950} /> : null}
        <ScrollView
          ref={scroll}
          horizontal
          pagingEnabled
          bounces={false}
          overScrollMode="never"
          scrollEnabled={photos.length > 1}
          showsHorizontalScrollIndicator={false}
          scrollEventThrottle={16}
          style={StyleSheet.absoluteFill}
          onScroll={event => {
            updateVisibleIndex(Math.round(event.nativeEvent.contentOffset.x / width));
          }}
          onScrollEndDrag={event => {
            commitIndex(Math.round(event.nativeEvent.contentOffset.x / width));
          }}
          onMomentumScrollEnd={event => {
            commitIndex(Math.round(event.nativeEvent.contentOffset.x / width));
          }}
        >
          {photos.map((photo, photoIndex) => (
            <View
              key={photo.uri}
              style={[
                styles.page,
                {
                  width,
                  height,
                  backgroundColor: colors.green950,
                  paddingTop: top + 50,
                  paddingBottom: bottom + 94,
                },
              ]}
            >
              {visible && photoIndex === activeIndex && imageUri ? (
                <Image
                  testID={`gallery-photo-${photoIndex}`}
                  key={`${imageUri}:${retryKey}`}
                  source={{ uri: imageUri }}
                  contentFit="contain"
                  cachePolicy="none"
                  priority="high"
                  transition={0}
                  accessibilityLabel={`${venueName} full photo ${photoIndex + 1} of ${photos.length}`}
                  onLoadStart={() => {
                    setLoadedIndex(null);
                    setFailedIndex(null);
                  }}
                  onLoad={() => setLoadedIndex(photoIndex)}
                  onError={handlePhotoError}
                  style={[styles.photo, { backgroundColor: colors.green950 }]}
                />
              ) : null}
            </View>
          ))}
        </ScrollView>

        {loading ? (
          <View pointerEvents="none" style={styles.loadingOverlay}>
            <ActivityIndicator size="small" color={colors.goldDeep} />
            <Text style={[styles.loadingText, { color: colors.photoCredit }]}>Loading full photo</Text>
          </View>
        ) : null}

        {activePhoto && failedIndex === activeIndex ? (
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

        {!activePhoto ? (
          <View style={styles.emptyOverlay}>
            <PandaIcon name="image" size={28} color={colors.goldDeep} />
            <Text style={[styles.emptyText, { color: colors.photoCredit }]}>No photos are available for this venue.</Text>
          </View>
        ) : null}

        {photos.length > 1 ? (
          <>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Previous photo"
              accessibilityState={{ disabled: activeIndex === 0 }}
              testID="gallery-previous"
              disabled={activeIndex === 0}
              onPress={() => movePhoto(activeIndex - 1)}
              hitSlop={8}
              style={[
                styles.navButton,
                styles.previousButton,
                { top: height * 0.5 - 24, backgroundColor: colors.photoOverlay, borderColor: colors.goldLine },
                activeIndex === 0 && styles.disabledButton,
              ]}
            >
              <PandaIcon name="arrow-left" color={colors.photoCredit} size={23} />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Next photo"
              accessibilityState={{ disabled: activeIndex === photos.length - 1 }}
              testID="gallery-next"
              disabled={activeIndex === photos.length - 1}
              onPress={() => movePhoto(activeIndex + 1)}
              hitSlop={8}
              style={[
                styles.navButton,
                styles.nextButton,
                { top: height * 0.5 - 24, backgroundColor: colors.photoOverlay, borderColor: colors.goldLine },
                activeIndex === photos.length - 1 && styles.disabledButton,
              ]}
            >
              <PandaIcon name="arrow-left" color={colors.photoCredit} size={23} />
            </Pressable>
          </>
        ) : null}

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
              <Text style={[styles.counter, { color: colors.goldDeep }]}>{activeIndex + 1} / {photos.length}</Text>
            ) : null}
          </View>
          <Text style={[styles.attribution, { color: colors.photoCredit }]} numberOfLines={2}>
            {activePhoto ? (credit ? `Photo by ${credit}` : 'Google Maps photo') : 'No photo credit available'}
          </Text>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    overflow: 'hidden',
  },
  page: {
    justifyContent: 'center',
  },
  photo: {
    width: '100%',
    flex: 1,
  },
  loadingOverlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  loadingText: {
    fontFamily: 'Inter_500Medium',
    fontSize: 12,
    letterSpacing: 0.3,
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
