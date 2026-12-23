import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useMemo } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { VenuePhoto } from '@/components/VenuePhoto';
import { VenueShareButton } from '@/components/VenueShareButton';
import { getVenue, type Venue } from '@/data/venues';
import { useColors } from '@/hooks/useColors';
import { useVenueCardDesign } from '@/hooks/useVenueCardDesign';
import { pandaRatingMarks } from '@/utils/panda-rating';
import { recordVenueActivity } from '@/utils/record-venue-activity';
import { getStayPhotoVenue, rememberStayPhotoVenue } from '@/utils/stay-photo-session';
import { expediaSearchUrl, stayBookingDestination } from '@/utils/stay-booking';

const PANDA_RATING_ADULT = require('../../assets/images/panda-rating-adult.png');
const PANDA_RATING_BABY = require('../../assets/images/panda-rating-baby.png');

function parseVenuePayload(raw: string | string[] | undefined, id: string | undefined): Venue | undefined {
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (!value) return undefined;
  try {
    const parsed = JSON.parse(value) as Partial<Venue>;
    if (typeof parsed.id !== 'string' || parsed.id !== id || typeof parsed.name !== 'string') return undefined;
    return parsed as Venue;
  } catch {
    return undefined;
  }
}

function formatStayMoney(value: string, currency: string) {
  if (!value.trim()) return '';
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount <= 0) return '';
  try { return new Intl.NumberFormat('en-GB', { style: 'currency', currency, maximumFractionDigits: 2 }).format(amount); }
  catch { return currency + ' ' + amount.toFixed(2); }
}

function stayDateLabel(value: string) {
  const parsed = new Date(value + 'T00:00:00.000Z');
  return Number.isFinite(parsed.getTime())
    ? new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' }).format(parsed)
    : value;
}

function PandaRating({ rating }: { rating: string }) {
  const colors = useColors();
  const { cardColors, fonts } = useVenueCardDesign();
  const marks = pandaRatingMarks(rating);
  return (
    <View testID="stay-panda-rating" style={[styles.pandaCard, { backgroundColor: cardColors.goldSoft, borderColor: cardColors.gold }]}>
      <View style={styles.pandaCopy}>
        <Text style={[styles.pandaTitle, { color: cardColors.ink, fontFamily: fonts.bold }]}>Panda Rating</Text>
        <Text style={[styles.pandaCaption, { color: cardColors.muted, fontFamily: fonts.medium }]}>Curated by Panda</Text>
      </View>
      <View style={[styles.pandaBadge, { backgroundColor: colors.goldSoft, borderColor: colors.goldLine }]}>
        <Text style={[styles.pandaLabel, { color: colors.honeyInk }]}>PANDA</Text>
        <View style={styles.pandaMarks} accessible={false}>
          {Array.from({ length: marks.adultCount }, (_, index) => (
            <Image key={'adult-' + index} source={PANDA_RATING_ADULT} contentFit="contain" transition={0} style={styles.pandaMark} />
          ))}
          {marks.hasBaby ? <Image source={PANDA_RATING_BABY} contentFit="contain" transition={0} style={styles.pandaBaby} /> : null}
        </View>
        <Text style={[styles.pandaValue, { color: colors.honeyInk }]}>{rating}</Text>
      </View>
    </View>
  );
}

export default function StayDetailScreen() {
  const params = useLocalSearchParams<{ id?: string; venueData?: string | string[] }>();
  const id = Array.isArray(params.id) ? params.id[0] : params.id;
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const colors = useColors();
  const { cardColors, fonts } = useVenueCardDesign();
  const venue = useMemo(
    () => (id ? getStayPhotoVenue(id) : undefined) || parseVenuePayload(params.venueData, id) || (id ? getVenue(id) : undefined),
    [id, params.venueData],
  );

  if (!venue) {
    return (
      <View style={[styles.missing, { backgroundColor: colors.background, paddingTop: insets.top + 18 }]}>
        <Pressable accessibilityRole="button" accessibilityLabel="Go back" onPress={() => router.back()} style={styles.backButton}>
          <Ionicons name="arrow-back" size={21} color={colors.foreground} />
        </Pressable>
        <Ionicons name="bed-outline" size={36} color={colors.green700} />
        <Text style={[styles.missingTitle, { color: colors.foreground }]}>Stay details unavailable</Text>
        <Text style={[styles.missingCopy, { color: colors.mutedForeground }]}>Return to Stays and open the property again.</Text>
      </View>
    );
  }

  const rating = Number(venue.rating);
  const hasRating = Number.isFinite(rating) && rating > 0 && rating <= 5;
  const stayType = venue.type || 'Hotel or guest house';
  const bookingDestination = stayBookingDestination(venue);
  const hasExpediaOffer = bookingDestination.source === 'expedia_rate';
  const bookingLabel = hasExpediaOffer
    ? 'View live room offer'
    : bookingDestination.source === 'expedia_search' && venue.source !== 'google_places'
      ? 'Find booking options'
      : 'Book direct';
  const bookingSource = hasExpediaOffer
    ? 'Live Expedia room offer'
    : bookingDestination.source === 'expedia_search'
      ? 'Search booking options inside Panda'
      : 'Open the property booking link in Panda';
  const nightlyAmount = venue.stayAvailability
    ? formatStayMoney(venue.stayAvailability.nightlyAmount, venue.stayAvailability.currency)
    : '';
  const nightlyPriceLabel = nightlyAmount ? `${nightlyAmount}/night` : '';
  const totalAmount = venue.stayAvailability
    ? formatStayMoney(venue.stayAvailability.totalAmount, venue.stayAvailability.currency)
    : '';
  const onBook = () => {
    if (hasExpediaOffer) {
      router.push({ pathname: '/stay/search', params: { provider: 'expedia', url: bookingDestination.url, title: 'View live room offer' } });
      return;
    }
    if (venue.source === 'google_places' || bookingDestination.source === 'property_website') {
      const venueForBooking = bookingDestination.source === 'property_website'
        ? { ...venue, website: bookingDestination.url }
        : venue;
      router.push({
        pathname: '/venue/[id]/reservation',
        params: {
          id: venue.id,
          venueData: JSON.stringify(venueForBooking),
          stayMode: '1',
          expediaFallbackUrl: expediaSearchUrl(
            [venue.name, venue.fullAddress || venue.neighborhood].filter(Boolean).join(', '),
            venue.stayAvailability,
          ),
        },
      });
      return;
    }
    router.push({
      pathname: '/stay/search',
      params: { provider: 'expedia', url: bookingDestination.url, title: 'Find booking options' },
    });
  };
  const onDirections = () => {
    recordVenueActivity('directions_click', venue, 'discovery');
    router.push({
      pathname: '/map',
      params: {
        directionsVenueId: venue.id,
        directionsVenueData: JSON.stringify(venue),
        directionsReturn: 'back',
        plannerLocation: venue.neighborhood || 'Current location',
      },
    });
  };
  const onShare = () => router.push({ pathname: '/panda-me', params: { shareVenueData: JSON.stringify(venue) } });
  const onOpenPhotos = () => {
    rememberStayPhotoVenue(venue);
    router.push({ pathname: '/stay/photos/[id]', params: { id: venue.id } });
  };

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollContent}>
        <View style={[styles.hero, { height: 330 }]}>
          <Pressable
            testID="stay-detail-open-photos"
            accessibilityRole="button"
            accessibilityLabel={`View photos of ${venue.name}`}
            onPress={onOpenPhotos}
            style={StyleSheet.absoluteFillObject}
          >
            <VenuePhoto venue={venue} venueId={venue.id} venueName={venue.name} height={330} maxDimension={1200} showPreview showPagination={false} />
          </Pressable>
          <LinearGradient pointerEvents="none" colors={['rgba(8,25,19,0.46)', 'transparent', 'rgba(8,25,19,0.70)']} locations={[0, 0.36, 1]} style={StyleSheet.absoluteFill} />
          <View style={[styles.heroTop, { paddingTop: insets.top + 8 }]}>
            <Pressable accessibilityRole="button" accessibilityLabel="Go back" onPress={() => router.back()} style={styles.heroIcon}>
              <Ionicons name="arrow-back" size={20} color="#173B30" />
            </Pressable>
            <View style={styles.heroActions}>
              <VenueShareButton venue={venue} onShare={onShare} backgroundColor="#FFFCF4" iconColor="#173B30" testID="stay-share" />
            </View>
          </View>
          <View style={styles.heroTitle}>
            <Text style={styles.heroEyebrow}>THE PANDA STAYS EDIT</Text>
            <Text numberOfLines={2} style={styles.heroName}>{venue.name}</Text>
            <Text numberOfLines={1} style={styles.heroAddress}>{venue.neighborhood || venue.fullAddress}</Text>
          </View>
        </View>

        <View style={styles.content}>
          <View style={styles.titleBlock}>
            <Text style={[styles.eyebrow, { color: colors.green700 }]}>YOUR NEXT STAY</Text>
            <Text style={[styles.title, { color: cardColors.ink, fontFamily: fonts.display }]}>{venue.name}</Text>
            <Text style={[styles.subtitle, { color: cardColors.muted, fontFamily: fonts.medium }]}>{stayType} · {venue.neighborhood || 'Nearby'}</Text>
            <View style={styles.metaRow}>
              <View style={[styles.ratingChip, { backgroundColor: cardColors.goldSoft }]}>
                <Ionicons name="star" size={14} color={cardColors.goldInk} />
                <Text style={[styles.ratingText, { color: cardColors.goldInk, fontFamily: fonts.bold }]}>{hasRating ? rating.toFixed(1) : 'New'}</Text>
                {venue.ratingCount > 0 ? <Text style={[styles.reviewText, { color: cardColors.muted, fontFamily: fonts.medium }]}>({venue.ratingCount.toLocaleString()})</Text> : null}
              </View>
              {nightlyPriceLabel ? (
                <View testID="stay-detail-nightly-price" accessibilityLabel={nightlyPriceLabel} style={[styles.infoChip, { backgroundColor: cardColors.goldSoft }]}>
                  <Ionicons name="moon-outline" size={14} color={cardColors.goldInk} />
                  <Text style={[styles.infoText, { color: cardColors.goldInk, fontFamily: fonts.bold }]}>{nightlyPriceLabel}</Text>
                </View>
              ) : null}
              {venue.walkingTime ? (
                <View style={[styles.infoChip, { backgroundColor: cardColors.soft }]}>
                  <Ionicons name="walk-outline" size={14} color={colors.green800} />
                  <Text style={[styles.infoText, { color: colors.green900, fontFamily: fonts.medium }]}>{venue.walkingTime}</Text>
                </View>
              ) : null}
              <View style={[styles.infoChip, { backgroundColor: cardColors.soft }]}>
                <Ionicons name="bed-outline" size={14} color={colors.green800} />
                <Text style={[styles.infoText, { color: colors.green900, fontFamily: fonts.medium }]}>Room stays</Text>
              </View>
            </View>
          </View>
          {venue.stayAvailability && (totalAmount || nightlyPriceLabel) ? (
            <View testID="stay-live-price" style={[styles.priceCard, { backgroundColor: cardColors.goldSoft, borderColor: cardColors.gold }]}>
              <View style={styles.priceCopy}>
                <Text style={[styles.priceEyebrow, { color: colors.green800, fontFamily: fonts.bold }]}>LIVE ROOM RATE</Text>
                <Text style={[styles.priceTotal, { color: cardColors.ink, fontFamily: fonts.display }]}>{totalAmount || nightlyPriceLabel}</Text>
                {nightlyPriceLabel ? <Text testID="stay-detail-nightly-price-line" style={[styles.priceDetail, { color: cardColors.muted, fontFamily: fonts.medium }]}>{nightlyPriceLabel} for {venue.stayAvailability.nights} {venue.stayAvailability.nights === 1 ? 'night' : 'nights'}</Text> : null}
                <Text style={[styles.priceDates, { color: cardColors.muted, fontFamily: fonts.medium }]}>{stayDateLabel(venue.stayAvailability.checkin)} – {stayDateLabel(venue.stayAvailability.checkout)} · {venue.stayAvailability.adults} adults</Text>
                {venue.stayAvailability.roomName ? <Text numberOfLines={1} style={[styles.priceRoom, { color: cardColors.ink, fontFamily: fonts.bold }]}>{venue.stayAvailability.roomName}</Text> : null}
              </View>
              <Ionicons name="checkmark-circle" size={22} color={colors.green800} />
            </View>
          ) : null}

          {hasRating && venue.source !== 'expedia' ? <PandaRating rating={venue.rating} /> : null}

          <View style={styles.bookingCard}>
            <View style={styles.bookingIntro}>
              <View style={[styles.bookingIcon, { backgroundColor: colors.mint100 }]}>
                <Ionicons name="key-outline" size={19} color={colors.green800} />
              </View>
              <View style={styles.bookingCopy}>
                <Text style={[styles.bookingTitle, { color: cardColors.ink, fontFamily: fonts.bold }]}>Make it your stay</Text>
            <Text style={[styles.bookingSubtitle, { color: cardColors.muted, fontFamily: fonts.medium }]}>{bookingSource}</Text>
              </View>
            </View>
            <Pressable testID="stay-book-room" accessibilityRole="button" onPress={onBook} style={({ pressed }) => [styles.bookButton, { backgroundColor: colors.green800 }, pressed && styles.pressed]}>
              <Ionicons name="calendar-outline" size={17} color="#FFFFFF" />
              <Text style={styles.bookButtonText}>{bookingLabel}</Text>
              <Ionicons name="arrow-up-right" size={16} color="#FFFFFF" />
            </Pressable>
          </View>

          <View style={[styles.addressCard, { backgroundColor: cardColors.surface, borderColor: cardColors.border }]}>
            <View style={[styles.addressIcon, { backgroundColor: cardColors.soft }]}>
              <Ionicons name="location-outline" size={20} color={colors.green800} />
            </View>
            <View style={styles.addressCopy}>
              <Text style={[styles.sectionLabel, { color: cardColors.ink, fontFamily: fonts.bold }]}>WHERE YOU’LL BE</Text>
              <Text style={[styles.addressText, { color: cardColors.muted, fontFamily: fonts.medium }]}>{venue.fullAddress || venue.neighborhood}</Text>
            </View>
          </View>

          <Pressable testID="stay-directions" accessibilityRole="button" onPress={onDirections} style={({ pressed }) => [styles.directionsButton, { borderColor: colors.green800 }, pressed && styles.pressed]}>
            <Ionicons name="navigate-outline" size={19} color={colors.green800} />
            <Text style={[styles.directionsText, { color: colors.green800, fontFamily: fonts.bold }]}>Directions</Text>
            <Ionicons name="arrow-up-right" size={16} color={colors.green800} />
          </Pressable>

          <View style={styles.sectionHeading}>
            <Text style={[styles.sectionTitle, { color: cardColors.ink, fontFamily: fonts.display }]}>A little more about it</Text>
            <Text style={[styles.description, { color: cardColors.muted, fontFamily: fonts.medium }]}>{venue.description || stayType + ' in ' + (venue.neighborhood || 'your area') + '.'}</Text>
          </View>

          <View style={[styles.trustNote, { backgroundColor: colors.mint100 }]}>
            <Ionicons name="shield-checkmark-outline" size={18} color={colors.green800} />
            <Text style={[styles.trustText, { color: colors.green900, fontFamily: fonts.medium }]}>Panda keeps your property details, booking link, and directions together in one place.</Text>
          </View>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  scrollContent: { paddingBottom: 30 },
  hero: { overflow: 'hidden', position: 'relative' },
  heroTop: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between', left: 18, position: 'absolute', right: 18, top: 0, zIndex: 2 },
  heroIcon: { alignItems: 'center', backgroundColor: '#FFFCF4', borderRadius: 22, height: 44, justifyContent: 'center', width: 44 },
  heroActions: { alignItems: 'center', flexDirection: 'row', gap: 9 },
  heroTitle: { bottom: 20, left: 22, position: 'absolute', right: 22 },
  heroEyebrow: { color: '#F1DDA4', fontFamily: 'Inter_700Bold', fontSize: 10, letterSpacing: 1.5, marginBottom: 8 },
  heroName: { color: '#FFFFFF', fontFamily: 'PandaVenueSerif', fontSize: 33, lineHeight: 39 },
  heroAddress: { color: 'rgba(255,255,255,0.86)', fontFamily: 'Inter_500Medium', fontSize: 13, marginTop: 6 },
  content: { gap: 15, paddingHorizontal: 17, paddingTop: 21 },
  titleBlock: { gap: 6 },
  eyebrow: { fontFamily: 'Inter_700Bold', fontSize: 9, letterSpacing: 1.5 },
  title: { fontSize: 29, lineHeight: 35 },
  subtitle: { fontSize: 13 },
  metaRow: { alignItems: 'center', flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginTop: 5 },
  ratingChip: { alignItems: 'center', borderRadius: 999, flexDirection: 'row', gap: 5, paddingHorizontal: 10, paddingVertical: 7 },
  ratingText: { fontSize: 12 },
  reviewText: { fontSize: 10 },
  infoChip: { alignItems: 'center', borderRadius: 999, flexDirection: 'row', gap: 5, paddingHorizontal: 10, paddingVertical: 7 },
  infoText: { fontSize: 10 },
  pandaCard: { alignItems: 'center', borderRadius: 19, borderWidth: 1, flexDirection: 'row', justifyContent: 'space-between', minHeight: 84, paddingHorizontal: 15, paddingVertical: 12 },
  pandaCopy: { flex: 1, gap: 2 },
  pandaTitle: { fontSize: 16 },
  pandaCaption: { fontSize: 12 },
  pandaBadge: { alignItems: 'center', borderRadius: 999, borderWidth: 1, flexDirection: 'row', gap: 7, paddingHorizontal: 11, paddingVertical: 8 },
  pandaLabel: { fontFamily: 'Inter_700Bold', fontSize: 9, letterSpacing: 1 },
  pandaMarks: { alignItems: 'center', flexDirection: 'row' },
  pandaMark: { height: 18, marginLeft: -1, width: 18 },
  pandaBaby: { height: 16, marginLeft: -1, width: 16 },
  pandaValue: { fontFamily: 'Inter_700Bold', fontSize: 15 },
  priceCard: { alignItems: 'flex-start', borderRadius: 18, borderWidth: 1, flexDirection: 'row', gap: 9, justifyContent: 'space-between', padding: 14 },
  priceCopy: { flex: 1, gap: 4, minWidth: 0 },
  priceEyebrow: { fontSize: 9, letterSpacing: 1.2 },
  priceTotal: { fontSize: 27, lineHeight: 32 },
  priceDetail: { fontSize: 11 },
  priceDates: { fontSize: 10 },
  priceRoom: { fontSize: 11, marginTop: 3 },
  bookingCard: { backgroundColor: '#FFFCF7', borderColor: '#DFE0D4', borderRadius: 21, borderWidth: 1, gap: 12, padding: 15 },
  bookingIntro: { alignItems: 'center', flexDirection: 'row', gap: 10 },
  bookingIcon: { alignItems: 'center', borderRadius: 13, height: 40, justifyContent: 'center', width: 40 },
  bookingCopy: { flex: 1, gap: 3 },
  bookingTitle: { fontSize: 16 },
  bookingSubtitle: { fontSize: 11 },
  bookButton: { alignItems: 'center', borderRadius: 14, flexDirection: 'row', gap: 9, justifyContent: 'center', minHeight: 51, paddingHorizontal: 15 },
  bookButtonText: { color: '#FFFFFF', flex: 1, fontFamily: 'Inter_700Bold', fontSize: 14, textAlign: 'center' },
  addressCard: { alignItems: 'center', borderRadius: 18, borderWidth: 1, flexDirection: 'row', gap: 11, padding: 14 },
  addressIcon: { alignItems: 'center', borderRadius: 12, height: 39, justifyContent: 'center', width: 39 },
  addressCopy: { flex: 1, gap: 4 },
  sectionLabel: { fontSize: 9, letterSpacing: 1.2 },
  addressText: { fontSize: 12, lineHeight: 17 },
  directionsButton: { alignItems: 'center', borderRadius: 14, borderWidth: 1.5, flexDirection: 'row', gap: 9, justifyContent: 'center', minHeight: 48 },
  directionsText: { flex: 1, fontSize: 13 },
  sectionHeading: { gap: 6, paddingTop: 3 },
  sectionTitle: { fontSize: 22 },
  description: { fontSize: 13, lineHeight: 19 },
  trustNote: { alignItems: 'center', borderRadius: 14, flexDirection: 'row', gap: 10, padding: 13 },
  trustText: { flex: 1, fontSize: 10.5, lineHeight: 15 },
  missing: { alignItems: 'center', flex: 1, gap: 12, justifyContent: 'center', paddingHorizontal: 28 },
  backButton: { alignItems: 'center', alignSelf: 'flex-start', height: 44, justifyContent: 'center', width: 44 },
  missingTitle: { fontFamily: 'Inter_700Bold', fontSize: 19 },
  missingCopy: { fontFamily: 'Inter_500Medium', fontSize: 13, textAlign: 'center' },
  pressed: { opacity: 0.75, transform: [{ scale: 0.98 }] },
});
