import { useEffect, useMemo, useState } from 'react';
import { AppState, Platform, Switch, Text, View } from 'react-native';
import { useAuth } from '@/context/auth';
import { useColors } from '@/hooks/useColors';
import {
  bookingReminderPlan,
  pandaPlanReminderBooking,
  type ReminderBooking,
} from '@/utils/booking-reminders';
import {
  bookingNotificationsEnabled,
  bookingReminderDevice,
  reminderKey,
  syncPandaPlanReminder,
} from '@/utils/booking-reminder-device';
import type { PandaTable } from '@/utils/panda-me-firestore';

export function PandaPlanReminderControl({ table }: { table: PandaTable }) {
  const { account } = useAuth();
  const colors = useColors();
  const booking = useMemo(() => pandaPlanReminderBooking(table), [
    table.id,
    table.status,
    table.dateTime,
    table.venueName,
    table.partySize,
  ]);
  const [enabled, setEnabled] = useState(false);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [unavailable, setUnavailable] = useState('');
  const reminders = useMemo(() => {
    if (!booking) return [];
    try {
      return bookingReminderPlan(booking);
    } catch {
      return [];
    }
  }, [booking]);

  useEffect(() => {
    let active = true;
    const refresh = async () => {
      if (!account?.uid || !booking) {
        if (active) {
          setEnabled(false);
          setReady(true);
          setUnavailable('Sign in to set a reminder on this phone.');
        }
        return;
      }
      try {
        await syncPandaPlanReminder(account.uid, table);
        const key = await reminderKey(booking.id);
        const current = await bookingReminderDevice.states(account.uid);
        if (active) {
          setEnabled(current.some(item => item.booking === key && item.environment === 'panda-plan'));
          setUnavailable(reminders.length ? '' : 'The reminder time has passed or could not be verified.');
          setReady(true);
        }
      } catch {
        if (active) {
          setUnavailable('Reminders could not be checked. Try again in a moment.');
          setReady(true);
        }
      }
    };
    void refresh();
    const listener = AppState.addEventListener('change', state => {
      if (state === 'active') void refresh();
    });
    return () => {
      active = false;
      listener.remove();
    };
  }, [account?.uid, booking, reminders.length, table.status]);

  const toggle = async (next: boolean) => {
    if (!account?.uid || !booking || busy) return;
    setBusy(true);
    setError('');
    try {
      if (next && !await bookingNotificationsEnabled(account.uid)) {
        throw new Error('Turn on Notifications in Profile settings first.');
      }
      await bookingReminderDevice.set(account.uid, booking as ReminderBooking, next);
      setEnabled(next);
      setUnavailable(next ? '' : unavailable);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'The reminder could not be changed.');
      const key = await reminderKey(booking.id);
      const current = await bookingReminderDevice.states(account.uid).catch(() => []);
      setEnabled(current.some(item => item.booking === key && item.environment === 'panda-plan'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={{ backgroundColor: colors.card, borderColor: colors.border, borderRadius: 14, borderWidth: 1, marginTop: 14, padding: 12 }}>
      <View style={{ alignItems: 'center', flexDirection: 'row', gap: 10, justifyContent: 'space-between' }}>
        <View style={{ flex: 1 }}>
          <Text style={{ color: colors.foreground, fontFamily: 'Inter_700Bold', fontSize: 12 }}>
            Plan reminder
          </Text>
          <Text style={{ color: colors.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 10, lineHeight: 15, marginTop: 3 }}>
            One day and two hours before. Tap the alert to reopen this plan.
          </Text>
        </View>
        <Switch
          accessibilityLabel={`Plan reminder for ${table.venueName}`}
          testID={`plan-reminder-${table.id}`}
          value={enabled}
          disabled={!ready || busy || Platform.OS === 'web' || !account?.uid || !booking || !reminders.length}
          trackColor={{ true: colors.green700 }}
          onValueChange={toggle}
        />
      </View>
      {unavailable ? (
        <Text style={{ color: colors.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 10, lineHeight: 15, marginTop: 6 }}>
          {unavailable}
        </Text>
      ) : null}
      {error ? (
        <Text accessibilityRole="alert" style={{ color: colors.destructive, fontFamily: 'Inter_500Medium', fontSize: 11, lineHeight: 16, marginTop: 6 }}>
          {error}
        </Text>
      ) : null}
    </View>
  );
}
