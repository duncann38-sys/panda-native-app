import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { VenuePhoto } from '@/components/VenuePhoto';
import type { Venue } from '@/data/venues';
import { useVenueCardDesign } from '@/hooks/useVenueCardDesign';
import { googlePriceEstimateLabel } from '@/utils/google-price-display';

type StaySuggestionRowProps = {
  venue: Venue;
  saved: boolean;
  onPress: () => void;
  onToggleSaved: () => void;
  onShare: () => void;
  onBook: () => void;
  onOpenPhotos: () => void;
};

function money(value: string, currency: string) {
  const amount = Number(value);
  if (!Number.isFinite(amount)) return '';
  try { return new Intl.NumberFormat('en-GB', { style: 'currency', currency, maximumFractionDigits: 2 }).format(amount); }
  catch { return currency + ' ' + amount.toFixed(2); }
}

export function StaySuggestionRow({ venue, saved, onPress, onToggleSaved, onShare, onBook, onOpenPhotos }: StaySuggestionRowProps) {
  const { cardColors, fonts } = useVenueCardDesign();
  const rating = Number(venue.rating);
  const hasRating = Number.isFinite(rating) && rating > 0 && rating <= 5;
  const reviewCount = venue.ratingCount > 0 ? venue.ratingCount.toLocaleString() + ' reviews' : venue.source === 'expedia' ? 'Guest rating' : 'Google rating';
  const offer = venue.stayAvailability;
  const priceLabel = offer ? money(offer.totalAmount, offer.currency) + ' total · ' + money(offer.nightlyAmount, offer.currency) + '/night' : '';
  const googlePrice = venue.source === 'google_places'
    ? googlePriceEstimateLabel(venue.price, venue.googlePriceRange)
    : null;

  return (
    <View style={[styles.card, { backgroundColor: cardColors.row, borderColor: cardColors.border, shadowColor: cardColors.ink }]}>
      <Pressable
        testID={'stay-suggestion-' + venue.id}
        accessibilityRole="button"
        accessibilityLabel={'Open stay ' + venue.name}
        onPress={onPress}
        style={({ pressed }) => [styles.open, pressed && styles.pressed]}
      >
        <View style={[styles.photo, { backgroundColor: cardColors.soft }]}>
          <VenuePhoto venue={venue} venueId={venue.id} venueName={venue.name} height={104} maxDimension={500} photoVisibilitySurface="discovery" showPagination={false} />
          <Pressable testID={'stay-photos-' + venue.id} accessibilityRole="button" accessibilityLabel={'View photos of ' + venue.name} onPress={event => { event.stopPropagation?.(); onOpenPhotos(); }} style={[styles.photoAction, { backgroundColor: cardColors.surface }]}>
            <Ionicons name="images-outline" size={12} color={cardColors.ink} />
            <Text style={[styles.photoActionText, { color: cardColors.ink, fontFamily: fonts.bold }]}>Photos</Text>
          </Pressable>
          <View style={[styles.photoLabel, { backgroundColor: cardColors.surface }]}>
            <Text style={[styles.photoLabelText, { color: cardColors.ink, fontFamily: fonts.bold }]}>STAY</Text>
          </View>
        </View>
        <View style={styles.copy}>
          <Text numberOfLines={2} style={[styles.name, { color: cardColors.ink, fontFamily: fonts.display }]}>{venue.name}</Text>
          <Text numberOfLines={1} style={[styles.location, { color: cardColors.muted, fontFamily: fonts.medium }]}>
            {venue.neighborhood || venue.type || 'Stay'}{venue.distance ? ' · ' + venue.distance : ''}
          </Text>
          <View style={styles.ratingLine}>
            <View style={[styles.ratingPill, { backgroundColor: cardColors.goldSoft }]}>
              <Ionicons name="star" size={12} color={cardColors.goldInk} />
              <Text style={[styles.rating, { color: cardColors.goldInk, fontFamily: fonts.bold }]}>{hasRating ? rating.toFixed(1) : 'New'}</Text>
            </View>
            {Number.isFinite(venue.hotelStarRating) && Number(venue.hotelStarRating) >= 1 && Number(venue.hotelStarRating) <= 5 ? (
              <Text
                accessibilityLabel={`${Number(venue.hotelStarRating)}-star hotel`}
                style={[styles.hotelClass, { color: cardColors.goldInk, fontFamily: fonts.bold }]}
              >
                {Number(venue.hotelStarRating)}-star hotel
              </Text>
            ) : null}
            <Text numberOfLines={1} style={[styles.reviews, { color: cardColors.muted, fontFamily: fonts.medium }]}>{reviewCount}</Text>
          </View>
          {googlePrice ? (
            <Text
              testID={`stay-google-price-${venue.id}`}
              numberOfLines={1}
              style={[styles.price, { color: cardColors.goldInk, fontFamily: fonts.bold }]}
            >
              {googlePrice}
            </Text>
          ) : null}
          {offer ? (
            <Text numberOfLines={1} style={[styles.price, { color: cardColors.ink, fontFamily: fonts.bold }]}>{priceLabel}</Text>
          ) : null}
          <View style={styles.actionRow}>
      <Pressable testID={'stay-book-' + venue.id} accessibilityRole="button" accessibilityLabel={venue.source === 'google_places' ? 'Book direct at ' + venue.name : offer ? 'Book ' + venue.name : 'See booking options for ' + venue.name} onPress={event => { event.stopPropagation?.(); onBook(); }} style={({ pressed }) => [styles.bookStay, { backgroundColor: cardColors.greenAction }, pressed && styles.pressed]}>
              <Ionicons name="calendar-outline" size={12} color={cardColors.surface} />
        <Text style={[styles.viewStayText, { color: cardColors.surface, fontFamily: fonts.bold }]}>{venue.source === 'google_places' ? 'Book direct' : offer ? 'Book' : 'Find booking'}</Text>
              <Ionicons name="arrow-forward" size={12} color={cardColors.surface} />
            </Pressable>
            <Pressable
              testID={'stay-share-' + venue.id}
              accessibilityRole="button"
              accessibilityLabel={'Share ' + venue.name + ' with Panda friends'}
              onPress={event => { event.stopPropagation?.(); onShare(); }}
              style={({ pressed }) => [styles.shareButton, pressed && styles.pressed]}
            >
              <Ionicons name="share-social-outline" size={14} color={cardColors.ink} />
              <Text style={[styles.shareText, { color: cardColors.ink, fontFamily: fonts.medium }]}>Share</Text>
            </Pressable>
          </View>
        </View>
      </Pressable>
      <Pressable
        testID={'stay-save-' + venue.id}
        accessibilityRole="button"
        accessibilityLabel={saved ? 'Remove ' + venue.name + ' from saved places' : 'Save ' + venue.name}
        accessibilityState={{ selected: saved }}
        onPress={event => { event.stopPropagation?.(); onToggleSaved(); }}
        style={({ pressed }) => [styles.save, { backgroundColor: cardColors.surface }, pressed && styles.pressed]}
      >
        <Ionicons name={saved ? 'heart' : 'heart-outline'} size={18} color={saved ? cardColors.goldInk : cardColors.ink} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 21, borderWidth: 1, elevation: 4, marginBottom: 11, overflow: 'hidden', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.09, shadowRadius: 12 },
  open: { alignItems: 'center', flexDirection: 'row', gap: 12, minHeight: 124, padding: 10, paddingRight: 40 },
  photo: { borderRadius: 15, height: 104, overflow: 'hidden', width: 104 },
  photoLabel: { borderRadius: 8, bottom: 7, left: 7, paddingHorizontal: 7, paddingVertical: 4, position: 'absolute' },
  photoLabelText: { fontSize: 8, letterSpacing: 1 },
  photoAction: { alignItems: 'center', borderRadius: 8, flexDirection: 'row', gap: 4, paddingHorizontal: 6, paddingVertical: 5, position: 'absolute', right: 6, top: 6 },
  photoActionText: { fontSize: 8 },
  copy: { flex: 1, gap: 5, justifyContent: 'center', minWidth: 0 },
  name: { fontSize: 16, lineHeight: 20 },
  location: { fontSize: 11, lineHeight: 15 },
  ratingLine: { alignItems: 'center', flexDirection: 'row', gap: 7 },
  ratingPill: { alignItems: 'center', borderRadius: 999, flexDirection: 'row', gap: 4, paddingHorizontal: 8, paddingVertical: 4 },
  rating: { fontSize: 11 },
  hotelClass: { fontSize: 9 },
  reviews: { flex: 1, fontSize: 10 },
  price: { fontSize: 11, lineHeight: 15 },
  actionRow: { alignItems: 'center', flexDirection: 'row', gap: 11 },
  bookStay: { alignItems: 'center', alignSelf: 'flex-start', borderRadius: 999, flexDirection: 'row', gap: 5, marginTop: 1, paddingHorizontal: 9, paddingVertical: 7 },
  viewStayText: { fontSize: 10.5 },
  shareButton: { alignItems: 'center', flexDirection: 'row', gap: 4, minHeight: 30, paddingHorizontal: 2 },
  shareText: { fontSize: 10 },
  save: { alignItems: 'center', borderRadius: 999, height: 32, justifyContent: 'center', position: 'absolute', right: 12, top: 12, width: 32 },
  pressed: { opacity: 0.75 },
});
