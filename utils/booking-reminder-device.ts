import * as Notifications from 'expo-notifications';
import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import {
  bookingReminderPlan,
  createBookingReminderScheduler,
  pandaPlanReminderBooking,
  reminderFingerprint,
  type ReminderBooking,
} from './booking-reminders';
import type { PandaTable } from './panda-me-firestore';
import { createProfilePreferenceStorage, parseProfilePreferences } from './profile-preferences';

const KIND = 'panda-booking-reminder';
const CHANNEL = 'panda-booking-reminders';
const preferences = createProfilePreferenceStorage(
  { getItem: SecureStore.getItemAsync, setItem: SecureStore.setItemAsync }, AsyncStorage, true,
);
export const reminderKey = (value: string) => Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, value);

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false,
  }),
});

export const bookingReminderDevice = createBookingReminderScheduler({
  key: reminderKey,
  async list() {
    return (await Notifications.getAllScheduledNotificationsAsync())
      .filter(n => n.content.data?.kind === KIND)
      .map(n => ({
        id: n.identifier, owner: String(n.content.data.owner), booking: String(n.content.data.booking),
        fingerprint: String(n.content.data.fingerprint),
        environment: String(n.content.data.environment || ''),
      }));
  },
  async cancel(id) {
    await Notifications.cancelScheduledNotificationAsync(id);
    await Notifications.dismissNotificationAsync(id);
  },
  async permit(ask) {
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync(CHANNEL, {
        name: 'Booking reminders', importance: Notifications.AndroidImportance.DEFAULT,
        lockscreenVisibility: Notifications.AndroidNotificationVisibility.PRIVATE,
      });
    }
    let permission = await Notifications.getPermissionsAsync();
    if (!permission.granted && ask && permission.canAskAgain) permission = await Notifications.requestPermissionsAsync();
    return permission.granted || permission.ios?.status === Notifications.IosAuthorizationStatus.PROVISIONAL;
  },
  async schedule(id, owner, booking, b, reminder) {
    const test = b.environment === 'sandbox';
    const plan = b.environment === 'panda-plan';
    await Notifications.scheduleNotificationAsync({
      identifier: id,
      content: {
        title: plan ? 'Your Panda plan' : test ? 'Panda test booking reminder' : 'Your Panda booking',
        body: plan
          ? `${reminder.kind === 'day-before' ? 'Tomorrow' : 'In two hours'}: ${b.venueName} at ${b.startDateTime.slice(11)} local time.`
          : `${reminder.kind === 'day-before' ? 'Tomorrow' : 'In two hours'}: ${b.venueName}, ${b.startDateTime.slice(11)} (restaurant time), party of ${b.partySize}.${test ? ' Sandbox test only—not a real table.' : ''}`,
        sound: 'default',
        data: {
          kind: KIND,
          owner,
          booking,
          fingerprint: reminderFingerprint(b),
          environment: b.environment,
          route: plan ? '/(tabs)/panda-me' : '/bookings',
          ...(plan ? { planId: b.id } : {}),
        },
      },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: new Date(reminder.at), channelId: CHANNEL },
    });
  },
});

export async function syncPandaPlanReminder(uid: string, table: PandaTable) {
  const booking = pandaPlanReminderBooking(table);
  if (!booking) return;
  await bookingReminderDevice.setOwner(uid);
  const bookingKey = await reminderKey(booking.id);
  const scheduled = await bookingReminderDevice.states(uid);
  const existing = scheduled.filter(
    (item) => item.booking === bookingKey && item.environment === 'panda-plan',
  );
  if (!existing.length) return;
  if (table.status !== 'upcoming' || !bookingReminderPlan(booking).length) {
    await bookingReminderDevice.set(uid, booking, false);
    return;
  }
  if (existing.some((item) => item.fingerprint !== reminderFingerprint(booking))) {
    await bookingReminderDevice.set(uid, booking as ReminderBooking, true);
  }
}

export async function bookingNotificationsEnabled(uid: string) {
  return parseProfilePreferences(await preferences.read(uid)).notificationsEnabled;
}

export function listenForBookingReminders(
  uid: string,
  open: (data: Record<string, unknown>) => void,
) {
  let active = true;
  const handle = async (response: Notifications.NotificationResponse | null) => {
    const data = response?.notification.request.content.data;
    if (!data || data.kind !== KIND) return;
    const owner = await reminderKey(uid);
    if (active && data.owner === owner) {
      open(data);
      await Notifications.clearLastNotificationResponseAsync();
    }
  };
  const listener = Notifications.addNotificationResponseReceivedListener(response => { void handle(response).catch(() => {}); });
  void Notifications.getLastNotificationResponseAsync().then(handle).catch(() => {});
  return () => { active = false; listener.remove(); };
}
