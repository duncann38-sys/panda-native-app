export type PlannerLocationCoordinates = {
  latitude: number;
  longitude: number;
};

export type PlannerLocationSelection = PlannerLocationCoordinates & {
  placeId: string;
  name: string;
  address: string;
  countryCode?: string;
};

export type PlannerLocationSuggestion = {
  placeId: string;
  description: string;
  primaryText: string;
  secondaryText: string;
};

export function parsePlannerLocationSuggestions(payload: unknown): PlannerLocationSuggestion[] {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return [];
  const values = (payload as { suggestions?: unknown }).suggestions;
  if (!Array.isArray(values)) return [];
  return values.flatMap((value) => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return [];
    const item = value as Record<string, unknown>;
    if (typeof item.placeId !== 'string' || !/^ChI[A-Za-z0-9_-]{5,}$/.test(item.placeId)
      || typeof item.description !== 'string' || !item.description.trim()) return [];
    return [{
      placeId: item.placeId,
      description: item.description.trim(),
      primaryText: typeof item.primaryText === 'string' && item.primaryText.trim()
        ? item.primaryText.trim() : item.description.trim(),
      secondaryText: typeof item.secondaryText === 'string' ? item.secondaryText.trim() : '',
    }];
  }).slice(0, 6);
}

export function parsePlannerLocationSelection(payload: unknown): PlannerLocationSelection | null {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null;
  const value = (payload as { location?: unknown }).location;
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const location = value as Record<string, unknown>;
  if (typeof location.placeId !== 'string' || !/^ChI[A-Za-z0-9_-]{5,}$/.test(location.placeId)
    || typeof location.name !== 'string' || !location.name.trim()
    || typeof location.address !== 'string' || !location.address.trim()
    || typeof location.latitude !== 'number' || !Number.isFinite(location.latitude)
    || Math.abs(location.latitude) > 90
    || typeof location.longitude !== 'number' || !Number.isFinite(location.longitude)
    || Math.abs(location.longitude) > 180) return null;
  const countryCode = typeof location.countryCode === 'string' && /^[A-Za-z]{2}$/.test(location.countryCode)
    ? location.countryCode.toUpperCase()
    : undefined;
  return {
    placeId: location.placeId,
    name: location.name.trim(),
    address: location.address.trim(),
    latitude: location.latitude,
    longitude: location.longitude,
    ...(countryCode ? { countryCode } : {}),
  };
}

export function plannerLocationRequestUrl(
  apiBase: string,
  options: {
    input?: string;
    geocode?: boolean;
    placeId?: string;
    sessionToken?: string;
    global?: boolean;
    coordinates?: PlannerLocationCoordinates | null;
  },
) {
  const url = new URL(`${apiBase.replace(/\/+$/, '')}/api/partner/planner-location`);
  if (options.input?.trim()) url.searchParams.set('input', options.input.trim());
  if (options.geocode && options.input?.trim()) url.searchParams.set('geocode', '1');
  if (options.global) url.searchParams.set('global', '1');
  if (options.placeId?.trim()) url.searchParams.set('placeId', options.placeId.trim());
  if (options.sessionToken?.trim()) url.searchParams.set('sessionToken', options.sessionToken.trim());
  const coordinates = options.coordinates;
  if (coordinates
    && Number.isFinite(coordinates.latitude)
    && Math.abs(coordinates.latitude) <= 90
    && Number.isFinite(coordinates.longitude)
    && Math.abs(coordinates.longitude) <= 180) {
    url.searchParams.set('latitude', String(coordinates.latitude));
    url.searchParams.set('longitude', String(coordinates.longitude));
  }
  return url.toString();
}

export function createPlannerLocationSessionToken(now = Date.now(), random = Math.random()) {
  const randomPart = Math.max(0, random).toString(36).slice(2, 11) || '0';
  return `planner-${Math.max(0, Math.trunc(now)).toString(36)}-${randomPart}`;
}
