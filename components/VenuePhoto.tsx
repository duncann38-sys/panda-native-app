import { Image } from 'expo-image';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { VenueGallery } from './VenueGallery';
import { useEffect, useRef, useState } from 'react';
import { PANDA_PRODUCTION_API } from '@/constants/services';
import { getVenue, type Venue } from '@/data/venues';
import { useLiveVenues } from '@/context/live-venues';
import { useColors } from '@/hooks/useColors';

export type VenuePhotoItem = {
  uri: string;
  attribution: string;
};

const pendingPhotos = new Map<string, Promise<VenuePhotoItem[]>>();
const TRANSIENT_PHOTO_ERROR = /(?:\b429\b|\b5\d\d\b|network|timed?\s*out|timeout|connection|fetch failed|temporarily unavailable)/i;

function isTransientPhotoError(error: unknown) {
  const detail = error && typeof error === 'object' && 'error' in error
    ? (error as { error?: unknown }).error : error;
  return TRANSIENT_PHOTO_ERROR.test(String(detail ?? ''));
}

function pause(milliseconds: number) {
  return new Promise<void>(resolve => setTimeout(resolve, milliseconds));
}

function withPhotoSize(uri: string, maxDimension: number) {
  return `${uri}${uri.includes('?') ? '&' : '?'}max=${maxDimension}`;
}

async function fetchVenuePhotoList(
  id: string,
  allowDetails: boolean,
  maxDimension: number,
): Promise<VenuePhotoItem[]> {
  const query = allowDetails ? '?limit=10&refresh=1' : '?limit=1';
  const url = PANDA_PRODUCTION_API + '/api/partner/venues/' + encodeURIComponent(id) + '/photos' + query;
  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const response = await fetch(url);
      if (!response.ok) {
        const error = new Error('Venue photo request failed (' + response.status + ')');
        if (attempt === 0 && (response.status === 429 || response.status >= 500)) {
          await pause(response.status === 429 ? 800 : 450);
          continue;
        }
        throw error;
      }
      const body = await response.json() as { photos?: Array<{ path: string; attribution: string | Array<{ displayName?: string }> }> };
      return (body.photos ?? []).filter(item =>
        item.path.startsWith('/api/partner/venues/' + encodeURIComponent(id) + '/photos/'),
      ).map(item => {
        const uri = PANDA_PRODUCTION_API + item.path;
        return {
          uri: withPhotoSize(uri, maxDimension),
          attribution: typeof item.attribution === 'string' ? item.attribution
            : (Array.isArray(item.attribution) ? item.attribution : []).map(author => author.displayName).filter(Boolean).join(' · '),
        };
      });
    } catch (error) {
      lastError = error;
      if (attempt === 0 && isTransientPhotoError(error)) {
        await pause(450);
        continue;
      }
      throw error;
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Venue photo request failed');
}

export function useVenuePhotos(
  venue?: Venue | null,
  allowDetails = false,
  preferDirectPhotoNames = false,
  maxDimension = allowDetails ? 1600 : 900,
) {
  const limit = allowDetails ? 10 : 1;
  const [loaded, setLoaded] = useState<{ id: string; photos: VenuePhotoItem[] } | null>(null);
  useEffect(() => {
    if (!venue?.id) return;
    if (venue.id.startsWith('osm:') || (venue.detailsDeferred && !allowDetails)) return;
    if (preferDirectPhotoNames && !allowDetails && (venue.photoNames?.length || venue.photoName)) {
      setLoaded(null);
      return;
    }
    if (!allowDetails && venue.photoNames?.length && venue.photoNames.length >= Math.min(limit, venue.photoCount || limit)) {
      setLoaded(null);
      return;
    }
    let active = true;
    const id = venue.id;
    const requestKey = id + ':' + (allowDetails ? 'gallery' : 'cover') + ':' + maxDimension;
    let request = pendingPhotos.get(requestKey);
    if (!request) {
      request = fetchVenuePhotoList(id, allowDetails, maxDimension).finally(() => pendingPhotos.delete(requestKey));
      pendingPhotos.set(requestKey, request);
    }
    request.then(photos => { if (active) setLoaded({ id, photos }); }).catch(() => {});
    return () => { active = false; };
  }, [venue?.id, venue?.photoNames, venue?.photoName, venue?.photoCount, venue?.detailsDeferred, allowDetails, limit,
    preferDirectPhotoNames, maxDimension]);
  const initial = venue ? venuePhotosFor(venue, preferDirectPhotoNames && !allowDetails, maxDimension) : [];
  const candidates = loaded && loaded.id === venue?.id && loaded.photos.length ? loaded.photos : initial;
  return [...new Map(candidates.map(photo => [photo.uri, photo])).values()].slice(0, limit);
}

export function venuePhotosFor(
  value: string | Venue,
  useDirectPhotoName = false,
  maxDimension = 900,
) {
  const venue = typeof value === 'string' ? getVenue(value) : value;
  if (!venue) return [];
  if (useDirectPhotoName) {
    const freshNames = (venue.photoNames ?? []).filter(photo => /^places\/[^/]+\/photos\/[^/]+$/.test(photo.name));
    if (freshNames.length) {
      return freshNames.map(photo => ({
        uri: withPhotoSize(`${PANDA_PRODUCTION_API}/api/place-photo?name=${encodeURIComponent(photo.name)}`, maxDimension),
        attribution: photo.attribution,
      }));
    }
  }
  if (venue.photoNames?.length) {
    return venue.photoNames.map((photo, index) => ({
      uri: withPhotoSize(`${PANDA_PRODUCTION_API}/api/partner/venues/${encodeURIComponent(venue.id)}/photos/${index}/image`, maxDimension),
      attribution: photo.attribution,
    }));
  }
  if (venue.photoName) {
    return [{
      uri: withPhotoSize(`${PANDA_PRODUCTION_API}/api/place-photo?name=${encodeURIComponent(venue.photoName)}`, maxDimension),
      attribution: venue.photoAttributions.join(' · '),
    }];
  }
  const expectedPhotoPath = `/api/partner/venues/${encodeURIComponent(venue.id)}/photos/0/image`;
  if (venue.primaryPhotoPath === expectedPhotoPath) {
    return [{ uri: withPhotoSize(`${PANDA_PRODUCTION_API}${venue.primaryPhotoPath}`, maxDimension), attribution: venue.photoAttributions[0] || '' }];
  }
  return venue.photoAttributions.length ? [{
    uri: withPhotoSize(`${PANDA_PRODUCTION_API}/api/partner/venues/${encodeURIComponent(venue.id)}/photos/0/image`, maxDimension),
    attribution: venue.photoAttributions[0],
  }] : [];
}

export function VenuePhoto({
  venue,
  venueId,
  venueName,
  height,
  maxDimension = 900,
  transition = 180,
  preferDirectPhotoNames = false,
  photoBackgroundColor,
}: {
  venue?: Venue;
  venueId: string;
  venueName: string;
  height: number;
  maxDimension?: number;
  transition?: number;
  preferDirectPhotoNames?: boolean;
  photoBackgroundColor?: string;
}) {
  const colors = useColors();
  const { liveVenues } = useLiveVenues();
  const record = venue ?? liveVenues.find((item) => item.id === venueId) ?? getVenue(venueId);
  const [galleryIndex, setGalleryIndex] = useState<number | null>(null);
  const useDirectPhotoNamesNow = preferDirectPhotoNames && galleryIndex === null;
  const photos = useVenuePhotos(record, galleryIndex !== null, useDirectPhotoNamesNow,
    galleryIndex !== null ? 1600 : maxDimension);
  const [width, setWidth] = useState(0);
  const [page, setPage] = useState(0);
  const [coverFallbackIndex, setCoverFallbackIndex] = useState(0);
  const [retryCount, setRetryCount] = useState(0);
  const [retryKey, setRetryKey] = useState(0);
  const retryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    setPage(0);
    setCoverFallbackIndex(0);
    setRetryCount(0);
    setRetryKey(0);
    if (retryTimer.current) clearTimeout(retryTimer.current);
    retryTimer.current = null;
    return () => {
      if (retryTimer.current) clearTimeout(retryTimer.current);
      retryTimer.current = null;
    };
  }, [venueId, photos[0]?.uri]);
  const photo = photos[Math.min(page, photos.length - 1)] ?? photos[0];
  const coverFallbackUris = [
    record?.photoName
      ? withPhotoSize(`${PANDA_PRODUCTION_API}/api/place-photo?name=${encodeURIComponent(record.photoName)}`, maxDimension)
      : undefined,
    record?.primaryPhotoPath
      ? withPhotoSize(`${PANDA_PRODUCTION_API}${record.primaryPhotoPath}`, maxDimension)
      : undefined,
    record
      ? withPhotoSize(`${PANDA_PRODUCTION_API}/api/partner/venues/${encodeURIComponent(record.id)}/photos/0/image`, maxDimension)
      : undefined,
  ].filter((uri): uri is string => Boolean(uri && uri !== photos[0]?.uri));

  if (photo) {
    return (
      <View style={{ height, width: '100%' }} onLayout={event => setWidth(event.nativeEvent.layout.width)}>
        <ScrollView horizontal pagingEnabled showsHorizontalScrollIndicator={false}
          onMomentumScrollEnd={event => setPage(Math.round(event.nativeEvent.contentOffset.x / Math.max(1, width)))}>
          {photos.map((item, index) => (
            <Pressable key={item.uri} accessibilityRole="button" accessibilityLabel={`Open ${venueName} photo ${index + 1}`}
              onPress={event => { event.stopPropagation(); setGalleryIndex(index); }} style={{ height, width: width || 1 }}>
              {index === page ? <Image
                key={item.uri + ':' + retryKey}
                source={{
                  uri: index === 0 && coverFallbackIndex > 0
                    ? coverFallbackUris[Math.min(coverFallbackIndex - 1, coverFallbackUris.length - 1)] || item.uri
                    : item.uri,
                }}
                contentFit="cover"
                cachePolicy="none"
                transition={transition}
                onLoad={() => {
                  if (retryTimer.current) clearTimeout(retryTimer.current);
                  retryTimer.current = null;
                  setRetryCount(0);
                }}
                onError={event => {
                  if (index === 0 && retryCount === 0 && isTransientPhotoError(event.error)) {
                    setRetryCount(1);
                    retryTimer.current = setTimeout(() => {
                      retryTimer.current = null;
                      setRetryKey(current => current + 1);
                    }, String(event.error || '').includes('429') ? 850 : 450);
                    return;
                  }
                  if (index === 0 && coverFallbackIndex < coverFallbackUris.length) {
                    setRetryCount(0);
                    setCoverFallbackIndex(current => Math.min(current + 1, coverFallbackUris.length));
                  }
                }}
                accessibilityLabel={`${venueName} photo ${index + 1} of ${photos.length}`}
                style={{ height, width: '100%', backgroundColor: photoBackgroundColor ?? colors.secondary }}
              /> : null}
            </Pressable>
          ))}
        </ScrollView>
        {photos.length > 1 ? <Text style={{ position: 'absolute', right: 5, bottom: 5,
          color: '#fff', backgroundColor: '#0009', borderRadius: 8, paddingHorizontal: 5, fontSize: 10 }}>
          {Math.min(page + 1, photos.length)}/{photos.length}
        </Text> : null}
        <VenueGallery visible={galleryIndex !== null} initialIndex={galleryIndex ?? 0} photos={photos}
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
});