export function getBangingPhotoUri(
  apiBase: string,
  venueId: string,
  index: number,
  photoName: string | undefined,
  useDirectPhotoName: boolean,
  maxDimension = 900,
) {
  if (useDirectPhotoName && photoName && /^places\/[^/]+\/photos\/[^/]+$/.test(photoName)) {
    return `${apiBase}/api/place-photo?name=${encodeURIComponent(photoName)}&max=${maxDimension}`;
  }
  return `${apiBase}/api/partner/venues/${encodeURIComponent(venueId)}/photos/${index}/image?max=${maxDimension}`;
}

function withMaxDimension(uri: string, maxDimension: number) {
  const maxParameter = /([?&]max=)\d+/;
  if (maxParameter.test(uri)) return uri.replace(maxParameter, `$1${maxDimension}`);
  return `${uri}${uri.includes('?') ? '&' : '?'}max=${maxDimension}`;
}

export function getBangingPhotoFallbackUris(
  apiBase: string,
  venueId: string,
  primaryPhotoPath?: string,
  maxDimension = 900,
) {
  const defaultPhotoPath =
    `/api/partner/venues/${encodeURIComponent(venueId)}/photos/0/image`;
  const paths = [
    primaryPhotoPath?.startsWith('/api/partner/venues/') ? primaryPhotoPath : undefined,
    defaultPhotoPath,
  ].filter((path): path is string => Boolean(path));
  return [...new Set(paths.map(path => withMaxDimension(`${apiBase}${path}`, maxDimension)))];
}
