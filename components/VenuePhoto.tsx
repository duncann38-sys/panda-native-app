import { Image } from 'expo-image';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { VenueGallery } from './VenueGallery';
import { useEffect, useState } from 'react';
import { PANDA_PRODUCTION_API } from '@/constants/services';
import { getVenue, type Venue } from '@/data/venues';
import { useLiveVenues } from '@/context/live-venues';
import { useColors } from '@/hooks/useColors';
import { getBangingPhotoFallbackUris, getBangingPhotoUri } from '@/utils/banging-photo-urls';

export type VenuePhotoItem = {
  uri: string;
  attribution: string;
};

const photoLists = new Map<string, { expires: number; verifiedAt: number; photos: VenuePhotoItem[] }>();
const pendingPhotos = new Map<string, Promise<VenuePhotoItem[]>>();

export function useVenuePhotos(venue?: Venue | null, allowDetails = false, preferDirectPhotoNames = false) {
  const limit = allowDetails || venue?.promoted || venue?.banging || venue?.premium ? 10 : 5;
  const [loaded, setLoaded] = useState<{ id: string; photos: VenuePhotoItem[] } | null>(null);
  useEffect(() => {
    if (!venue?.id) return;
    if (venue.id.startsWith('osm:') || (venue.detailsDeferred && !allowDetails)) return;
    if (preferDirectPhotoNames && venue.photoNames?.length) {
      setLoaded(null);
      return;
    }
    if (!allowDetails && venue.photoNames?.length && venue.photoNames.length >= Math.min(limit, venue.photoCount || limit)) {
      setLoaded(null);
      return;
    }
    let active = true;
    const id = venue.id;
    const cached = photoLists.get(id);
    if (cached && cached.expires > Date.now() && (!allowDetails || Date.now() - cached.verifiedAt < 60_000)) {
      setLoaded({ id, photos: cached.photos });
      return;
    }
    let request = pendingPhotos.get(id);
    if (!request) {
      request = fetch(`${PANDA_PRODUCTION_API}/api/partner/venues/${encodeURIComponent(id)}/photos${allowDetails ? '?refresh=1' : ''}`)
        .then(async response => {
          if (!response.ok) throw new Error('Venue gallery unavailable');
          const body = await response.json() as { photos?: Array<{
            path: string; attribution: string | Array<{ displayName?: string }>;
          }> };
          const photos = (body.photos ?? []).filter(photo =>
            photo.path.startsWith(`/api/partner/venues/${encodeURIComponent(id)}/photos/`),
          ).map(photo => ({ uri: PANDA_PRODUCTION_API + photo.path,
            attribution: typeof photo.attribution === 'string' ? photo.attribution
              : (Array.isArray(photo.attribution) ? photo.attribution : [])
                .map(author => author.displayName).filter(Boolean).join(' · ') }));
          photoLists.set(id, { expires: Date.now() + 3 * 60 * 60 * 1000, verifiedAt: Date.now(), photos });
          return photos;
        }).finally(() => pendingPhotos.delete(id));
      pendingPhotos.set(id, request);
    }
    request.then(photos => { if (active) setLoaded({ id, photos }); }).catch(() => {});
    return () => { active = false; };
  }, [venue?.id, venue?.photoNames, venue?.photoCount, venue?.detailsDeferred, allowDetails, limit,
    preferDirectPhotoNames]);
  const initial = venue ? venuePhotosFor(venue) : [];
  const candidates = loaded && loaded.id === venue?.id && loaded.photos.length ? loaded.photos : initial;
  return [...new Map(candidates.map(photo => [photo.uri, photo])).values()].slice(0, limit);
}

export function venuePhotosFor(value: string | Venue, useDirectPhotoName = false): VenuePhotoItem[] {
  const id = typeof value === 'string' ? value : value.id;
  const venue = typeof value === 'string' ? getVenue(value) : value;
  if (useDirectPhotoName && venue?.photoNames?.length) {
    return venue.photoNames.map((photo, index) => ({
      uri: getBangingPhotoUri(PANDA_PRODUCTION_API, venue.id, index, photo.name, true),
      attribution: photo.attribution,
    }));
  }
  const cached = photoLists.get(id);
  if (cached && cached.expires > Date.now()) return cached.photos;
  if (!venue) return [];
  if (venue.photoNames?.length) {
    return venue.photoNames.map((photo, index) => ({
      uri: `${PANDA_PRODUCTION_API}/api/partner/venues/${encodeURIComponent(venue.id)}/photos/${index}/image`,
      attribution: photo.attribution,
    }));
  }
  if (venue.photoName) {
    return [{
      uri: `${PANDA_PRODUCTION_API}/api/place-photo?name=${encodeURIComponent(venue.photoName)}&max=900`,
      attribution: venue.photoAttributions.join(' · '),
    }];
  }
  const expectedPhotoPath = `/api/partner/venues/${encodeURIComponent(venue.id)}/photos/0/image`;
  if (venue.primaryPhotoPath === expectedPhotoPath) {
    return [{
      uri: `${PANDA_PRODUCTION_API}${venue.primaryPhotoPath}`,
      attribution: venue.photoAttributions[0] || '',
    }];
  }
  return venue.photoAttributions.length ? [{
    uri: `${PANDA_PRODUCTION_API}/api/partner/venues/${encodeURIComponent(venue.id)}/photos/0/image`,
    attribution: venue.photoAttributions[0],
  }] : [];
}

export function VenuePhoto({
  venue,
  venueId,
  venueName,
  height,
  preferDirectPhotoNames = false,
}: {
  venue?: Venue;
  venueId: string;
  venueName: string;
  height: number;
  preferDirectPhotoNames?: boolean;
}) {
  const colors = useColors();
  const { liveVenues } = useLiveVenues();
  const record = venue ?? liveVenues.find((item) => item.id === venueId) ?? getVenue(venueId);
  const [galleryIndex, setGalleryIndex] = useState<number | null>(null);
  const useDirectPhotoNamesNow = preferDirectPhotoNames && galleryIndex === null;
  const photos = useVenuePhotos(record, galleryIndex !== null, useDirectPhotoNamesNow);
  const initialPhotos = useDirectPhotoNamesNow && record
    ? venuePhotosFor(record, true)
    : photos;
  const [width, setWidth] = useState(0);
  const [page, setPage] = useState(0);
  const [coverFallbackIndex, setCoverFallbackIndex] = useState(0);
  const [coverPhotoFailed, setCoverPhotoFailed] = useState(false);
  useEffect(() => {
    setPage(0);
    setCoverFallbackIndex(0);
    setCoverPhotoFailed(false);
  }, [venueId, initialPhotos[0]?.uri]);
  const photo = initialPhotos[Math.min(page, initialPhotos.length - 1)] ?? initialPhotos[0];
  const coverFallbackUris = useDirectPhotoNamesNow && record
    ? getBangingPhotoFallbackUris(PANDA_PRODUCTION_API, record.id, record.primaryPhotoPath)
      .filter(uri => uri !== initialPhotos[0]?.uri)
    : [
        record?.photoName
          ? `${PANDA_PRODUCTION_API}/api/place-photo?name=${encodeURIComponent(record.photoName)}&max=900`
          : undefined,
        record?.primaryPhotoPath ? `${PANDA_PRODUCTION_API}${record.primaryPhotoPath}` : undefined,
      ].filter((uri): uri is string => Boolean(uri && uri !== initialPhotos[0]?.uri));

  if (photo) {
    return (
      <View style={{ height, width: '100%' }} onLayout={event => setWidth(event.nativeEvent.layout.width)}>
        <ScrollView horizontal pagingEnabled showsHorizontalScrollIndicator={false}
          onMomentumScrollEnd={event => setPage(Math.round(event.nativeEvent.contentOffset.x / Math.max(1, width)))}>
          {initialPhotos.map((item, index) => (
            <Pressable key={item.uri} accessibilityRole="button" accessibilityLabel={`Open ${venueName} photo ${index + 1}`}
              onPress={event => { event.stopPropagation(); setGalleryIndex(index); }} style={{ height, width: width || 1 }}>
              {Math.abs(index - page) <= 1 ? <Image
                source={{
                  uri: index === 0 && coverFallbackIndex > 0
                    ? coverFallbackUris[Math.min(coverFallbackIndex - 1, coverFallbackUris.length - 1)] || item.uri
                    : item.uri,
                }}
                contentFit="cover"
                cachePolicy="memory"
                transition={preferDirectPhotoNames ? 0 : 180}
                onError={() => {
                  if (index === 0 && coverFallbackIndex < coverFallbackUris.length) {
                    setCoverFallbackIndex(current => Math.min(current + 1, coverFallbackUris.length));
                  } else if (index === 0 && preferDirectPhotoNames) {
                    setCoverPhotoFailed(true);
                  }
                }}
                accessibilityLabel={`${venueName} photo ${index + 1} of ${initialPhotos.length}`}
                style={{ height, width: '100%',
                  backgroundColor: preferDirectPhotoNames ? colors.card : colors.secondary }}
              /> : null}
              {index === 0 && coverPhotoFailed && preferDirectPhotoNames ? (
                <View pointerEvents="none" style={[styles.fallback, styles.failedCover,
                  { backgroundColor: colors.card }]}>
                  <Text style={[styles.initial, { color: colors.green700 }]}>{venueName.charAt(0)}</Text>
                </View>
              ) : null}
            </Pressable>
          ))}
        </ScrollView>
        {initialPhotos.length > 1 ? <Text style={{ position: 'absolute', right: 5, bottom: 5,
          color: '#fff', backgroundColor: '#0009', borderRadius: 8, paddingHorizontal: 5, fontSize: 10 }}>
          {Math.min(page + 1, initialPhotos.length)}/{initialPhotos.length}
        </Text> : null}
        <VenueGallery visible={galleryIndex !== null} initialIndex={galleryIndex ?? 0} photos={initialPhotos}
          venueName={venueName} onClose={() => setGalleryIndex(null)} />
      </View>
    );
  }

  return (
    <View style={[styles.fallback, { height, backgroundColor: colors.green700 }]}>
      <Text style={[styles.initial, { color: colors.primaryForeground }]}>{venueName.charAt(0)}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  fallback: {
    alignItems: 'center',
    justifyContent: 'center',
    width: '100%',
  },
  initial: {
    fontFamily: 'Inter_700Bold',
    fontSize: 48,
  },
  failedCover: {
    ...StyleSheet.absoluteFillObject,
  },
});