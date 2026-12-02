import { useCallback, useSyncExternalStore } from 'react';
import {
  isVenuePhotoVisible,
  subscribeVenuePhotoVisibility,
} from '@/utils/venue-photo-visibility';

export type VenuePhotoVisibilitySurface = 'banging' | 'discovery';

export function useVenuePhotoVisibility(
  surface: VenuePhotoVisibilitySurface | undefined,
  venueId: string,
) {
  const subscribe = useCallback(
    (listener: () => void) => surface
      ? subscribeVenuePhotoVisibility(surface, venueId, listener)
      : () => {},
    [surface, venueId],
  );
  const getSnapshot = useCallback(
    () => surface ? isVenuePhotoVisible(surface, venueId) : true,
    [surface, venueId],
  );
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
