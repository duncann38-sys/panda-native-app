export const PHOTO_LOAD_TIMEOUT_MS = 9_000;
export const PHOTO_VISIBILITY_START_FALLBACK_MS = 700;

export type PhotoLoadTimeoutAction = 'fallback' | 'fail';

/** Retry one alternate URL at most once, then show the explicit failure state. */
export function photoLoadTimeoutAction(
  hasFallback: boolean,
  usingFallback: boolean,
): PhotoLoadTimeoutAction {
  return hasFallback && !usingFallback ? 'fallback' : 'fail';
}
