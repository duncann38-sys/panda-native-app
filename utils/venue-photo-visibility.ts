type PhotoVisibilitySurface = string;

type VenuePhotoViewToken = {
  isViewable?: boolean;
  item?: { id?: unknown };
};

export function isVenueDiscoveryRoute(path: string): boolean {
  const normalized = path.trim().replace(/\/+$/, '') || '/';
  return normalized === '/'
    || normalized === '/index'
    || normalized.endsWith('/(tabs)')
    || normalized.endsWith('/(tabs)/index');
}

const visibleVenueIds = new Map<PhotoVisibilitySurface, Set<string>>();
const subscribers = new Map<string, Set<() => void>>();

export function mergeVisibleVenuePhotoIds(
  ...groups: ReadonlyArray<ReadonlyArray<VenuePhotoViewToken>>
): string[] {
  const ids = new Set<string>();
  for (const group of groups) {
    for (const token of group) {
      const id = token.item?.id;
      if (token.isViewable && typeof id === 'string' && id) ids.add(id);
    }
  }
  return [...ids];
}

function subscriptionKey(surface: PhotoVisibilitySurface, venueId: string) {
  return `${surface}\u0000${venueId}`;
}

export function isVenuePhotoVisible(surface: PhotoVisibilitySurface, venueId: string) {
  return visibleVenueIds.get(surface)?.has(venueId) ?? false;
}

export function subscribeVenuePhotoVisibility(
  surface: PhotoVisibilitySurface,
  venueId: string,
  listener: () => void,
) {
  const key = subscriptionKey(surface, venueId);
  const listeners = subscribers.get(key) ?? new Set<() => void>();
  listeners.add(listener);
  subscribers.set(key, listeners);
  return () => {
    listeners.delete(listener);
    if (!listeners.size) subscribers.delete(key);
  };
}

export function publishVisibleVenuePhotos(
  surface: PhotoVisibilitySurface,
  venueIds: Iterable<string>,
) {
  const previous = visibleVenueIds.get(surface) ?? new Set<string>();
  const next = new Set(venueIds);
  if (previous.size === next.size && [...previous].every((id) => next.has(id))) return;

  if (next.size) visibleVenueIds.set(surface, next);
  else visibleVenueIds.delete(surface);

  for (const id of new Set([...previous, ...next])) {
    if (previous.has(id) === next.has(id)) continue;
    for (const listener of subscribers.get(subscriptionKey(surface, id)) ?? []) listener();
  }
}
