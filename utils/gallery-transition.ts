export type GallerySlot = 0 | 1;

export type GalleryTransitionState = {
  visibleSlot: GallerySlot;
  photoIndexes: [number | null, number | null];
  requestIds: [number, number];
  pendingSlot: GallerySlot | null;
  nextRequestId: number;
};

const otherSlot = (slot: GallerySlot): GallerySlot => slot === 0 ? 1 : 0;

export function gallerySwipeTargetIndex(
  startIndex: number,
  deltaX: number,
  photoCount: number,
  threshold = 50,
): number | null {
  if (
    !Number.isInteger(startIndex)
    || !Number.isFinite(deltaX)
    || !Number.isInteger(photoCount)
    || photoCount <= 0
    || Math.abs(deltaX) < threshold
  ) return null;

  const target = startIndex + (deltaX < 0 ? 1 : -1);
  return target >= 0 && target < photoCount ? target : null;
}

export function createGalleryTransition(initialIndex: number | null): GalleryTransitionState {
  return {
    visibleSlot: 0,
    photoIndexes: [initialIndex, null],
    requestIds: [0, 0],
    pendingSlot: null,
    nextRequestId: 1,
  };
}

export function visibleGalleryPhotoIndex(state: GalleryTransitionState): number | null {
  return state.photoIndexes[state.visibleSlot];
}

export function selectedGalleryPhotoIndex(state: GalleryTransitionState): number | null {
  return state.pendingSlot === null
    ? visibleGalleryPhotoIndex(state)
    : state.photoIndexes[state.pendingSlot];
}

export function requestGalleryPhoto(
  state: GalleryTransitionState,
  targetIndex: number,
  photoCount: number,
): GalleryTransitionState {
  if (!Number.isInteger(targetIndex) || photoCount <= 0) return state;
  const target = Math.max(0, Math.min(photoCount - 1, targetIndex));
  if (target === visibleGalleryPhotoIndex(state) && state.pendingSlot !== null) {
    const photoIndexes: [number | null, number | null] = [...state.photoIndexes];
    photoIndexes[state.pendingSlot] = null;
    return { ...state, photoIndexes, pendingSlot: null };
  }
  if (target === selectedGalleryPhotoIndex(state)) return state;

  if (state.pendingSlot === null) {
    const retainedSlot = otherSlot(state.visibleSlot);
    if (state.photoIndexes[retainedSlot] === target) {
      return { ...state, visibleSlot: retainedSlot };
    }
  }

  const slot = state.pendingSlot ?? otherSlot(state.visibleSlot);
  const photoIndexes: [number | null, number | null] = [...state.photoIndexes];
  const requestIds: [number, number] = [...state.requestIds];
  photoIndexes[slot] = target;
  requestIds[slot] = state.nextRequestId;
  return {
    ...state,
    photoIndexes,
    requestIds,
    pendingSlot: slot,
    nextRequestId: state.nextRequestId + 1,
  };
}

export function completeGalleryPhotoLoad(
  state: GalleryTransitionState,
  slot: GallerySlot,
  photoIndex: number,
  requestId: number,
): GalleryTransitionState {
  if (
    state.pendingSlot !== slot
    || state.photoIndexes[slot] !== photoIndex
    || state.requestIds[slot] !== requestId
  ) return state;

  // Keep the outgoing image mounted as the second layer. It crossfades out
  // after this slot becomes visible and can be reused for a quick back-swipe.
  return { ...state, visibleSlot: slot, pendingSlot: null };
}

export function failGalleryPhotoLoad(
  state: GalleryTransitionState,
  slot: GallerySlot,
  photoIndex: number,
  requestId: number,
): GalleryTransitionState {
  if (
    state.pendingSlot !== slot
    || state.photoIndexes[slot] !== photoIndex
    || state.requestIds[slot] !== requestId
  ) return state;

  const photoIndexes: [number | null, number | null] = [...state.photoIndexes];
  photoIndexes[slot] = null;
  return { ...state, photoIndexes, pendingSlot: null };
}
