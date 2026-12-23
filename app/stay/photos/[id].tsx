import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, StatusBar, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { VenuePhoto, venuePhotosFor } from '@/components/VenuePhoto';
import { PANDA_RUNTIME_API } from '@/constants/services';
import { getVenue, type Venue } from '@/data/venues';
import { normalizeStayGalleryPhotos } from '@/utils/stay-gallery-photos';
import { getStayPhotoVenue, rememberStayPhotoVenue } from '@/utils/stay-photo-session';

export default function StayPhotosScreen() {
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const router = useRouter();
  const [currentIndex, setCurrentIndex] = useState(0);
  const [hydratedVenue, setHydratedVenue] = useState<Venue | null>(null);
  const { id, venueData } = useLocalSearchParams<{ id?: string; venueData?: string | string[] }>();
  const venue = useMemo<Venue | null>(() => {
    const stayId = String(id ?? '');
    const rememberedVenue = getStayPhotoVenue(stayId);
    if (rememberedVenue) return rememberedVenue;
    const raw = Array.isArray(venueData) ? venueData[0] : venueData;
    try {
      const parsed = raw ? JSON.parse(raw) as Venue : null;
      if (parsed && parsed.id === stayId && typeof parsed.name === 'string') return parsed;
    } catch { /* use the local venue record if the route payload is invalid */ }
    return getVenue(stayId) ?? null;
  }, [id, venueData]);
  const galleryVenue = hydratedVenue?.id === venue?.id ? hydratedVenue : venue;

  useEffect(() => {
    if (
      !venue
      || venue.category !== 'Stay'
      || venue.source !== 'google_places'
      || venue.photoUris?.length
    ) return undefined;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15_000);
    const apiBase = PANDA_RUNTIME_API.replace(/\/+$/, '');
    void fetch(
      `${apiBase}/api/partner/venues/${encodeURIComponent(venue.id)}/photos?limit=10`,
      { signal: controller.signal },
    )
      .then(async response => response.ok ? response.json() as Promise<unknown> : null)
      .then(payload => {
        if (controller.signal.aborted) return;
        const photos = normalizeStayGalleryPhotos(payload, apiBase, venue.id, venue.name);
        if (!photos.length) return;
        const nextVenue: Venue = {
          ...venue,
          photoUris: photos,
          photoCount: Math.max(venue.photoCount ?? 0, photos.length),
          photoAttributions: photos.map(photo => photo.attribution),
        };
        rememberStayPhotoVenue(nextVenue);
        setHydratedVenue(nextVenue);
      })
      .catch(() => {
        // Keep the existing Google cover photo available if the gallery endpoint is offline.
      })
      .finally(() => clearTimeout(timeout));

    return () => {
      clearTimeout(timeout);
      controller.abort();
    };
  }, [venue]);

  const photoCount = useMemo(
    () => galleryVenue ? venuePhotosFor(galleryVenue, false, 1600).length : 0,
    [galleryVenue],
  );
  const galleryHeight = Math.max(280, height - insets.top - insets.bottom - 62);

  return (
    <View testID="stay-photo-gallery" style={[styles.screen, { backgroundColor: '#000000' }]}>
      <StatusBar barStyle="light-content" backgroundColor="#000000" />
      <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
        <Pressable testID="stay-photo-gallery-close" accessibilityRole="button" accessibilityLabel="Close stay photos" onPress={() => router.back()} style={({ pressed }) => [styles.close, pressed && styles.pressed]}>
          <Ionicons name="close" size={21} color="#FFFFFF" />
        </Pressable>
        <View style={styles.heading}>
          <Text style={[styles.eyebrow, { color: '#FFFFFF' }]}>PANDA STAYS</Text>
          <Text numberOfLines={1} style={[styles.title, { color: '#FFFFFF' }]}>{galleryVenue?.name ?? 'Stay photos'}</Text>
        </View>
      </View>
      {galleryVenue ? (
        <View style={[styles.gallery, { height: galleryHeight }]}>
          <VenuePhoto
            venue={galleryVenue}
            venueId={galleryVenue.id}
            venueName={galleryVenue.name}
            height={galleryHeight}
            contentFit="contain"
            maxDimension={1600}
            showPreview
            prefetchAdjacentPhotos
            showPagination={false}
            onIndexChange={setCurrentIndex}
          />
          {photoCount > 1 ? (
            <View
              testID="stay-photo-counter"
              accessibilityLabel={`Photo ${currentIndex + 1} of ${photoCount}`}
              style={styles.counter}
            >
              <Text style={styles.counterText}>{currentIndex + 1} / {photoCount}</Text>
            </View>
          ) : null}
        </View>
      ) : (
        <View style={styles.unavailable}><Text style={[styles.unavailableText, { color: '#FFFFFF' }]}>Photos are unavailable for this stay.</Text></View>
      )}
      <View style={{ height: insets.bottom }} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, justifyContent: 'center' },
  header: { alignItems: 'center', flexDirection: 'row', gap: 12, paddingHorizontal: 16, paddingBottom: 12 },
  close: { alignItems: 'center', backgroundColor: 'rgba(0,0,0,0.62)', borderColor: 'rgba(255,255,255,0.85)', borderRadius: 999, borderWidth: 1, height: 42, justifyContent: 'center', width: 42 },
  heading: { flex: 1, gap: 3 },
  eyebrow: { fontFamily: 'Inter_700Bold', fontSize: 9, letterSpacing: 1.5 },
  title: { fontFamily: 'Inter_700Bold', fontSize: 17 },
  gallery: { overflow: 'hidden', position: 'relative', width: '100%' },
  counter: { backgroundColor: 'rgba(0,0,0,0.72)', borderColor: 'rgba(255,255,255,0.72)', borderRadius: 999, borderWidth: 1, bottom: 16, paddingHorizontal: 11, paddingVertical: 7, position: 'absolute', right: 16 },
  counterText: { color: '#FFFFFF', fontFamily: 'Inter_700Bold', fontSize: 11 },
  unavailable: { alignItems: 'center', flex: 1, justifyContent: 'center', padding: 24 },
  unavailableText: { fontFamily: 'Inter_500Medium', fontSize: 15, textAlign: 'center' },
  pressed: { opacity: 0.72 },
});
