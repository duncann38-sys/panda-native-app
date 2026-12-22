import React, { useEffect, useRef } from 'react';
import { Platform, useColorScheme } from 'react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { KeyboardProvider } from 'react-native-keyboard-controller';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import {
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
  Inter_700Bold,
  useFonts,
} from '@expo-google-fonts/inter';
import { Stack, usePathname, useRouter } from 'expo-router';
import * as Notifications from 'expo-notifications';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { LiveVenuesProvider } from '@/context/live-venues';
import { SavedVenuesProvider } from '@/context/saved-venues';
import { AuthProvider, useAuth } from '@/context/auth';
import { BookingRemindersProvider } from '@/context/booking-reminders';
import { canEnterPanda } from '@/utils/auth-access';
import { useColors } from '@/hooks/useColors';
import { startVenueActivityDelivery } from '@/utils/record-venue-activity';

// Prevent the splash screen from auto-hiding before asset loading is complete.
SplashScreen.preventAutoHideAsync();

const queryClient = new QueryClient();

function RootLayoutNav() {
  const { ready, account } = useAuth();
  const allowed = canEnterPanda(ready, account);
  const colors = useColors();
  const router = useRouter();
  const handledOpeningNotification = useRef('');
  useEffect(() => {
    Notifications.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: true,
        shouldSetBadge: false,
      }),
    });
    if (Platform.OS !== 'android') return;
    void Notifications.setNotificationChannelAsync('default', {
      name: 'Panda', importance: Notifications.AndroidImportance.DEFAULT,
      vibrationPattern: [0, 250, 250, 250], lightColor: '#C8A13A',
    }).catch(() => {});
    void Notifications.setNotificationChannelAsync('panda-messages', {
      name: 'Panda messages',
      importance: Notifications.AndroidImportance.HIGH,
      vibrationPattern: [0, 300, 150, 300],
      lightColor: '#C8A13A',
      sound: 'default',
      enableVibrate: true,
    }).catch(() => {});
  }, []);
  useEffect(() => {
    const handleResponse = (response: Notifications.NotificationResponse | null) => {
      if (!response || !allowed) return;
      const content = response.notification.request.content;
      const data = content.data as Record<string, unknown> | undefined;
      if (data?.kind === 'PANDA_ROUTE_CHANGE') {
        const id = response.notification.request.identifier;
        if (handledOpeningNotification.current === id) return;
        handledOpeningNotification.current = id;
        const venueData = typeof data.directionsVenueData === 'string' ? data.directionsVenueData : '';
        router.push({
          pathname: '/(tabs)/map',
          params: {
            directionsVenueId: String(data.venueId || ''),
            directionsVenueData: venueData,
            directionsReturn: 'map',
            returnTo: 'panda-me',
          },
        });
        return;
      }
      const notificationType = data?.type;
      if (notificationType === 'PANDA_MESSAGE') {
        const threadId = typeof data?.threadId === 'string' ? data.threadId : '';
        const messageId = typeof data?.messageId === 'string' ? data.messageId : '';
        if (!threadId || !messageId) return;
        const id = response.notification.request.identifier;
        if (handledOpeningNotification.current === id) return;
        handledOpeningNotification.current = id;
        router.push({
          pathname: '/(tabs)/panda-me',
          params: { messageThreadId: threadId, notificationMessageId: messageId },
        });
        return;
      }
      if (notificationType === 'PANDA_PLAN_REMINDER') {
        const bookingId = typeof data?.bookingId === 'string' ? data.bookingId : '';
        if (!bookingId) return;
        const id = response.notification.request.identifier;
        if (handledOpeningNotification.current === id) return;
        handledOpeningNotification.current = id;
        router.push({
          pathname: '/(tabs)/panda-me',
          params: { focusPlanId: bookingId },
        });
        return;
      }
      if (notificationType !== 'NEW_OPENINGS_WEEKLY' && notificationType !== 'NEW_OPENINGS_WEEKLY_TEST') return;
      const id = response.notification.request.identifier;
      if (handledOpeningNotification.current === id) return;
      handledOpeningNotification.current = id;
      if (notificationType === 'NEW_OPENINGS_WEEKLY_TEST') {
        router.push('/new-restaurants');
        return;
      }
      router.push({ pathname: '/ai', params: { weeklyOpenings: String(Date.now()) } });
    };
    const subscription = Notifications.addNotificationResponseReceivedListener(handleResponse);
    void Notifications.getLastNotificationResponseAsync().then(handleResponse).catch(() => {});
    return () => subscription.remove();
  }, [allowed, router]);
  return (
    <Stack screenOptions={{ headerBackTitle: 'Back' }}>
      <Stack.Protected guard={!allowed}>
        <Stack.Screen name="sign-in" options={{ headerShown: false }} />
      </Stack.Protected>
      <Stack.Protected guard={allowed}>
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      <Stack.Screen name="stay/[id]" options={{ headerShown: false }} />
      <Stack.Screen name="stay/photos/[id]" options={{ headerShown: false, presentation: 'fullScreenModal' }} />
      <Stack.Screen name="stay/search" options={{ headerShown: false }} />
      <Stack.Screen
        name="venue/[id]"
        options={({ route }) => {
          const params = route.params as Record<string, unknown> | undefined;
          const fromPlanner = String(params?.fromPlanner ?? '') === '1';
          return {
            headerShown: false,
            presentation: fromPlanner ? 'card' : 'transparentModal',
            animation: fromPlanner ? 'none' : 'slide_from_bottom',
            contentStyle: { backgroundColor: colors.ivory },
          };
        }}
      />
      <Stack.Screen name="venue/[id]/directions" options={{ headerShown: false }} />
      <Stack.Screen name="venue/[id]/menu" options={{ headerShown: false }} />
      <Stack.Screen name="venue/[id]/reservation" options={{ headerShown: false }} />
      <Stack.Screen name="venue/[id]/shop" options={{ headerShown: false }} />
      <Stack.Screen name="venue/[id]/website" options={{ headerShown: false }} />
      <Stack.Screen name="ai" options={{ headerShown: false }} />
      <Stack.Screen name="opentable-test" options={{ headerShown: false }} />
      <Stack.Screen name="bookings" options={{ headerShown: false }} />
      <Stack.Screen name="new-restaurants" options={{ headerShown: false }} />
      </Stack.Protected>
      <Stack.Screen name="auth" options={{ headerShown: false }} />
    </Stack>
  );
}

function AuthenticatedVenueProviders({ children }: { children: React.ReactNode }) {
  const { ready, account } = useAuth();
  if (!canEnterPanda(ready, account)) return <>{children}</>;
  return <LiveVenuesProvider><SavedVenuesProvider>{children}</SavedVenuesProvider></LiveVenuesProvider>;
}

export default function RootLayout() {
  const colorScheme = useColorScheme();
  const pathname = usePathname();
  useEffect(startVenueActivityDelivery, []);
  const colors = useColors();
  const [fontsLoaded, fontError] = useFonts({
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
  });

  useEffect(() => {
    if (fontsLoaded || fontError) {
      SplashScreen.hideAsync();
    }
  }, [fontsLoaded, fontError]);

  if (!fontsLoaded && !fontError) return null;

  return (
    <SafeAreaProvider>
      <ErrorBoundary>
        <QueryClientProvider client={queryClient}>
          <GestureHandlerRootView style={{ flex: 1 }}>
            <KeyboardProvider>
              <AuthProvider>
                <BookingRemindersProvider>
                <AuthenticatedVenueProviders>
                    <StatusBar style={pathname === '/' || colorScheme !== 'dark' ? 'dark' : 'light'} backgroundColor={colors.background} />
                    <RootLayoutNav />
                </AuthenticatedVenueProviders>
                </BookingRemindersProvider>
              </AuthProvider>
            </KeyboardProvider>
          </GestureHandlerRootView>
        </QueryClientProvider>
      </ErrorBoundary>
    </SafeAreaProvider>
  );
}
