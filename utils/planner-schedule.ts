import type { PlannerRuleMode, PlannerMorningOption } from './planner-rules';

export type PlannerOpeningPeriod = {
  open?: { day?: number; hour?: number; minute?: number };
  close?: { day?: number; hour?: number; minute?: number };
};

export type PlannerSchedule = {
  openNow?: boolean | null;
  regularOpeningPeriods?: PlannerOpeningPeriod[] | null;
  currentOpeningPeriods?: PlannerOpeningPeriod[] | null;
  utcOffsetMinutes?: number | null;
};

type PlannerSlotTime = { day: number; minute: number; dayOffset: number };

const MINUTES_PER_DAY = 24 * 60;
const MINUTES_PER_WEEK = 7 * MINUTES_PER_DAY;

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
  return targets.every((target) => {
    const periods = target.dayOffset === 0 && schedule.currentOpeningPeriods?.length
      ? schedule.currentOpeningPeriods
      : schedule.regularOpeningPeriods;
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
