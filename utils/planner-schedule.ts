import type { PlannerRuleMode, PlannerMorningOption } from './planner-rules';

export type PlannerOpeningPeriod = {
  open?: { day?: number; hour?: number; minute?: number };
  close?: { day?: number; hour?: number; minute?: number };
};

export type PlannerSchedule = {
  openNow?: boolean | null;
  regularOpeningPeriods?: PlannerOpeningPeriod[] | null;
  currentOpeningPeriods?: PlannerOpeningPeriod[] | null;
  openingHours?: string[] | null;
  utcOffsetMinutes?: number | null;
};

type PlannerSlotTime = { day: number; minute: number; dayOffset: number };

const MINUTES_PER_DAY = 24 * 60;
const MINUTES_PER_WEEK = 7 * MINUTES_PER_DAY;
const WEEKDAY_INDEX: Record<string, number> = {
  sun: 0, sunday: 0,
  mon: 1, monday: 1,
  tue: 2, tues: 2, tuesday: 2,
  wed: 3, wednesday: 3,
  thu: 4, thur: 4, thurs: 4, thursday: 4,
  fri: 5, friday: 5,
  sat: 6, saturday: 6,
};

function parseOpeningTime(hourValue: string, minuteValue: string | undefined, meridiem: string | undefined) {
  const hour = Number(hourValue);
  const minute = Number(minuteValue || 0);
  if (!Number.isInteger(hour) || !Number.isInteger(minute) || minute > 59) return null;
  if (meridiem) {
    if (hour < 1 || hour > 12) return null;
    return ((hour % 12) + (meridiem.toLowerCase() === 'pm' ? 12 : 0)) * 60 + minute;
  }
  if (hour < 0 || hour > 24 || (hour === 24 && minute !== 0)) return null;
  return hour * 60 + minute;
}

/** Convert Discovery's formatted Google weekday hours into the same schedule format as Planner search. */
export function plannerOpeningPeriodsFromText(openingHours: string[] = []): PlannerOpeningPeriod[] {
  const periods: PlannerOpeningPeriod[] = [];
  for (const line of openingHours) {
    const dayMatch = line.match(/^\s*([a-z]+)\s*:\s*(.*?)\s*$/i);
    if (!dayMatch) continue;
    const day = WEEKDAY_INDEX[dayMatch[1].toLowerCase()];
    if (day === undefined || /\bclosed\b/i.test(dayMatch[2])) continue;
    if (/open\s+24\s+hours/i.test(dayMatch[2])) {
      periods.push({ open: { day, hour: 0, minute: 0 }, close: { day, hour: 24, minute: 0 } });
      continue;
    }
    const ranges = [...dayMatch[2].matchAll(/(\d{1,2})(?::(\d{2}))?\s*(AM|PM)?\s*(?:-|–|—|to)\s*(\d{1,2})(?::(\d{2}))?\s*(AM|PM)?/gi)];
    for (const range of ranges) {
      const openMinute = parseOpeningTime(range[1], range[2], range[3]);
      const closeMinute = parseOpeningTime(range[4], range[5], range[6]);
      if (openMinute === null || closeMinute === null) continue;
      const closeDayOffset = closeMinute <= openMinute ? 1 : Math.floor(closeMinute / MINUTES_PER_DAY);
      const normalizedCloseMinute = closeMinute % MINUTES_PER_DAY;
      periods.push({
        open: { day, hour: Math.floor(openMinute / 60), minute: openMinute % 60 },
        close: {
          day: (day + closeDayOffset) % 7,
          hour: Math.floor(normalizedCloseMinute / 60),
          minute: normalizedCloseMinute % 60,
        },
      });
    }
  }
  return periods;
}

function slotTime(
  mode: PlannerRuleMode,
  label: string,
  now: Date,
  utcOffsetMinutes: number,
): PlannerSlotTime[] | null {
  const venueLocalNow = new Date(now.getTime() + utcOffsetMinutes * 60_000);
  const today = venueLocalNow.getUTCDay();
  const nowMinute = venueLocalNow.getUTCHours() * 60 + venueLocalNow.getUTCMinutes();
  if (mode === 'morning') {
    if (label !== 'Coffee' && label !== 'Breakfast') return null;
    return [{ day: today, minute: nowMinute, dayOffset: 0 }];
  }

  const plannedMinutes: Record<PlannerRuleMode, Record<string, number>> = {
    morning: {},
    lunch: { Lunch: 13 * 60, Drinks: 13 * 60 + 30 },
    night: { Dinner: 19 * 60 + 30, Drinks: 21 * 60 + 30, 'Late night': 22 * 60 + 30 },
  };
  const minute = plannedMinutes[mode][label];
  if (minute === undefined) return null;
  const planStart = mode === 'lunch' ? 13 * 60 : 19 * 60 + 30;
  const planDayOffset = planStart <= nowMinute ? 1 : 0;
  if (mode === 'night' && label === 'Late night') {
    return [
      { day: (today + planDayOffset) % 7, minute, dayOffset: planDayOffset },
      { day: (today + planDayOffset + 1) % 7, minute: 30, dayOffset: planDayOffset + 1 },
      { day: (today + planDayOffset + 1) % 7, minute: 2 * 60 + 59, dayOffset: planDayOffset + 1 },
    ];
  }
  const dayOffset = planDayOffset + Math.floor(minute / MINUTES_PER_DAY);
  return [{ day: (today + dayOffset) % 7, minute: minute % MINUTES_PER_DAY, dayOffset }];
}

function periodMinute(day: number, hour: number, minute: number) {
  const extraDay = Math.floor(hour / 24);
  return (day + extraDay) * MINUTES_PER_DAY + (hour % 24) * 60 + minute;
}

function validClockPoint(value: PlannerOpeningPeriod['open'] | PlannerOpeningPeriod['close']) {
  return value
    && Number.isInteger(value.day) && value.day! >= 0 && value.day! <= 6
    && Number.isInteger(value.hour) && value.hour! >= 0 && value.hour! <= 24
    && Number.isInteger(value.minute ?? 0) && (value.minute ?? 0) >= 0 && (value.minute ?? 0) <= 59;
}

function isOpenAt(periods: PlannerOpeningPeriod[], day: number, minute: number) {
  const target = day * MINUTES_PER_DAY + minute;
  return periods.some((period) => {
    if (!validClockPoint(period.open)) return false;
    const open = period.open!;
    const start = periodMinute(open.day!, open.hour!, open.minute ?? 0);
    if (!period.close) {
      return target >= start && target < start + MINUTES_PER_DAY;
    }
    if (!validClockPoint(period.close)) return false;
    const close = period.close!;
    let end = periodMinute(close.day!, close.hour!, close.minute ?? 0);
    while (end <= start) end += MINUTES_PER_WEEK;
    for (const shift of [-MINUTES_PER_WEEK, 0, MINUTES_PER_WEEK]) {
      const shiftedTarget = target + shift;
      if (shiftedTarget >= start && shiftedTarget < end) return true;
    }
    return false;
  });
}

/** Morning uses live open status; lunch/night validate the planned local opening window. */
export function plannerVenueOpenForSlot(
  schedule: PlannerSchedule,
  mode: PlannerRuleMode,
  label: string,
  morningOption: PlannerMorningOption = 'on-the-go',
  now = new Date(),
) {
  if (mode === 'morning') return schedule.openNow === true;
  const offsetMinutes = Number.isFinite(schedule.utcOffsetMinutes)
    ? Number(schedule.utcOffsetMinutes)
    : -now.getTimezoneOffset();
  const targets = slotTime(mode, label, now, offsetMinutes);
  if (!targets) return false;
  const regularOpeningPeriods = schedule.regularOpeningPeriods?.length
    ? schedule.regularOpeningPeriods
    : plannerOpeningPeriodsFromText(schedule.openingHours ?? []);
  return targets.every((target) => {
    const periods = target.dayOffset === 0 && schedule.currentOpeningPeriods?.length
      ? schedule.currentOpeningPeriods
      : regularOpeningPeriods;
    return Array.isArray(periods) && periods.length > 0
      && isOpenAt(periods, target.day, target.minute);
  });
}

export function plannerSlotTimeLabel(
  mode: PlannerRuleMode,
  label: string,
  _morningOption: PlannerMorningOption = 'on-the-go',
) {
  if (mode === 'morning') return 'Open now';
  const times: Record<PlannerRuleMode, Record<string, string>> = {
    morning: {},
    lunch: { Lunch: '1:00 PM', Drinks: '1:30 PM' },
    night: { Dinner: '7:30 PM', Drinks: '9:30 PM', 'Late night': '10:30 PM, 12:30 AM and open until 3:00 AM' },
  };
  return times[mode][label] || 'Planned opening time';
}
