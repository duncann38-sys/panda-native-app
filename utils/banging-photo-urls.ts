export function getBangingPhotoUri(
  apiBase: string,
  venueId: string,
  index: number,
  photoName: string | undefined,
  useDirectPhotoName: boolean,
) {
  if (useDirectPhotoName && photoName && /^places\/[^/]+\/photos\/[^/]+$/.test(photoName)) {
    return `${apiBase}/api/place-photo?name=${encodeURIComponent(photoName)}&max=400`;
  }
  return `${apiBase}/api/partner/venues/${encodeURIComponent(venueId)}/photos/${index}/image`;
}

export function getBangingPhotoFallbackUris(
  apiBase: string,
  venueId: string,
  primaryPhotoPath?: string,
) {
  const defaultPhotoPath =
    `/api/partner/venues/${encodeURIComponent(venueId)}/photos/0/image`;
  const paths = [
    primaryPhotoPath?.startsWith('/api/partner/venues/') ? primaryPhotoPath : undefined,
    defaultPhotoPath,
  ].filter((path): path is string => Boolean(path));
  return [...new Set(paths)].map((path) => `${apiBase}${path}`);
}
