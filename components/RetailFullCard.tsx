import { Feather, Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import React, { useMemo, useState } from 'react';
import {
  Alert,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useColorScheme,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { VenueGallery } from '@/components/VenueGallery';
import { VenuePhoto, type VenuePhotoItem } from '@/components/VenuePhoto';
import { useSavedVenues } from '@/context/saved-venues';
import { classifyGooglePlace } from '@/data/venue-categories';
import type { Venue } from '@/data/venues';
import { safeVenueUrl } from '@/utils/official-venue-links';
import { recordVenueActivity } from '@/utils/record-venue-activity';

type RetailFullCardProps = {
  venue: Venue;
  photos: VenuePhotoItem[];
  onClose: () => void;
  onDirections: () => void;
};

export function isRetailFullVenue(venue: Venue | null | undefined): boolean {
  if (!venue) return false;
  if (venue.discoveryCategories?.includes('Retail')) return true;
  if (venue.category !== 'Shop') return false;
  return classifyGooglePlace({
    name: venue.name || '',
    type: venue.type || '',
  }).categories.includes('Retail');
}

function parseClosingHour24(hoursLine: string): { display: string; hour24: number } | null {
  const match = hoursLine.match(/[–-]\s*(\d{1,2})(?::(\d{2}))?\s*(AM|PM)?/i);
  if (!match) return null;
  const rawHour = Number.parseInt(match[1], 10);
  const minutes = match[2] ?? '00';
  const meridiem = match[3]?.toUpperCase();
  if (!Number.isFinite(rawHour)) return null;
  let hour24 = rawHour;
  if (meridiem === 'PM' && rawHour < 12) hour24 = rawHour + 12;
  if (meridiem === 'AM' && rawHour === 12) hour24 = 0;
  const display = meridiem ? `${rawHour}:${minutes} ${meridiem}` : `${String(rawHour).padStart(2, '0')}:${minutes}`;
  return { display, hour24 };
}

function parseRetailHours(venue: Venue): {
  statusLabel: string;
  isOpen: boolean | null;
  lateNight: boolean;
  openSunday: boolean;
} {
  const lines = Array.isArray(venue.openingHours) ? venue.openingHours : [];
  const todayIndex = (new Date().getDay() + 6) % 7; // Mon=0 .. Sun=6
  const todayLine = lines[todayIndex] || venue.hours || '';
  const todayClose = parseClosingHour24(todayLine);

  const weekdayLines = lines.slice(0, 5);
  const lateNight = weekdayLines.some((line) => {
    const parsed = parseClosingHour24(line);
    return parsed !== null && (parsed.hour24 >= 20 || parsed.hour24 < 3);
  });

  const sundayLine = lines[6] || lines.find((line) => /^sunday/i.test(line)) || '';
  const openSunday = Boolean(sundayLine) && !/closed/i.test(sundayLine);

  if (venue.cached || venue.detailsDeferred) {
    return { statusLabel: 'Hours unverified', isOpen: null, lateNight, openSunday };
  }
  if (venue.openNow) {
    return {
      statusLabel: todayClose ? `Open until ${todayClose.display}` : 'Open now',
      isOpen: true,
      lateNight,
      openSunday,
    };
  }
  return {
    statusLabel: todayClose ? `Closed · Usually closes ${todayClose.display}` : 'Closed',
    isOpen: false,
    lateNight,
    openSunday,
  };
}

function deriveBrandStyle(venue: Venue): string {
  if (venue.brandStyle?.trim()) return venue.brandStyle.trim();
  const signal = `${venue.name} ${venue.type}`.toLowerCase();
  if (venue.price === '££££' || /\b(?:harrods|harvey nichols|selfridges|louis vuitton|gucci|prada|chanel|dior|mulberry|burberry|ralph lauren|hugo boss|boss store|emilia wickstead|watches of switzerland)\b/.test(signal)) {
    return 'Luxury';
  }
  if (venue.price === '£££' || /\b(?:reformation|reiss|cos|massimo dutti|joseph|ba&sh|rag & bone|arc'?teryx|alo|lululemon|jigsaw|theory|sweaty betty|on store)\b/.test(signal)) {
    return 'Contemporary';
  }
  if (/\b(?:boutique|vintage|independent|curated|atelier|concept|showroom)\b/.test(signal)) {
    return 'Independent';
  }
  if (venue.price === '£' || venue.price === '££' || /\b(?:zara|h&m|uniqlo|mango|primark|m&s|marks & spencer|office|nike|adidas|levi'?s|abercrombie|tommy hilfiger|calvin klein|tk maxx|river island|new look)\b/.test(signal)) {
    return 'High Street';
  }
  if (venue.price) return venue.price;
  return 'Contemporary';
}

function deriveShoppingPerks(venue: Venue): string[] {
  const perks = new Set<string>();
  if (venue.curbsidePickup || venue.delivery) {
    perks.add('Click & Collect');
  }
  if (Array.isArray(venue.perks)) {
    for (const perk of venue.perks) {
      const trimmed = typeof perk === 'string' ? perk.trim() : '';
      if (trimmed) perks.add(trimmed);
    }
  }
  return [...perks];
}

function deriveBestTimeToVisit(venue: Venue): string {
  if (venue.bestTimeToVisit?.trim()) return venue.bestTimeToVisit.trim();
  const signal = `${venue.name} ${venue.type}`.toLowerCase();
  if (/\b(?:department store|shopping mall|market|power station)\b/.test(signal)) {
    return 'Peak Sat afternoon · Quieter before noon';
  }
  if (/\b(?:boutique|vintage|concept|independent|jewelry|jewellery|atelier)\b/.test(signal)) {
    return 'Best visited mid-afternoon';
  }
  return 'Quieter weekday mornings';
}

function eyebrowText(venue: Venue): string {
  const categoryPart = (venue.type || 'Retail').replace(/\s+store$/i, '').trim().toUpperCase();
  const areaPart = (venue.neighborhood || '')
    .split(',')[0]
    .trim()
    .toUpperCase();
  if (areaPart && !/^YOUR LOCATION$/i.test(areaPart)) {
    return `${categoryPart} • ${areaPart}`;
  }
  return categoryPart;
}

export function RetailFullCard({ venue, photos, onClose, onDirections }: RetailFullCardProps) {
  const scheme = useColorScheme();
  const dark = scheme === 'dark';
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const router = useRouter();
  const { isSaved, toggleSaved } = useSavedVenues();
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [galleryIndex, setGalleryIndex] = useState(0);

  const saved = isSaved(venue.id);
  const websiteUrl = safeVenueUrl(venue.website);
  const hoursInfo = useMemo(() => parseRetailHours(venue), [venue]);
  const brandStyle = useMemo(() => deriveBrandStyle(venue), [venue]);
  const perks = useMemo(() => deriveShoppingPerks(venue), [venue]);
  const bestTime = useMemo(() => deriveBestTimeToVisit(venue), [venue]);
  const eyebrow = useMemo(() => eyebrowText(venue), [venue]);
  const lookbookPhotos = useMemo(() => photos.slice(1, 10), [photos]);
  const featuredItems = useMemo(
    () => (Array.isArray(venue.featuredItems) ? venue.featuredItems.filter((item) => item?.title && item?.imageUrl) : []),
    [venue.featuredItems],
  );

  // Isolated charcoal & champagne-gold editorial palette for retail only.
  const palette = dark
    ? {
        bg: '#141317',
        surface: '#1D1B22',
        surfaceAlt: '#26232C',
        ink: '#F5EFE4',
        muted: '#A8A1B0',
        border: '#34303D',
        gold: '#D8A94F',
        goldSoft: 'rgba(216, 169, 79, 0.14)',
        charcoal: '#F5EFE4',
        charcoalInk: '#141317',
        openText: '#9BD4B4',
        closedText: '#E99B92',
      }
    : {
        bg: '#FAF8F4',
        surface: '#FFFFFF',
        surfaceAlt: '#F3EFE8',
        ink: '#1A1C1B',
        muted: '#66635E',
        border: '#E3DDD2',
        gold: '#A87C22',
        goldSoft: '#F6EEDB',
        charcoal: '#1A1C1B',
        charcoalInk: '#FAF8F4',
        openText: '#1F5C3F',
        closedText: '#9E4239',
      };

  const heroHeight = Math.min(340, Math.max(240, Math.round(height * 0.34)));

  const openShopOnline = () => {
    if (!websiteUrl) {
      onDirections();
      return;
    }
    router.push({
      pathname: '/venue/[id]/shop',
      params: { id: venue.id, venueData: JSON.stringify(venue) },
    });
  };

  const openProductLink = (link?: string, title?: string) => {
    const safeLink = safeVenueUrl(link || '') || websiteUrl;
    if (!safeLink) return;
    router.push({
      pathname: '/venue/[id]/website',
      params: {
        id: venue.id,
        pageUrl: safeLink,
        title: title || venue.name,
        venueData: JSON.stringify(venue),
      },
    });
  };

  const callStore = () => {
    const phone = (venue.phone || '').trim();
    if (!phone) {
      Alert.alert('Phone unavailable', 'This store has not listed a phone number.');
      return;
    }
    void Linking.openURL(`tel:${phone.replace(/\s+/g, '')}`).catch(() => {
      Alert.alert('Unable to call', 'Could not open the phone dialer on this device.');
    });
  };

  const handleSave = () => {
    recordVenueActivity('save_click', venue);
    toggleSaved(venue);
  };

  return (
    <View testID={`retail-full-card-${venue.id}`} style={[styles.screen, { backgroundColor: palette.bg }]}>
      <ScrollView
        contentContainerStyle={{ paddingBottom: Math.max(28, insets.bottom + 18) }}
        showsVerticalScrollIndicator={false}
      >
        <View style={[styles.heroWrap, { height: heroHeight, backgroundColor: palette.surfaceAlt }]}>
          <VenuePhoto
            venue={venue}
            venueId={venue.id}
            venueName={venue.name}
            height={heroHeight}
            maxDimension={800}
            showPagination={photos.length > 1}
          />
          <View style={[styles.heroControls, { top: Math.max(12, insets.top + 8) }]}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close store details"
              testID="retail-full-close"
              onPress={onClose}
              style={({ pressed }) => [
                styles.heroButton,
                { backgroundColor: palette.surface, borderColor: palette.border },
                pressed && styles.pressed,
              ]}
            >
              <Feather name="arrow-left" size={18} color={palette.ink} />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={saved ? `Remove ${venue.name} from saved` : `Save ${venue.name}`}
              testID={`retail-save-${venue.id}`}
              onPress={handleSave}
              style={({ pressed }) => [
                styles.heroButton,
                { backgroundColor: palette.surface, borderColor: palette.border },
                pressed && styles.pressed,
              ]}
            >
              <Ionicons name={saved ? 'heart' : 'heart-outline'} size={18} color={saved ? '#B94A48' : palette.ink} />
            </Pressable>
          </View>
        </View>

        {(featuredItems.length > 0 || lookbookPhotos.length > 0) ? (
          <View style={[styles.lookbookSection, { borderBottomColor: palette.border, backgroundColor: palette.surface }]}>
            <Text style={[styles.lookbookHeader, { color: palette.muted }]}>LOOKBOOK</Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              snapToAlignment="start"
              decelerationRate="fast"
              contentContainerStyle={styles.lookbookRow}
            >
              {featuredItems.length > 0
                ? featuredItems.map((item, idx) => (
                    <Pressable
                      key={`${item.title}-${idx}`}
                      accessibilityRole="link"
                      accessibilityLabel={`${item.title}${item.price ? `, ${item.price}` : ''}`}
                      onPress={() => openProductLink(item.link, item.title)}
                      style={({ pressed }) => [
                        styles.productCard,
                        { backgroundColor: palette.surfaceAlt, borderColor: palette.border },
                        pressed && styles.pressed,
                      ]}
                    >
                      <Image source={{ uri: item.imageUrl }} style={styles.productImage} contentFit="cover" />
                      <View style={styles.productMeta}>
                        <Text numberOfLines={1} style={[styles.productTitle, { color: palette.ink }]}>
                          {item.title}
                        </Text>
                        {item.price ? (
                          <Text numberOfLines={1} style={[styles.productPrice, { color: palette.gold }]}>
                            {item.price}
                          </Text>
                        ) : null}
                      </View>
                    </Pressable>
                  ))
                : lookbookPhotos.map((photo, idx) => (
                    <Pressable
                      key={`${photo.uri}-${idx}`}
                      accessibilityRole="button"
                      accessibilityLabel={`View lookbook photo ${idx + 2} of ${venue.name}`}
                      onPress={() => {
                        setGalleryIndex(idx + 1);
                        setGalleryOpen(true);
                      }}
                      style={({ pressed }) => [
                        styles.lookbookThumbWrap,
                        { borderColor: palette.border, backgroundColor: palette.surfaceAlt },
                        pressed && styles.pressed,
                      ]}
                    >
                      <Image source={{ uri: photo.uri }} style={styles.lookbookThumb} contentFit="cover" />
                    </Pressable>
                  ))}
            </ScrollView>
          </View>
        ) : null}

        <View style={styles.content}>
          <View style={[styles.cardPanel, { backgroundColor: palette.surface, borderColor: palette.border }]}>
            <Text numberOfLines={1} style={[styles.eyebrow, { color: palette.gold }]}>
              {eyebrow}
            </Text>
            <Text style={[styles.title, { color: palette.ink }]}>{venue.name}</Text>

            <View style={styles.ratingBrandRow}>
              <View style={[styles.brandBadge, { backgroundColor: palette.goldSoft, borderColor: palette.gold }]}>
                <Text style={[styles.brandBadgeText, { color: palette.gold }]}>{brandStyle}</Text>
              </View>
              {venue.rating ? (
                <View style={styles.inlineMeta}>
                  <Ionicons name="star" size={13} color={palette.gold} />
                  <Text style={[styles.inlineMetaText, { color: palette.ink }]}>
                    {venue.rating}
                    {venue.ratingCount > 0 ? ` (${venue.ratingCount.toLocaleString()})` : ''}
                  </Text>
                </View>
              ) : null}
              {venue.distance ? (
                <Text style={[styles.inlineMetaText, { color: palette.muted }]}>· {venue.distance}</Text>
              ) : null}
            </View>

            {venue.fullAddress || venue.neighborhood ? (
              <View style={styles.addressRow}>
                <Feather name="map-pin" size={13} color={palette.muted} />
                <Text style={[styles.addressText, { color: palette.muted }]}>
                  {venue.fullAddress || venue.neighborhood}
                </Text>
              </View>
            ) : null}
          </View>

          <View style={[styles.cardPanel, { backgroundColor: palette.surface, borderColor: palette.border }]}>
            <View style={styles.statusRow}>
              <View
                style={[
                  styles.statusDot,
                  {
                    backgroundColor:
                      hoursInfo.isOpen === true
                        ? palette.openText
                        : hoursInfo.isOpen === false
                          ? palette.closedText
                          : palette.muted,
                  },
                ]}
              />
              <Text
                style={[
                  styles.statusText,
                  {
                    color:
                      hoursInfo.isOpen === true
                        ? palette.openText
                        : hoursInfo.isOpen === false
                          ? palette.closedText
                          : palette.muted,
                  },
                ]}
              >
                {hoursInfo.statusLabel}
              </Text>
            </View>

            {(hoursInfo.lateNight || hoursInfo.openSunday) ? (
              <View style={styles.flagRow}>
                {hoursInfo.lateNight ? (
                  <View style={[styles.flagPill, { borderColor: palette.gold, backgroundColor: palette.goldSoft }]}>
                    <Feather name="moon" size={11} color={palette.gold} />
                    <Text style={[styles.flagText, { color: palette.gold }]}>Late Night</Text>
                  </View>
                ) : null}
                {hoursInfo.openSunday ? (
                  <View style={[styles.flagPill, { borderColor: palette.border, backgroundColor: palette.surfaceAlt }]}>
                    <Feather name="sun" size={11} color={palette.ink} />
                    <Text style={[styles.flagText, { color: palette.ink }]}>Open Sunday</Text>
                  </View>
                ) : null}
              </View>
            ) : null}

            <View style={styles.bestTimeRow}>
              <Feather name="clock" size={13} color={palette.muted} />
              <Text style={[styles.bestTimeText, { color: palette.muted }]}>
                Typical visit: {bestTime}
              </Text>
            </View>

            {perks.length > 0 ? (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.perksRow}
              >
                {perks.map((perk) => (
                  <View key={perk} style={[styles.perkPill, { borderColor: palette.border }]}>
                    <Text style={[styles.perkText, { color: palette.ink }]}>{perk}</Text>
                  </View>
                ))}
              </ScrollView>
            ) : null}
          </View>

          <View style={styles.actionsBlock}>
            <Pressable
              testID={`retail-primary-cta-${venue.id}`}
              accessibilityRole="button"
              accessibilityLabel={websiteUrl ? `Shop online at ${venue.name}` : `Visit ${venue.name}`}
              onPress={openShopOnline}
              style={({ pressed }) => [
                styles.primaryCta,
                { backgroundColor: palette.charcoal },
                pressed && styles.pressed,
              ]}
            >
              <Feather name={websiteUrl ? 'shopping-bag' : 'navigation'} size={16} color={palette.charcoalInk} />
              <Text style={[styles.primaryCtaText, { color: palette.charcoalInk }]}>
                {websiteUrl ? 'Shop Online' : 'Visit Store'}
              </Text>
            </Pressable>

            <View style={styles.secondaryRow}>
              <Pressable
                testID={`retail-directions-${venue.id}`}
                accessibilityRole="button"
                accessibilityLabel={`Directions to ${venue.name}`}
                onPress={onDirections}
                style={({ pressed }) => [
                  styles.secondaryButton,
                  { backgroundColor: palette.surface, borderColor: palette.border },
                  pressed && styles.pressed,
                ]}
              >
                <Feather name="navigation" size={15} color={palette.ink} />
                <Text style={[styles.secondaryText, { color: palette.ink }]}>Directions</Text>
              </Pressable>

              <Pressable
                testID={`retail-save-btn-${venue.id}`}
                accessibilityRole="button"
                accessibilityLabel={saved ? `Unsave ${venue.name}` : `Save ${venue.name}`}
                onPress={handleSave}
                style={({ pressed }) => [
                  styles.secondaryButton,
                  { backgroundColor: palette.surface, borderColor: palette.border },
                  pressed && styles.pressed,
                ]}
              >
                <Ionicons name={saved ? 'heart' : 'heart-outline'} size={16} color={saved ? '#B94A48' : palette.ink} />
                <Text style={[styles.secondaryText, { color: palette.ink }]}>{saved ? 'Saved' : 'Save'}</Text>
              </Pressable>

              <Pressable
                testID={`retail-call-${venue.id}`}
                accessibilityRole="button"
                accessibilityLabel={`Call ${venue.name}`}
                onPress={callStore}
                style={({ pressed }) => [
                  styles.secondaryButton,
                  { backgroundColor: palette.surface, borderColor: palette.border },
                  pressed && styles.pressed,
                ]}
              >
                <Feather name="phone" size={15} color={palette.ink} />
                <Text style={[styles.secondaryText, { color: palette.ink }]}>Call Store</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </ScrollView>

      {photos.length > 0 && galleryOpen ? (
        <VenueGallery
          visible={galleryOpen}
          photos={photos}
          initialIndex={galleryIndex}
          venueName={venue.name}
          heroCaption={eyebrow}
          heroHeight={heroHeight}
          onOpen={() => setGalleryOpen(true)}
          onClose={() => setGalleryOpen(false)}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  heroWrap: { overflow: 'hidden', position: 'relative', width: '100%' },
  heroControls: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    left: 14,
    position: 'absolute',
    right: 14,
    zIndex: 10,
  },
  heroButton: {
    alignItems: 'center',
    borderRadius: 8,
    borderWidth: 1,
    height: 40,
    justifyContent: 'center',
    width: 40,
  },
  lookbookSection: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  lookbookHeader: {
    fontFamily: 'Inter_600SemiBold',
    fontSize: 10,
    letterSpacing: 1.4,
    textTransform: 'uppercase',
  },
  lookbookRow: { gap: 8, paddingRight: 16 },
  lookbookThumbWrap: {
    borderRadius: 6,
    borderWidth: StyleSheet.hairlineWidth,
    height: 76,
    overflow: 'hidden',
    width: 76,
  },
  lookbookThumb: { height: '100%', width: '100%' },
  productCard: {
    borderRadius: 6,
    borderWidth: 1,
    overflow: 'hidden',
    width: 112,
  },
  productImage: { height: 84, width: '100%' },
  productMeta: { gap: 2, padding: 6 },
  productTitle: { fontFamily: 'Inter_500Medium', fontSize: 11 },
  productPrice: { fontFamily: 'Inter_600SemiBold', fontSize: 11 },
  content: { gap: 12, padding: 16 },
  cardPanel: {
    borderRadius: 8,
    borderWidth: 1,
    gap: 10,
    padding: 16,
  },
  eyebrow: {
    fontFamily: 'Inter_600SemiBold',
    fontSize: 10,
    letterSpacing: 1.4,
    textTransform: 'uppercase',
  },
  title: {
    fontFamily: 'Inter_500Medium',
    fontSize: 24,
    letterSpacing: -0.4,
    lineHeight: 29,
  },
  ratingBrandRow: {
    alignItems: 'center',
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  brandBadge: {
    borderRadius: 6,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  brandBadgeText: {
    fontFamily: 'Inter_600SemiBold',
    fontSize: 11,
    letterSpacing: 0.3,
  },
  inlineMeta: { alignItems: 'center', flexDirection: 'row', gap: 4 },
  inlineMetaText: { fontFamily: 'Inter_500Medium', fontSize: 12.5 },
  addressRow: { alignItems: 'flex-start', flexDirection: 'row', gap: 6 },
  addressText: { flex: 1, fontFamily: 'Inter_400Regular', fontSize: 12.5, lineHeight: 18 },
  statusRow: { alignItems: 'center', flexDirection: 'row', gap: 7 },
  statusDot: { borderRadius: 4, height: 7, width: 7 },
  statusText: { fontFamily: 'Inter_600SemiBold', fontSize: 13 },
  flagRow: { alignItems: 'center', flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  flagPill: {
    alignItems: 'center',
    borderRadius: 6,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  flagText: { fontFamily: 'Inter_600SemiBold', fontSize: 11 },
  bestTimeRow: { alignItems: 'center', flexDirection: 'row', gap: 6 },
  bestTimeText: { flex: 1, fontFamily: 'Inter_400Regular', fontSize: 12 },
  perksRow: { gap: 8, paddingTop: 2 },
  perkPill: {
    borderRadius: 6,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  perkText: { fontFamily: 'Inter_500Medium', fontSize: 11.5 },
  actionsBlock: { gap: 10 },
  primaryCta: {
    alignItems: 'center',
    borderRadius: 8,
    flexDirection: 'row',
    gap: 8,
    justifyContent: 'center',
    minHeight: 48,
    paddingHorizontal: 16,
  },
  primaryCtaText: { fontFamily: 'Inter_600SemiBold', fontSize: 14, letterSpacing: 0.2 },
  secondaryRow: { flexDirection: 'row', gap: 8 },
  secondaryButton: {
    alignItems: 'center',
    borderRadius: 8,
    borderWidth: 1,
    flex: 1,
    flexDirection: 'row',
    gap: 6,
    justifyContent: 'center',
    minHeight: 44,
    paddingHorizontal: 8,
  },
  secondaryText: { fontFamily: 'Inter_500Medium', fontSize: 12.5 },
  pressed: { opacity: 0.82, transform: [{ scale: 0.985 }] },
});
