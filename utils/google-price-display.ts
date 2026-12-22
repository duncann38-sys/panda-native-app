type GoogleMoney = {
  currencyCode: string;
  units?: string;
  nanos?: number;
};

export type GooglePriceRange = {
  startPrice?: GoogleMoney;
  endPrice?: GoogleMoney;
};

function googleMoney(value: unknown): GoogleMoney | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const record = value as Record<string, unknown>;
  const currencyCode = typeof record.currencyCode === 'string' ? record.currencyCode.toUpperCase() : '';
  if (!/^[A-Z]{3}$/.test(currencyCode)) return undefined;
  const unitsValue = record.units;
  const units = typeof unitsValue === 'number' && Number.isFinite(unitsValue)
    ? String(unitsValue)
    : typeof unitsValue === 'string' && /^-?\d+(?:\.\d+)?$/.test(unitsValue)
      ? unitsValue
      : undefined;
  const nanosValue = record.nanos;
  const nanos = typeof nanosValue === 'number' && Number.isFinite(nanosValue)
    ? nanosValue
    : typeof nanosValue === 'string' && /^-?\d+$/.test(nanosValue)
      ? Number(nanosValue)
      : undefined;
  if (units === undefined && nanos === undefined) return undefined;
  if (nanos !== undefined && Math.abs(nanos) >= 1_000_000_000) return undefined;
  return { currencyCode, ...(units !== undefined ? { units } : {}), ...(nanos !== undefined ? { nanos } : {}) };
}

export function normalizeGooglePriceRange(value: unknown): GooglePriceRange | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const record = value as Record<string, unknown>;
  const startPrice = googleMoney(record.startPrice);
  const endPrice = googleMoney(record.endPrice);
  if (!startPrice && !endPrice) return undefined;
  return { ...(startPrice ? { startPrice } : {}), ...(endPrice ? { endPrice } : {}) };
}

function formattedMoney(value: GoogleMoney): string | null {
  const amount = Number(value.units ?? 0) + Number(value.nanos ?? 0) / 1_000_000_000;
  if (!Number.isFinite(amount) || amount < 0) return null;
  try {
    return new Intl.NumberFormat('en-GB', {
      style: 'currency',
      currency: value.currencyCode,
      maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    return null;
  }
}

function priceLevelLabel(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const normalized = value.trim().toUpperCase();
  const enumLabels: Record<string, string> = {
    PRICE_LEVEL_FREE: 'Free',
    PRICE_LEVEL_INEXPENSIVE: 'Inexpensive',
    PRICE_LEVEL_MODERATE: 'Moderate',
    PRICE_LEVEL_EXPENSIVE: 'Expensive',
    PRICE_LEVEL_VERY_EXPENSIVE: 'Very expensive',
  };
  if (enumLabels[normalized]) return enumLabels[normalized];
  const symbolCount = (value.match(/[£$€¥]/g) ?? []).length;
  return symbolCount === 1 ? 'Inexpensive'
    : symbolCount === 2 ? 'Moderate'
      : symbolCount === 3 ? 'Expensive'
        : symbolCount === 4 ? 'Very expensive' : null;
}

export function googlePriceEstimateLabel(
  priceLevel: unknown,
  priceRange: unknown,
): string | null {
  const range = normalizeGooglePriceRange(priceRange);
  if (range?.startPrice && range?.endPrice) {
    const start = formattedMoney(range.startPrice);
    const end = formattedMoney(range.endPrice);
    if (start && end) return start === end ? `Google price range · ${start}` : `Google price range · ${start}–${end}`;
  }
  if (range?.startPrice) {
    const start = formattedMoney(range.startPrice);
    if (start) return `Google price range · from ${start}`;
  }
  if (range?.endPrice) {
    const end = formattedMoney(range.endPrice);
    if (end) return `Google price range · up to ${end}`;
  }
  const level = priceLevelLabel(priceLevel);
  return level ? `Google price level · ${level}` : null;
}
