type OpeningRange = {
  start: number;
  end: number;
  startLabel: string;
  endLabel: string;
};

function cleanTimeLabel(value: string): string {
  return value.replace(/\./g, '').replace(/\s+/g, ' ').trim().toUpperCase();
}

function minutesAtTime(value: string): number | null {
  const match = cleanTimeLabel(value).match(/^(\d{1,2})(?::(\d{2}))?\s*([AP])M$/);
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2] ?? 0);
  if (hour < 1 || hour > 12 || minute > 59) return null;
  return (hour % 12 + (match[3] === 'P' ? 12 : 0)) * 60 + minute;
}

function rangesFor(schedule: string): OpeningRange[] {
  const ranges: OpeningRange[] = [];
  const expression = /(\d{1,2}(?::\d{2})?\s*[ap]\.?m\.?)\s*(?:-|–|—|\bto\b)\s*(\d{1,2}(?::\d{2})?\s*[ap]\.?m\.?)/gi;
  for (const match of schedule.matchAll(expression)) {
    const start = minutesAtTime(match[1]);
    const end = minutesAtTime(match[2]);
    if (start === null || end === null) continue;
    ranges.push({
      start,
      end: end < start ? end + 24 * 60 : end,
      startLabel: cleanTimeLabel(match[1]),
      endLabel: cleanTimeLabel(match[2]),
    });
  }
  return ranges;
}

export function retailOpeningTimeLabel(
  openingHours: readonly string[] | null | undefined,
  openNow: boolean | null | undefined,
  now = new Date(),
): string | null {
  if (!Array.isArray(openingHours) || openingHours.length === 0) return null;
  const weekday = new Intl.DateTimeFormat('en-US', { weekday: 'long' }).format(now);
  const today = openingHours.find((line) => (
    typeof line === 'string' && new RegExp(`^\\s*${weekday}\\s*:`, 'i').test(line)
  ));
  if (!today) return null;

  const colon = today.indexOf(':');
  const schedule = today.slice(colon + 1).replace(/[\u00a0\u202f]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!schedule) return null;
  if (/^closed\b/i.test(schedule)) return 'Closed today';
  if (/open 24 hours/i.test(schedule)) return 'Open 24 hours';

  const ranges = rangesFor(schedule);
  if (!ranges.length) return null;
  const currentMinutes = now.getHours() * 60 + now.getMinutes();

  if (openNow === true) {
    const activeRange = ranges.find((range) => currentMinutes >= range.start && currentMinutes < range.end);
    if (activeRange) return `Open until ${activeRange.endLabel}`;
  }

  if (openNow === false) {
    const nextRange = ranges.find((range) => range.start > currentMinutes);
    if (nextRange) return `Opens ${nextRange.startLabel}`;
    return 'Closed today';
  }

  return `Today's hours ${ranges.map((range) => `${range.startLabel}–${range.endLabel}`).join(' and ')}`;
}
