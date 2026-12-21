import { Feather } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { createElement, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Linking, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';
import { PandaIcon } from '@/components/PandaIcon';
import { getVenue, type Venue } from '@/data/venues';
import { useColors } from '@/hooks/useColors';
import { recordVenueActivity } from '@/utils/record-venue-activity';
import { loadOfficialVenueLinks, safeVenueUrl, type OfficialVenueLinks } from '@/utils/official-venue-links';

type VenueBrowserKind = 'menu' | 'reservation' | 'shop' | 'website';

const WEBVIEW_LOAD_TIMEOUT_MS = 15_000;

function isGoogleMapUrl(url: string) {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;

    const hostname = parsed.hostname.toLowerCase();
    if (hostname === 'maps.app.goo.gl') return true;

    const googleDomain = String.raw`google\.(?:[a-z]{2,}|(?:co|com|net|org|ac|gov)\.[a-z]{2})`;
    if (new RegExp(`^maps\\.${googleDomain}$`, 'i').test(hostname)) return true;

    const mapsPath = /^\/maps(?:\/|$)/i.test(parsed.pathname);
    return mapsPath && new RegExp(`^(?:www\\.)?${googleDomain}$`, 'i').test(hostname);
  } catch {
    return false;
  }
}

function isPdfUrl(url: string): boolean {
  try {
    return /\.pdf(?:$|\?)/i.test(new URL(url).pathname);
  } catch {
    return /\.pdf(?:$|\?)/i.test(url);
  }
}

function hostLabel(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./i, '');
  } catch {
    return '';
  }
}

export function VenueBrowserScreen({ kind }: { kind: VenueBrowserKind }) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const webViewRef = useRef<WebView | null>(null);
  const { id, pageUrl: explicitPageUrlParam, title: explicitTitleParam, venueData } = useLocalSearchParams<{
    id: string;
    pageUrl?: string;
    title?: string;
    venueData?: string;
  }>();
  const dynamicVenue = useMemo(() => {
    try {
      const parsed = venueData ? JSON.parse(String(venueData)) as Venue : null;
      return parsed?.id === id ? parsed : null;
    } catch {
      return null;
    }
  }, [id, venueData]);
  const venue = dynamicVenue ?? getVenue(id ?? '');
  const recordedPage = useRef<string | null>(null);
  useEffect(() => {
    const key = venue ? `${venue.id}:${kind}` : null;
    if (venue && kind !== 'shop' && key && recordedPage.current !== key) {
      recordedPage.current = key;
      recordVenueActivity(kind === 'menu' ? 'menu_click' : 'booking_click', venue);
    }
  }, [venue, kind]);

  const isMenu = kind === 'menu';
  const isShop = kind === 'shop';
  const isWebsite = kind === 'website';
  const explicitPageUrl = safeVenueUrl(typeof explicitPageUrlParam === 'string' ? explicitPageUrlParam : '') || '';
  const hasImmediateUrl = Boolean(explicitPageUrl || ((isShop || isWebsite) && safeVenueUrl(venue?.website)));
  const [linkResult, setLinkResult] = useState<{ id: string; links: OfficialVenueLinks | null } | null>(null);
  const [linksPending, setLinksPending] = useState(!hasImmediateUrl);
  const [failedPage, setFailedPage] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [progress, setProgress] = useState(0);
  const [canGoBack, setCanGoBack] = useState(false);
  const [canGoForward, setCanGoForward] = useState(false);
  const [noticeDismissed, setNoticeDismissed] = useState(false);
  const [pandaPage, setPandaPage] = useState<'loading' | 'ready' | 'empty'>('loading');

  const links = linkResult?.id === venue?.id ? linkResult?.links : null;
  const directUrl = isMenu ? links?.menuUrl : (isShop || isWebsite) ? undefined : links?.reservationUrl;
  const pageUrl = explicitPageUrl || directUrl || links?.website || safeVenueUrl(venue?.website) || '';
  const isWebsiteFallback = !isShop && !isWebsite && !directUrl;
  const androidPdf = Platform.OS === 'android' && Boolean(pageUrl) && isPdfUrl(pageUrl);
  const waitingForLinks = !hasImmediateUrl && (linksPending || linkResult?.id !== venue?.id);
  const customTitle = typeof explicitTitleParam === 'string' && explicitTitleParam.trim() ? explicitTitleParam.trim() : '';
  const title = customTitle || (isShop ? 'Shop online' : isWebsite ? 'Website' : isWebsiteFallback ? 'Venue website' : (isMenu ? 'View menu' : 'Reserve a table'));
  const host = hostLabel(pageUrl);
  const eyebrow = isShop
    ? (host ? `PANDA SHOP · ${host.toUpperCase()}` : 'PANDA SHOP')
    : isWebsite
      ? (host ? `PANDA VIEW · ${host.toUpperCase()}` : 'PANDA VIEW')
      : directUrl
        ? (isMenu ? 'PANDA MENU' : 'PANDA RESERVATIONS')
        : 'OFFICIAL VENUE WEBSITE';

  useEffect(() => {
    let active = true;
    if (!venue) {
      setLinksPending(false);
      return () => { active = false; };
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6_000);
    if (!hasImmediateUrl) setLinksPending(true);
    loadOfficialVenueLinks(venue.id, controller.signal)
      .then((officialLinks) => {
        if (active) setLinkResult({ id: venue.id, links: officialLinks });
      })
      .catch(() => {
        if (active) setLinkResult({ id: venue.id, links: null });
      })
      .finally(() => {
        clearTimeout(timer);
        if (active) setLinksPending(false);
      });
    return () => {
      active = false;
      clearTimeout(timer);
      controller.abort();
    };
  }, [venue?.id, hasImmediateUrl]);

  useEffect(() => {
    if (waitingForLinks || !pageUrl || androidPdf || failedPage === pageUrl) return;
    setPandaPage('loading');
    const timeout = setTimeout(() => {
      setPandaPage((current) => (current === 'loading' ? 'empty' : current));
    }, WEBVIEW_LOAD_TIMEOUT_MS);
    return () => clearTimeout(timeout);
  }, [waitingForLinks, pageUrl, androidPdf, failedPage, reloadNonce]);

  const openInExternalBrowser = useCallback(async () => {
    if (!pageUrl) return;
    try {
      await WebBrowser.openBrowserAsync(pageUrl);
    } catch {
      try {
        await Linking.openURL(pageUrl);
      } catch {
        setFailedPage(pageUrl);
      }
    }
  }, [pageUrl]);

  const goBackToPanda = () => {
    if (router.canGoBack()) {
      router.back();
      return;
    }
    router.replace(venue ? `/venue/${venue.id}` : '/');
  };

  const openPandaDirections = () => {
    if (!venue) return;
    router.push({
      pathname: '/map',
      params: {
        directionsVenueId: venue.id,
        directionsVenueData: JSON.stringify(venue),
        directionsReturn: 'back',
      },
    });
  };

  const retryLoad = () => {
    setFailedPage(null);
    setPandaPage('loading');
    setProgress(0.15);
    setReloadNonce((count) => count + 1);
  };

  if (!venue) {
    return (
      <View style={[styles.notFound, { backgroundColor: colors.background }]}>
        <Text style={[styles.notFoundTitle, { color: colors.foreground }]}>Venue unavailable</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Return to Panda"
          onPress={() => router.replace('/')}
          style={[styles.notFoundButton, { backgroundColor: colors.green800 }]}
        >
          <Text style={[styles.notFoundButtonText, { color: colors.primaryForeground }]}>Back to Panda</Text>
        </Pressable>
      </View>
    );
  }

  const noticeText = (isShop || isWebsite)
    ? null
    : directUrl
      ? 'This link was found on the venue’s official website. No booking has been made by Panda.'
      : `A direct ${isMenu ? 'menu' : 'table-booking'} link could not be verified. ${pageUrl ? 'This is the venue’s website, not a confirmed menu or booking page.' : 'Please try again later.'}`;

  const showErrorState = !waitingForLinks && (!pageUrl || failedPage === pageUrl || pandaPage === 'empty');

  return (
    <View style={[styles.screen, { backgroundColor: colors.card }]}>
      <View
        style={[
          styles.topBar,
          {
            backgroundColor: colors.card,
            borderBottomColor: colors.border,
            paddingTop: Math.max(10, insets.top + 6),
          },
        ]}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Back to Panda from ${venue.name}`}
          testID="venue-browser-back-to-panda"
          onPress={goBackToPanda}
          style={({ pressed }) => [
            styles.backButton,
            { backgroundColor: colors.green800 },
            pressed && styles.pressed,
          ]}
        >
          <PandaIcon name="arrow-left" size={16} color={colors.primaryForeground} />
          <Text style={[styles.backButtonText, { color: colors.primaryForeground }]}>Back to Panda</Text>
        </Pressable>

        <View style={styles.headerCenter}>
          <Text numberOfLines={1} style={[styles.headerEyebrow, { color: colors.green700 }]}>{eyebrow}</Text>
          <Text numberOfLines={1} style={[styles.headerName, { color: colors.foreground }]}>
            {venue.name}
          </Text>
        </View>

        {pageUrl ? (
          <Pressable
            accessibilityRole="link"
            accessibilityLabel="Open the venue page in your browser"
            testID="venue-page-open-browser"
            onPress={() => { void openInExternalBrowser(); }}
            style={({ pressed }) => [
              styles.externalIconButton,
              { backgroundColor: colors.secondary, borderColor: colors.border },
              pressed && styles.pressed,
            ]}
          >
            <Feather name="external-link" size={16} color={colors.green800} />
          </Pressable>
        ) : null}
      </View>

      {progress > 0 && progress < 1 ? (
        <View style={[styles.progressTrack, { backgroundColor: colors.secondary }]}>
          <View style={[styles.progressFill, { backgroundColor: colors.green700, width: `${Math.round(progress * 100)}%` }]} />
        </View>
      ) : null}

      {noticeText && !noticeDismissed ? (
        <View style={[styles.noticeStrip, { backgroundColor: colors.secondary, borderBottomColor: colors.border }]}>
          <Text numberOfLines={2} style={[styles.noticeText, { color: colors.mutedForeground }]}>
            {noticeText}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Dismiss notice"
            hitSlop={8}
            onPress={() => setNoticeDismissed(true)}
            style={styles.noticeClose}
          >
            <Feather name="x" size={14} color={colors.mutedForeground} />
          </Pressable>
        </View>
      ) : null}

      <View style={[styles.webContainer, { backgroundColor: colors.background }]}>
        {waitingForLinks ? (
          <View style={styles.centerState}>
            <ActivityIndicator color={colors.green800} size="large" />
            <Text style={[styles.stateText, { color: colors.foreground }]}>
              Opening {venue.name} in Panda’s mobile view…
            </Text>
          </View>
        ) : androidPdf ? (
          <View style={styles.centerState}>
            <Text style={[styles.stateTitle, { color: colors.foreground }]}>PDF document</Text>
            <Text style={[styles.stateText, { color: colors.mutedForeground }]}>
              Android opens PDF menus in your browser for full zoom and readability.
            </Text>
            <Pressable
              accessibilityRole="link"
              onPress={() => { void openInExternalBrowser(); }}
              style={[styles.primaryButton, { backgroundColor: colors.green800 }]}
            >
              <Text style={[styles.primaryButtonText, { color: colors.primaryForeground }]}>Open PDF in browser</Text>
            </Pressable>
          </View>
        ) : showErrorState ? (
          <View style={styles.centerState}>
            <Text style={[styles.stateTitle, { color: colors.foreground }]}>
              {!pageUrl ? 'No website available' : 'Page didn’t finish loading'}
            </Text>
            <Text style={[styles.stateText, { color: colors.mutedForeground }]}>
              {!pageUrl
                ? isShop ? 'This retailer has no verified website available.' : 'This venue has no verified website available.'
                : 'Some websites restrict in-app mobile view. You can retry here or open it in your browser.'}
            </Text>
            {pageUrl ? (
              <View style={styles.errorActions}>
                <Pressable
                  accessibilityRole="button"
                  onPress={retryLoad}
                  style={[styles.secondaryButton, { backgroundColor: colors.secondary, borderColor: colors.border }]}
                >
                  <Text style={[styles.secondaryButtonText, { color: colors.green800 }]}>Try again</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="link"
                  onPress={() => { void openInExternalBrowser(); }}
                  style={[styles.primaryButton, { backgroundColor: colors.green800 }]}
                >
                  <Text style={[styles.primaryButtonText, { color: colors.primaryForeground }]}>Open in browser</Text>
                </Pressable>
              </View>
            ) : null}
          </View>
        ) : Platform.OS === 'web'
          ? createElement('iframe', {
              key: `${pageUrl}-${reloadNonce}`,
              title: `${title} for ${venue.name}`,
              src: pageUrl,
              loading: 'eager',
              referrerPolicy: 'no-referrer-when-downgrade',
              onLoad: () => {
                setPandaPage('ready');
                setProgress(1);
              },
              style: {
                border: 0,
                height: '100%',
                width: '100%',
              },
            })
          : (
            <WebView
              key={`${pageUrl}-${reloadNonce}`}
              ref={webViewRef}
              source={{ uri: pageUrl }}
              originWhitelist={['https://*', 'http://*']}
              javaScriptEnabled
              domStorageEnabled
              sharedCookiesEnabled
              thirdPartyCookiesEnabled
              allowsBackForwardNavigationGestures
              setSupportMultipleWindows={false}
              startInLoadingState
              onLoadProgress={({ nativeEvent }) => {
                setProgress(nativeEvent.progress);
                if (nativeEvent.progress >= 0.45) setPandaPage('ready');
              }}
              onLoadEnd={() => {
                setPandaPage('ready');
                setProgress(1);
              }}
              onNavigationStateChange={(navState) => {
                setCanGoBack(navState.canGoBack);
                setCanGoForward(navState.canGoForward);
              }}
              onError={() => setFailedPage(pageUrl)}
              onHttpError={({ nativeEvent }) => {
                if (nativeEvent.statusCode >= 500 || nativeEvent.url === pageUrl) {
                  setFailedPage(pageUrl);
                }
              }}
              onRenderProcessGone={() => setFailedPage(pageUrl)}
              onShouldStartLoadWithRequest={({ url }) => {
                if (isGoogleMapUrl(url) || /^(intent:|geo:|google\.navigation:)/i.test(url)) {
                  openPandaDirections();
                  return false;
                }
                return /^https?:\/\//i.test(url);
              }}
              style={styles.webView}
            />
          )}
      </View>

      {pageUrl && Platform.OS !== 'web' ? (
        <View
          style={[
            styles.bottomBar,
            {
              backgroundColor: colors.card,
              borderTopColor: colors.border,
              paddingBottom: Math.max(8, insets.bottom + 4),
            },
          ]}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Previous web page"
            disabled={!canGoBack}
            onPress={() => webViewRef.current?.goBack()}
            style={({ pressed }) => [styles.navButton, (!canGoBack) && styles.disabled, pressed && styles.pressed]}
          >
            <Feather name="chevron-left" size={20} color={colors.foreground} />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Next web page"
            disabled={!canGoForward}
            onPress={() => webViewRef.current?.goForward()}
            style={({ pressed }) => [styles.navButton, (!canGoForward) && styles.disabled, pressed && styles.pressed]}
          >
            <Feather name="chevron-right" size={20} color={colors.foreground} />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Reload web page"
            onPress={() => {
              if (showErrorState) {
                retryLoad();
              } else {
                setProgress(0.2);
                webViewRef.current?.reload();
              }
            }}
            style={({ pressed }) => [styles.navButton, pressed && styles.pressed]}
          >
            <Feather name="rotate-cw" size={17} color={colors.foreground} />
          </Pressable>
          <Pressable
            accessibilityRole="link"
            accessibilityLabel="Open in system browser"
            onPress={() => { void openInExternalBrowser(); }}
            style={({ pressed }) => [
              styles.browserPill,
              { backgroundColor: colors.secondary },
              pressed && styles.pressed,
            ]}
          >
            <Feather name="external-link" size={14} color={colors.green800} />
            <Text style={[styles.browserPillText, { color: colors.green800 }]}>Open in browser</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  topBar: {
    alignItems: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: 10,
    paddingBottom: 10,
    paddingHorizontal: 12,
  },
  backButton: {
    alignItems: 'center',
    borderRadius: 999,
    flexDirection: 'row',
    gap: 6,
    minHeight: 38,
    paddingHorizontal: 12,
  },
  backButtonText: { fontFamily: 'Inter_700Bold', fontSize: 12.5 },
  headerCenter: { flex: 1, minWidth: 0 },
  headerEyebrow: { fontFamily: 'Inter_700Bold', fontSize: 8.5, letterSpacing: 1 },
  headerName: { fontFamily: 'Inter_700Bold', fontSize: 13.5, marginTop: 1 },
  externalIconButton: {
    alignItems: 'center',
    borderRadius: 19,
    borderWidth: StyleSheet.hairlineWidth,
    height: 38,
    justifyContent: 'center',
    width: 38,
  },
  progressTrack: { height: 2.5, width: '100%' },
  progressFill: { height: '100%' },
  noticeStrip: {
    alignItems: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 7,
  },
  noticeText: { flex: 1, fontFamily: 'Inter_500Medium', fontSize: 11, lineHeight: 15 },
  noticeClose: { padding: 4 },
  webContainer: { flex: 1 },
  webView: { flex: 1 },
  centerState: { alignItems: 'center', flex: 1, gap: 12, justifyContent: 'center', padding: 28 },
  stateTitle: { fontFamily: 'Inter_700Bold', fontSize: 17, textAlign: 'center' },
  stateText: { fontFamily: 'Inter_500Medium', fontSize: 13, lineHeight: 19, textAlign: 'center' },
  errorActions: { flexDirection: 'row', gap: 10, marginTop: 6 },
  primaryButton: {
    alignItems: 'center',
    borderRadius: 12,
    justifyContent: 'center',
    minHeight: 42,
    paddingHorizontal: 16,
  },
  primaryButtonText: { fontFamily: 'Inter_700Bold', fontSize: 13 },
  secondaryButton: {
    alignItems: 'center',
    borderRadius: 12,
    borderWidth: 1,
    justifyContent: 'center',
    minHeight: 42,
    paddingHorizontal: 16,
  },
  secondaryButtonText: { fontFamily: 'Inter_700Bold', fontSize: 13 },
  bottomBar: {
    alignItems: 'center',
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: 6,
    paddingHorizontal: 12,
    paddingTop: 8,
  },
  navButton: {
    alignItems: 'center',
    borderRadius: 10,
    height: 38,
    justifyContent: 'center',
    width: 40,
  },
  disabled: { opacity: 0.3 },
  browserPill: {
    alignItems: 'center',
    borderRadius: 999,
    flexDirection: 'row',
    gap: 6,
    marginLeft: 'auto',
    minHeight: 36,
    paddingHorizontal: 12,
  },
  browserPillText: { fontFamily: 'Inter_700Bold', fontSize: 12 },
  pressed: { opacity: 0.72, transform: [{ scale: 0.97 }] },
  notFound: { alignItems: 'center', flex: 1, gap: 16, justifyContent: 'center', padding: 24 },
  notFoundTitle: { fontFamily: 'Inter_700Bold', fontSize: 20 },
  notFoundButton: { borderRadius: 999, paddingHorizontal: 20, paddingVertical: 13 },
  notFoundButtonText: { fontFamily: 'Inter_600SemiBold', fontSize: 13 },
});
