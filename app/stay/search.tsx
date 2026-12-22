import { Feather, Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useColors } from '@/hooks/useColors';

type StayProvider = 'expedia' | 'airbnb' | 'maps';

function firstParam(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] || '' : value || '';
}

function domainMatches(host: string, domain: string) {
  return host === domain || host.endsWith('.' + domain);
}

function allowedProviderUrl(value: string, provider: StayProvider | null) {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || !provider) return false;
    const host = url.hostname.toLowerCase();
    if (provider === 'expedia') return domainMatches(host, 'expedia.com') || domainMatches(host, 'expedia.co.uk');
    if (provider === 'airbnb') return domainMatches(host, 'airbnb.com') || domainMatches(host, 'airbnb.co.uk');
    const googleMapsHost = domainMatches(host, 'google.com') || domainMatches(host, 'google.co.uk');
    return googleMapsHost && /^\/maps(?:\/|$)/i.test(url.pathname);
  } catch {
    return false;
  }
}

export default function StayProviderSearchScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const webViewRef = useRef<WebView | null>(null);
  const params = useLocalSearchParams<{ provider?: string | string[]; url?: string | string[]; title?: string | string[] }>();
  const rawProvider = firstParam(params.provider);
  const provider: StayProvider | null = rawProvider === 'expedia' || rawProvider === 'airbnb' || rawProvider === 'maps'
    ? rawProvider : null;
  const requestedUrl = firstParam(params.url);
  const pageUrl = useMemo(() => allowedProviderUrl(requestedUrl, provider) ? requestedUrl : '', [requestedUrl, provider]);
  const requestedTitle = firstParam(params.title).trim();
  const title = requestedTitle || (provider === 'maps' ? 'Directions' : provider === 'airbnb' ? 'Homes and rooms' : 'Room availability');
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setLoading(true);
    setFailed(false);
  }, [pageUrl]);

  const goBack = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/');
  };

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <View style={[styles.header, { backgroundColor: colors.card, borderBottomColor: colors.border, paddingTop: Math.max(10, insets.top + 5) }]}>
        <Pressable testID="stay-provider-back" accessibilityRole="button" accessibilityLabel="Back to Panda Stays" onPress={goBack} style={({ pressed }) => [styles.backButton, { backgroundColor: colors.green800 }, pressed && styles.pressed]}>
          <Ionicons name="arrow-back" size={17} color={colors.primaryForeground} />
          <Text style={[styles.backText, { color: colors.primaryForeground }]}>Panda</Text>
        </Pressable>
        <View style={styles.headerCopy}>
          <Text style={[styles.eyebrow, { color: colors.goldDeep }]}>PANDA {provider === 'maps' ? 'DIRECTIONS' : 'STAYS'}</Text>
          <Text numberOfLines={1} style={[styles.title, { color: colors.foreground }]}>{title}</Text>
        </View>
        <View style={[styles.pandaMark, { backgroundColor: colors.goldSoft }]}>
          <Feather name={provider === 'maps' ? 'map-pin' : 'shield'} size={16} color={colors.goldDeep} />
        </View>
      </View>
      {!pageUrl ? (
        <View style={styles.centerState}>
          <Ionicons name="alert-circle-outline" size={30} color={colors.goldDeep} />
          <Text style={[styles.errorTitle, { color: colors.foreground }]}>This Panda link is unavailable</Text>
          <Text style={[styles.errorText, { color: colors.mutedForeground }]}>Return to Stays and try the search again.</Text>
          <Pressable accessibilityRole="button" onPress={goBack} style={[styles.actionButton, { backgroundColor: colors.green800 }]}>
            <Text style={[styles.actionText, { color: colors.primaryForeground }]}>Back to Panda</Text>
          </Pressable>
        </View>
      ) : (
        <View style={styles.webArea}>
          <WebView
            ref={webViewRef}
            key={pageUrl}
            source={{ uri: pageUrl }}
            originWhitelist={['https://*']}
            javaScriptEnabled
            domStorageEnabled
            sharedCookiesEnabled
            thirdPartyCookiesEnabled
            allowsBackForwardNavigationGestures
            setSupportMultipleWindows={false}
            onLoadStart={() => { setLoading(true); setFailed(false); }}
            onLoadEnd={() => setLoading(false)}
            onError={() => { setLoading(false); setFailed(true); }}
            onHttpError={({ nativeEvent }) => {
              if (nativeEvent.statusCode >= 500 || nativeEvent.url === pageUrl) {
                setLoading(false);
                setFailed(true);
              }
            }}
            onRenderProcessGone={() => { setLoading(false); setFailed(true); }}
            onShouldStartLoadWithRequest={({ url }) => url === 'about:blank' || allowedProviderUrl(url, provider)}
            style={styles.webView}
          />
          {loading ? (
            <View pointerEvents="none" style={[styles.loadingOverlay, { backgroundColor: colors.background }]}>
              <ActivityIndicator size="large" color={colors.green800} />
              <Text style={[styles.errorText, { color: colors.mutedForeground }]}>Opening securely inside Panda…</Text>
            </View>
          ) : null}
          {failed ? (
            <View style={[styles.errorOverlay, { backgroundColor: colors.background }]}>
              <Ionicons name="cloud-offline-outline" size={30} color={colors.goldDeep} />
              <Text style={[styles.errorTitle, { color: colors.foreground }]}>This page did not load</Text>
              <Text style={[styles.errorText, { color: colors.mutedForeground }]}>The provider may block in-app viewing. Your search and booking have not been changed.</Text>
              <Pressable accessibilityRole="button" onPress={() => { setFailed(false); setLoading(true); webViewRef.current?.reload(); }} style={[styles.actionButton, { backgroundColor: colors.green800 }]}>
                <Text style={[styles.actionText, { color: colors.primaryForeground }]}>Try again</Text>
              </Pressable>
              <Pressable accessibilityRole="button" onPress={goBack} style={[styles.secondaryButton, { borderColor: colors.goldLine }]}>
                <Text style={[styles.secondaryText, { color: colors.goldDeep }]}>Back to Panda</Text>
              </Pressable>
            </View>
          ) : null}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: { alignItems: 'center', borderBottomWidth: StyleSheet.hairlineWidth, flexDirection: 'row', gap: 10, paddingBottom: 10, paddingHorizontal: 12 },
  backButton: { alignItems: 'center', borderRadius: 999, flexDirection: 'row', gap: 5, minHeight: 39, paddingHorizontal: 11 },
  backText: { fontFamily: 'Inter_700Bold', fontSize: 12 },
  headerCopy: { flex: 1, minWidth: 0 },
  eyebrow: { fontFamily: 'Inter_700Bold', fontSize: 8.5, letterSpacing: 1.15 },
  title: { fontFamily: 'Inter_700Bold', fontSize: 13.5, marginTop: 2 },
  pandaMark: { alignItems: 'center', borderRadius: 999, height: 34, justifyContent: 'center', width: 34 },
  webArea: { flex: 1 },
  webView: { flex: 1 },
  loadingOverlay: { alignItems: 'center', gap: 12, justifyContent: 'center', ...StyleSheet.absoluteFillObject },
  centerState: { alignItems: 'center', flex: 1, gap: 12, justifyContent: 'center', padding: 28 },
  errorOverlay: { alignItems: 'center', gap: 12, justifyContent: 'center', ...StyleSheet.absoluteFillObject, padding: 28 },
  errorTitle: { fontFamily: 'Inter_700Bold', fontSize: 18, textAlign: 'center' },
  errorText: { fontFamily: 'Inter_500Medium', fontSize: 13, lineHeight: 19, textAlign: 'center' },
  actionButton: { alignItems: 'center', borderRadius: 12, justifyContent: 'center', marginTop: 4, minHeight: 44, paddingHorizontal: 18 },
  actionText: { fontFamily: 'Inter_700Bold', fontSize: 13 },
  secondaryButton: { alignItems: 'center', borderRadius: 12, borderWidth: 1, justifyContent: 'center', minHeight: 42, paddingHorizontal: 18 },
  secondaryText: { fontFamily: 'Inter_700Bold', fontSize: 13 },
  pressed: { opacity: 0.74 },
});
