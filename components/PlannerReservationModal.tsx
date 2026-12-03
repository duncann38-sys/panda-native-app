import { Ionicons } from '@expo/vector-icons';
import { useRef, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { Venue } from '@/data/venues';
import { useColors } from '@/hooks/useColors';

type Props = {
  visible: boolean;
  venue: Venue | null;
  url: string | null;
  onClose: () => void;
};

function allowedReservationUrl(value: string | null) {
  if (!value || value.length > 2048) return null;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.toString() : null;
  } catch {
    return null;
  }
}

export default function PlannerReservationModal({ visible, venue, url, onClose }: Props) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const webView = useRef<WebView>(null);
  const [loadError, setLoadError] = useState(false);
  const sourceUrl = allowedReservationUrl(url);

  return (
    <Modal
      animationType="slide"
      onRequestClose={onClose}
      presentationStyle="fullScreen"
      visible={visible}
    >
      <View style={[styles.root, { backgroundColor: colors.mint100, paddingTop: insets.top }]}>
        <View style={[styles.header, { borderBottomColor: colors.border }]}>
          <Pressable
            accessibilityLabel="Back to Planner"
            accessibilityRole="button"
            testID="planner-reservation-back"
            onPress={onClose}
            style={[styles.backButton, { backgroundColor: colors.card }]}
          >
            <Ionicons name="arrow-back" size={19} color={colors.green800} />
            <Text style={[styles.backText, { color: colors.green800 }]}>Back to Planner</Text>
          </Pressable>
          <View style={styles.headerCopy}>
            <Text style={[styles.headerTitle, { color: colors.foreground }]}>Reserve</Text>
            <Text numberOfLines={1} style={[styles.headerSubtitle, { color: colors.mutedForeground }]}>
              {venue?.name || 'Venue booking'}
            </Text>
          </View>
          <View style={styles.headerSpacer} />
        </View>
        {sourceUrl ? (
          <>
            {loadError ? (
              <View style={[styles.errorState, { backgroundColor: colors.card }]}>
                <Ionicons name="alert-circle-outline" size={24} color={colors.goldDeep} />
                <Text style={[styles.errorTitle, { color: colors.foreground }]}>Booking page unavailable</Text>
                <Text style={[styles.errorBody, { color: colors.mutedForeground }]}>
                  Go back to your Planner and try the venue’s website.
                </Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Return to Planner"
                  onPress={onClose}
                  style={[styles.errorButton, { backgroundColor: colors.green800 }]}
                >
                  <Text style={[styles.errorButtonText, { color: colors.primaryForeground }]}>Back to Planner</Text>
                </Pressable>
              </View>
            ) : (
              <WebView
                ref={webView}
                source={{ uri: sourceUrl }}
                startInLoadingState
                onNavigationStateChange={() => setLoadError(false)}
                onError={() => setLoadError(true)}
                onHttpError={(event) => {
                  if (event.nativeEvent.statusCode >= 400) setLoadError(true);
                }}
                onShouldStartLoadWithRequest={(request) => (
                  request.url === 'about:blank' || /^https?:\/\//i.test(request.url)
                )}
                renderLoading={() => (
                  <View style={[styles.loading, { backgroundColor: colors.mint100 }]}>
                    <ActivityIndicator color={colors.green800} />
                    <Text style={[styles.loadingText, { color: colors.mutedForeground }]}>Opening the booking page…</Text>
                  </View>
                )}
                style={[styles.webView, { backgroundColor: colors.mint100 }]}
              />
            )}
          </>
        ) : (
          <View style={styles.errorState}>
            <Ionicons name="link-outline" size={24} color={colors.mutedForeground} />
            <Text style={[styles.errorTitle, { color: colors.foreground }]}>Booking link unavailable</Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Return to Planner"
              onPress={onClose}
              style={[styles.errorButton, { backgroundColor: colors.green800 }]}
            >
              <Text style={[styles.errorButtonText, { color: colors.primaryForeground }]}>Back to Planner</Text>
            </Pressable>
          </View>
        )}
        <View style={{ height: insets.bottom, backgroundColor: colors.mint100 }} />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: { alignItems: 'center', borderBottomWidth: StyleSheet.hairlineWidth, flexDirection: 'row', gap: 10, paddingHorizontal: 16, paddingVertical: 12 },
  backButton: { alignItems: 'center', borderRadius: 999, flexDirection: 'row', gap: 5, minHeight: 38, paddingHorizontal: 11 },
  backText: { fontFamily: 'Inter_700Bold', fontSize: 12 },
  headerCopy: { flex: 1, minWidth: 0 },
  headerTitle: { fontFamily: 'Inter_700Bold', fontSize: 15 },
  headerSubtitle: { fontFamily: 'Inter_500Medium', fontSize: 10, marginTop: 2 },
  headerSpacer: { width: 22 },
  webView: { flex: 1 },
  loading: { alignItems: 'center', flex: 1, gap: 9, justifyContent: 'center' },
  loadingText: { fontFamily: 'Inter_500Medium', fontSize: 12 },
  errorState: { alignItems: 'center', flex: 1, gap: 9, justifyContent: 'center', padding: 26 },
  errorTitle: { fontFamily: 'Inter_700Bold', fontSize: 16, marginTop: 4, textAlign: 'center' },
  errorBody: { fontFamily: 'Inter_500Medium', fontSize: 12, lineHeight: 18, textAlign: 'center' },
  errorButton: { borderRadius: 999, marginTop: 8, minHeight: 42, justifyContent: 'center', paddingHorizontal: 18 },
  errorButtonText: { fontFamily: 'Inter_700Bold', fontSize: 12 },
});
