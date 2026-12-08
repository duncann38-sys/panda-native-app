import { useEffect, useMemo, useState } from 'react';
import { AppState, Platform, StyleSheet, Switch, Text, View } from 'react-native';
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
import {
  setPandaPlanGroupReminder,
  type PandaTable,
} from '@/utils/panda-me-firestore';

export function PandaPlanReminderControl({ table }: { table: PandaTable }) {
  const { account } = useAuth();
  const colors = useColors();
  const isHost = account?.uid === table.hostUid;
  const booking = useMemo(() => pandaPlanReminderBooking(table), [
    table.id,
    table.status,
    table.dateTime,
    table.occasionTitle,
    table.venueName,
    table.partySize,
  ]);
  const [enabled, setEnabled] = useState(false);
  const [groupEnabled, setGroupEnabled] = useState(table.groupReminderEnabled === true);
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
          setGroupEnabled(false);
          setReady(true);
          setUnavailable('Sign in to set a reminder on this phone.');
        }
        return;
      }
      if (active) setGroupEnabled(table.groupReminderEnabled === true);
      try {
        await syncPandaPlanReminder(account.uid, table);
        const key = await reminderKey(booking.id);
        const current = await bookingReminderDevice.states(account.uid);
        if (active) {
          setEnabled(current.some(item => item.booking === key && item.environment === 'panda-plan'));
          setGroupEnabled(table.groupReminderEnabled === true);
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
  }, [
    account?.uid,
    booking,
    isHost,
    reminders.length,
    table.groupReminderEnabled,
    table.status,
  ]);

  const toggle = async (next: boolean) => {
    if (!account?.uid || !booking || busy) return;
    setBusy(true);
    setError('');
    try {
      if (account.uid === table.hostUid) {
        if (next && table.guestUids.length < 2) {
          throw new Error('Invite a friend before turning on shared plan reminders.');
        }
        await setPandaPlanGroupReminder(table.id, next);
        setGroupEnabled(next);
        if (next) {
          if (await bookingNotificationsEnabled(account.uid)) {
            try {
              await bookingReminderDevice.set(account.uid, booking as ReminderBooking, true);
              setEnabled(true);
              setUnavailable('');
            } catch {
              setEnabled(false);
              setError('Shared reminders are on, but this phone could not schedule its own alert.');
            }
          } else {
            setEnabled(false);
            setUnavailable('Guests receive alerts only when Friend message alerts are enabled; this phone needs Notifications permission for its own alert.');
          }
        } else {
          await bookingReminderDevice.set(account.uid, booking as ReminderBooking, false)
            .then(() => {
              setEnabled(false);
              setUnavailable('');
            })
            .catch(() => setError('Shared reminders are off, but this phone could not remove its local alert.'));
        }
        return;
      }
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
      setGroupEnabled(table.groupReminderEnabled === true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <View>
      <View style={{
        alignItems: 'center',
        backgroundColor: colors.card,
        borderColor: colors.border,
        borderRadius: 12,
        borderWidth: 1,
        flexDirection: 'row',
        gap: 8,
        justifyContent: 'space-between',
        marginTop: 8,
        minHeight: 46,
        paddingHorizontal: 10,
        paddingVertical: 5,
      }}>
        <View style={{ flex: 1 }}>
          <Text style={{ color: colors.foreground, fontFamily: 'Inter_700Bold', fontSize: 11 }}>
            {isHost ? 'Remind everyone' : 'Plan reminder'}
          </Text>
          <Text style={{ color: colors.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 9, lineHeight: 12, marginTop: 1 }}>
            {isHost
              ? 'Guests with Friend alerts · 1 day and 2 hours before'
              : 'This phone · 1 day and 2 hours before'}
          </Text>
        </View>
        <Switch
          accessibilityLabel={`${isHost ? 'Shared plan reminder' : 'Plan reminder'} for ${table.occasionTitle || table.venueName}`}
          testID={`plan-reminder-${table.id}`}
          value={isHost ? groupEnabled : enabled}
          disabled={!ready || busy || Platform.OS === 'web' || !account?.uid || !booking || !reminders.length || (isHost && table.guestUids.length < 2)}
          trackColor={{ true: colors.green700 }}
          onValueChange={toggle}
          style={styles.compactSwitch}
        />
      </View>
      {unavailable ? (
        <Text style={{ color: colors.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 9, lineHeight: 13, marginTop: 4 }}>
          {unavailable}
        </Text>
      ) : null}
      {error ? (
        <Text accessibilityRole="alert" style={{ color: colors.destructive, fontFamily: 'Inter_500Medium', fontSize: 10, lineHeight: 14, marginTop: 4 }}>
          {error}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  compactSwitch: {
    transform: [{ scaleX: 0.84 }, { scaleY: 0.84 }],
  },
});
