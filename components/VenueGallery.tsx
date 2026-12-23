import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Image } from 'expo-image';
import {
  ActivityIndicator,
  BackHandler,
  NativeScrollEvent,
  NativeSyntheticEvent,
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
import { LinearGradient } from 'expo-linear-gradient';
import { PandaIcon } from './PandaIcon';
import { useColors } from '@/hooks/useColors';
import { PHOTO_LOAD_TIMEOUT_MS, photoLoadTimeoutAction } from '@/utils/photo-load-recovery';
import { useVenueCardDesign } from '@/hooks/useVenueCardDesign';
import type { VenuePhotoCachePolicy, VenuePhotoItem } from './VenuePhoto';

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

function isTransientPhotoError(event: unknown): boolean {
  if (typeof event === 'string') return /\b429\b|\b5\d{2}\b|network|timeout|timed out|connection|reset|temporar/i.test(event);
  if (!event || typeof event !== 'object') return true;
  const payload = event as { error?: unknown; nativeEvent?: { error?: unknown } };
  const message = payload.nativeEvent?.error ?? payload.error;
  if (typeof message !== 'string' || !message.trim()) return true;
  return /\b429\b|\b5\d{2}\b|network|timeout|timed out|connection|reset|temporar/i.test(message);
}

function GalleryPhotoPage({
  photo,
  photoIndex,
  photoCount,
  venueName,
  active,
  expanded,
  backgroundColor,
  contentFit,
  transition,
  cachePolicy,
  onLoad,
  onFailure,
}: {
  photo: VenuePhotoItem;
  photoIndex: number;
  photoCount: number;
  venueName: string;
  active: boolean;
  expanded: boolean;
  backgroundColor: string;
  contentFit: 'cover' | 'contain';
  transition: number;
  cachePolicy: VenuePhotoCachePolicy;
  onLoad: () => void;
  onFailure: () => void;
}) {
  const colors = useColors();
  const [usingFallback, setUsingFallback] = useState(false);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [retryKey, setRetryKey] = useState(0);
  const [previewLoaded, setPreviewLoaded] = useState(false);
  const [previewFailed, setPreviewFailed] = useState(false);
  const retryCount = useRef(0);
  const retryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const loadTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onFailureRef = useRef(onFailure);
  const uri = usingFallback && photo.fallbackUri ? photo.fallbackUri : photo.uri;
  const previewUri = photo.previewUri || photoUriAtSize(photo.uri, 400);
  const hasSeparatePreview = previewUri !== uri;
  const usePreviewOnly = !expanded && hasSeparatePreview && !previewFailed;

  useEffect(() => {
    onFailureRef.current = onFailure;
  }, [onFailure]);

  useEffect(() => {
    setPreviewLoaded(false);
    setPreviewFailed(false);
  }, [photo.uri, previewUri]);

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
    if (usePreviewOnly) return;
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
  }, [uri, retryKey, usingFallback, photo.uri, photo.fallbackUri, usePreviewOnly]);

  useEffect(() => {
    if (!usePreviewOnly) return;
    const timer = setTimeout(() => setPreviewFailed(true), PHOTO_LOAD_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [previewUri, usePreviewOnly]);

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
    <View style={[styles.page, { backgroundColor }]}>
      {previewUri !== uri ? (
        <Image
          source={{ uri: previewUri }}
          cachePolicy={cachePolicy}
          priority={active ? 'high' : 'low'}
          contentFit={contentFit}
          transition={0}
          accessible={false}
          onLoad={() => {
            setPreviewLoaded(true);
            if (usePreviewOnly) setLoading(false);
          }}
          onError={() => setPreviewFailed(true)}
          style={StyleSheet.absoluteFillObject}
        />
      ) : null}
      {!usePreviewOnly ? (
        <Image
          key={uri + '-' + retryKey}
          testID={'gallery-photo-' + photoIndex}
          source={{ uri }}
          cachePolicy={cachePolicy}
          priority={active ? 'high' : 'low'}
          contentFit={contentFit}
          transition={transition}
          recyclingKey={venueName + '-' + photoIndex}
          accessibilityLabel={venueName + ' photo ' + (photoIndex + 1) + ' of ' + photoCount}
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
      ) : null}
      {active && loading && !failed && !(hasSeparatePreview && previewLoaded) ? (
        <View
          pointerEvents="none"
          testID={'gallery-photo-loading-' + photoIndex}
          style={[StyleSheet.absoluteFillObject, styles.loadingOverlay]}
        >
          <ActivityIndicator size="large" color={colors.primaryForeground} accessibilityLabel="Loading venue photo" />
          <Text style={[styles.loadingText, { color: colors.primaryForeground }]}>Loading photo…</Text>
        </View>
      ) : null}
      {active && failed ? (
        <View style={styles.failureOverlay}>
          <View style={[styles.failureCard, { backgroundColor: 'transparent', borderColor: '#b99551' }]}>
            <PandaIcon name="image" size={24} color="#d7b967" />
            <Text style={styles.failureText}>This photo did not load.</Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Try loading this photo again"
              testID="gallery-retry"
              onPress={retry}
              style={styles.retryButton}
            >
              <Text style={styles.retryText}>Try again</Text>
            </Pressable>
          </View>
        </View>
      ) : null}
    </View>
  );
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
  cachePolicy = 'memory',
}: {
  photos: VenuePhotoItem[];
  venueName: string;
  heroCaption: string;
  heroHeight: number;
  initialIndex: number;
  visible: boolean;
  onOpen: () => void;
  onClose: () => void;
  cachePolicy?: VenuePhotoCachePolicy;
}) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const colors = useColors();
  const { cardColors, fonts } = useVenueCardDesign('light');
  const photoSignature = useMemo(() => photos.map(photo => photo.uri).join('|'), [photos]);
  const scrollRef = useRef<ScrollView>(null);
  const prefetchedPhotoUris = useRef(new Set<string>());
  const loadedPhotoUris = useRef(new Set<string>());
  const activeIndexRef = useRef(clampGalleryIndex(initialIndex, photos.length));
  const [stageWidth, setStageWidth] = useState(width);
  const [activeIndex, setActiveIndex] = useState(() => clampGalleryIndex(initialIndex, photos.length));
  const [underlayIndex, setUnderlayIndex] = useState<number | null>(null);
  const android = Platform.OS === 'android';
  const top = Math.max(insets.top, android ? StatusBar.currentHeight || 24 : 0) + 16;
  const bottom = Math.max(insets.bottom, android ? 20 : 0);
  const activePhoto = photos[activeIndex];
  const underlayPhoto = underlayIndex === null ? undefined : photos[underlayIndex];
  const credit = creditName(activePhoto?.attribution);

  useEffect(() => {
    const nextIndex = clampGalleryIndex(initialIndex, photos.length);
    activeIndexRef.current = nextIndex;
    setActiveIndex(nextIndex);
    setUnderlayIndex(null);
    prefetchedPhotoUris.current.clear();
    loadedPhotoUris.current.clear();
  }, [initialIndex, photoSignature, photos.length]);

  useEffect(() => {
    if (!visible || Platform.OS !== 'android') return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      onClose();
      return true;
    });
    return () => subscription.remove();
  }, [onClose, visible]);

  const preloadAdjacentPhotos = useCallback((photoIndex: number) => {
    if (!visible) return;
    for (const adjacentIndex of [photoIndex - 1, photoIndex + 1]) {
      const photo = photos[adjacentIndex];
      if (!photo) continue;
      const uri = photo.uri;
      if (prefetchedPhotoUris.current.has(uri)) continue;
      prefetchedPhotoUris.current.add(uri);
      void Image.prefetch(uri, cachePolicy).then((loaded) => {
        if (!loaded) prefetchedPhotoUris.current.delete(uri);
      }).catch(() => prefetchedPhotoUris.current.delete(uri));
    }
  }, [cachePolicy, photos, visible]);

  useEffect(() => {
    if (!visible) return;
    const currentUri = photos[activeIndex]?.uri;
    if (currentUri && loadedPhotoUris.current.has(currentUri)) {
      preloadAdjacentPhotos(activeIndex);
    }
  }, [activeIndex, photos, preloadAdjacentPhotos, visible]);

  const handlePhotoLoad = useCallback((index: number) => {
    const uri = photos[index]?.uri;
    if (!uri) return;
    loadedPhotoUris.current.add(uri);
    if (index === activeIndexRef.current) {
      setUnderlayIndex(null);
    }
    if (visible && index === activeIndex) preloadAdjacentPhotos(index);
  }, [activeIndex, photos, preloadAdjacentPhotos, visible]);

  const handlePhotoFailure = useCallback((index: number) => {
    if (index === activeIndexRef.current) setUnderlayIndex(null);
  }, []);

  const selectPageFromOffset = useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (!stageWidth || !photos.length) return;
    const next = clampGalleryIndex(Math.round(event.nativeEvent.contentOffset.x / stageWidth), photos.length);
    if (activeIndexRef.current !== next) {
      const incomingUri = photos[next]?.uri;
      setUnderlayIndex(incomingUri && loadedPhotoUris.current.has(incomingUri)
        ? null
        : visible ? null : activeIndexRef.current);
      activeIndexRef.current = next;
      setActiveIndex(next);
    }
  }, [photos, stageWidth, visible]);

  const goToPhoto = useCallback((index: number) => {
    const target = clampGalleryIndex(index, photos.length);
    if (activeIndexRef.current !== target) {
      const incomingUri = photos[target]?.uri;
      setUnderlayIndex(incomingUri && loadedPhotoUris.current.has(incomingUri)
        ? null
        : visible ? null : activeIndexRef.current);
      activeIndexRef.current = target;
      setActiveIndex(target);
    }
    if (stageWidth) {
      scrollRef.current?.scrollTo({ x: target * stageWidth, y: 0, animated: true });
    }
  }, [photos, stageWidth, visible]);

  const expanded = visible;

  return (
    <View
      testID="venue-gallery"
      pointerEvents={visible ? 'auto' : 'box-none'}
      style={[
        StyleSheet.absoluteFillObject,
        styles.layer,
        {
          zIndex: visible ? 1000 : 1,
          elevation: visible ? 1000 : 1,
          backgroundColor: visible ? colors.photoViewerBackground : 'transparent',
        },
      ]}
    >
      <View
        style={[
          styles.frame,
          {
            width,
            height: expanded ? height : heroHeight,
            borderRadius: expanded ? 0 : 16,
            backgroundColor: 'transparent',
          },
        ]}
      >
        {visible ? <StatusBar barStyle="light-content" backgroundColor={colors.photoViewerBackground} /> : null}
        <View
          testID="venue-gallery-swipe-stage"
          onLayout={event => {
            const nextWidth = event.nativeEvent.layout.width;
            if (nextWidth > 0 && nextWidth !== stageWidth) setStageWidth(nextWidth);
          }}
          style={[
            styles.stage,
            {
              top: expanded ? top + 50 : 0,
              bottom: expanded ? bottom + 94 : 0,
            },
          ]}
        >
          {underlayPhoto && !expanded ? (
            <Image
              testID="gallery-photo-underlay"
              source={{ uri: underlayPhoto.uri }}
              cachePolicy={cachePolicy}
              priority="high"
              contentFit="cover"
              transition={0}
              accessible={false}
              pointerEvents="none"
              style={StyleSheet.absoluteFillObject}
            />
          ) : null}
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
              <Pressable
                key={`${photo.uri}-${index}`}
                accessibilityLabel={`Photo ${index + 1}`}
                onPress={!visible ? onOpen : undefined}
                style={{ width: stageWidth, height: '100%' }}
              >
                {Math.abs(index - activeIndex) <= 1 ? (
                  <GalleryPhotoPage
                    photo={photo}
                    photoIndex={index}
                    photoCount={photos.length}
                    venueName={venueName}
                    active={index === activeIndex}
                    expanded={expanded}
                    backgroundColor={expanded ? colors.photoViewerBackground : 'transparent'}
                    contentFit={expanded ? 'contain' : 'cover'}
                    transition={160}
                    cachePolicy={cachePolicy}
                    onLoad={() => handlePhotoLoad(index)}
                    onFailure={() => handlePhotoFailure(index)}
                  />
                ) : (
                  <View style={[StyleSheet.absoluteFillObject, { backgroundColor: 'transparent' }]} />
                )}
              </Pressable>
            ))}
          </ScrollView>
        </View>

        {visible && photos.length > 1 ? (
          <View
            testID="gallery-pagination"
            accessibilityLabel={`Photo ${activeIndex + 1} of ${photos.length}`}
            pointerEvents="box-none"
            style={[styles.viewerPagination, { bottom: bottom + 58 }]}
          >
            {photos.map((_, index) => (
              <Pressable
                key={`gallery-dot-${index}`}
                testID={`gallery-photo-dot-${index}`}
                accessibilityRole="button"
                accessibilityLabel={`Show photo ${index + 1} of ${photos.length}`}
                accessibilityState={{ selected: index === activeIndex }}
                onPress={() => goToPhoto(index)}
                hitSlop={5}
                style={styles.viewerDotTarget}
              >
                <View
                  style={[
                    styles.viewerDot,
                    index === activeIndex && styles.viewerActiveDot,
                    { backgroundColor: colors.photoCredit },
                  ]}
                />
              </Pressable>
            ))}
          </View>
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
              <Text
                testID="gallery-photo-attribution"
                style={[styles.attribution, { color: colors.photoCredit }]}
                numberOfLines={2}
              >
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
            <View pointerEvents="box-none" style={styles.heroOverlay}>
              <View pointerEvents="none" style={styles.heroCaptionBlock}>
                <Text
                  numberOfLines={1}
                  style={[styles.heroCaption, { color: cardColors.onGreen, fontFamily: fonts.display }]}
                >
                  {heroCaption}
                </Text>
              </View>
            </View>
          </>
        )}
      </View>
    </View>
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
  stage: {
    left: 0,
    overflow: 'hidden',
    position: 'absolute',
    right: 0,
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
    gap: 9,
    justifyContent: 'center',
  },
  loadingText: {
    fontFamily: 'Inter_600SemiBold',
    fontSize: 12,
  },
  heroOverlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'flex-end',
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
  heroCaption: {
    fontSize: 18,
    lineHeight: 22,
  },
  viewerPagination: {
    alignItems: 'center',
    alignSelf: 'center',
    flexDirection: 'row',
    gap: 3,
    justifyContent: 'center',
    position: 'absolute',
  },
  viewerDotTarget: {
    alignItems: 'center',
    height: 24,
    justifyContent: 'center',
    minWidth: 16,
  },
  viewerDot: {
    borderRadius: 5,
    height: 6,
    opacity: 0.56,
    width: 6,
  },
  viewerActiveDot: {
    opacity: 1,
    width: 18,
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
  attribution: {
    fontFamily: 'Inter_500Medium',
    fontSize: 12,
    lineHeight: 17,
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
    color: '#f5ecd4',
    fontFamily: 'Inter_600SemiBold',
    fontSize: 14,
    textAlign: 'center',
  },
  retryButton: {
    alignItems: 'center',
    backgroundColor: '#fffdf7',
    borderRadius: 999,
    minHeight: 44,
    justifyContent: 'center',
    minWidth: 112,
    paddingHorizontal: 18,
  },
  retryText: {
    color: '#163b31',
    fontFamily: 'Inter_600SemiBold',
    fontSize: 13,
  },
});
