export type PandaRatingMarks = {
  adultCount: number;
  hasBaby: boolean;
};

/** Map the exact score to adult whole-point marks and one baby half-point mark. */
export function pandaRatingMarks(rating: string | number): PandaRatingMarks {
  const parsed = typeof rating === 'number' ? rating : Number.parseFloat(rating);
  const score = Number.isFinite(parsed) ? Math.max(0, Math.min(5, parsed)) : 0;
  const halfPointUnits = Math.round(score * 2);
  return {
    adultCount: Math.floor(halfPointUnits / 2),
    hasBaby: halfPointUnits % 2 === 1,
  };
}
