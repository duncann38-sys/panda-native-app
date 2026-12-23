import { Feather, Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import type { GestureResponderEvent } from 'react-native';
import { useColors } from '@/hooks/useColors';
import type { Venue } from '@/data/venues';
import { classifyGooglePlace } from '@/data/venue-categories';
import { recordVenueActivity } from '@/utils/record-venue-activity';
import {
  admissionLabel,
  nonHospitalityActions,
  openNonHospitalityAction,
  verifiedVisitInfo,
} from '@/utils/non-hospitality-actions';
import { venuePresentationCategory } from '@/utils/venue-presentation-category';
import { retailOpeningTimeLabel } from '@/utils/retail-opening-hours';
import { VenuePhoto } from '@/components/VenuePhoto';
import { PandaIcon } from '@/components/PandaIcon';
import type { PandaIconName } from '@/components/PandaIcon';

type NonHospitalityCardProps = {
  venue: Venue;
  saved: boolean;
  onPress: () => void;
  onPressIn?: () => void;
  onToggleSaved: () => void;
  compact?: boolean;
  activitySurface?: 'banging' | 'discovery' | 'saved';
};

type Action = ReturnType<typeof nonHospitalityActions>[number];

const actionIcon: Record<Action['kind'], PandaIconName> = {
  website: 'globe',
  directions: 'navigate',
  transit: 'map',
  dining: 'globe',
  tickets: 'calendar',
};

function statusFor(venue: Venue): { label: string; tone: 'muted' | 'open' | 'closed' } {
  if (venue.source === 'openstreetmap') return { label: 'Hours not listed', tone: 'muted' };
  if (venue.cached || venue.detailsDeferred) return { label: 'Hours unverified', tone: 'muted' };
  return venue.openNow ? { label: 'Open now', tone: 'open' } : { label: 'Closed', tone: 'closed' };
}

function isRetailShop(venue: Venue): boolean {
  if (venue.discoveryCategories?.includes('Retail')) return true;
  if (venue.discoveryCategories?.includes('Shops')) return false;
  return classifyGooglePlace({
    name: venue.name || '',
    type: venue.type || '',
  }).categories.includes('Retail');
}

function shopEyebrow(venue: Venue): string {
  const signal = `${venue.type || ''} ${venue.name || ''}`.toLowerCase();
  if (/\bbaker(?:y|ies)|patisserie\b/.test(signal)) return 'BAKERY';
  if (/\boff[-\s]?licen[cs]e|liquor|wine shop|food\s*(?:&|and)\s*wine\b/.test(signal)) return 'OFF-LICENCE';
  if (/\bsupermarket\b/.test(signal)) return 'SUPERMARKET';
  if (/\bgrocer(?:y|ies)|market\b/.test(signal)) return 'GROCERY';
  if (/\bconvenience|corner shop|newsagent|express|local\b/.test(signal)) return 'CONVENIENCE';
  return (venue.type || 'SHOP').toUpperCase();
}

function poiBadgeLabel(venue: Venue): string {
  const signal = `${venue.type || ''} ${venue.name || ''}`.toLowerCase();
  if (/\bart gallery|gallery\b/.test(signal)) return 'GALLERY';
  if (/\bmuseum\b/.test(signal)) return 'MUSEUM';
  if (/\bpark|garden|botanical\b/.test(signal)) return 'PARK & GARDEN';
  if (/\btheatre|theater|concert|opera\b/.test(signal)) return 'CULTURE';
  if (/\bchurch|cathedral|abbey|mosque|synagogue|temple|worship\b/.test(signal)) return 'HERITAGE';
  if (/\blandmark|monument|memorial|palace|castle|tower|historic\b/.test(signal)) return 'LANDMARK';
  return 'PLACE OF INTEREST';
}

function addressLineFor(venue: Venue): string {
  const primary = (venue.neighborhood || '').trim();
  const full = (venue.fullAddress || '').trim();
  if (primary && !/^your location$/i.test(primary)) return primary;
  return full;
}

export function NonHospitalityCard({
  venue,
  saved,
  onPress,
  onPressIn,
  onToggleSaved,
  compact = false,
  activitySurface,
}: NonHospitalityCardProps) {
  const colors = useColors();
  const { width: windowWidth } = useWindowDimensions();
  const isShop = venuePresentationCategory(venue) === 'Shop';
  const isRetail = isShop && isRetailShop(venue);
  const [busy, setBusy] = useState<Action['kind'] | null>(null);
  const actions = nonHospitalityActions(venue);
  const status = statusFor(venue);
  const addressLine = addressLineFor(venue);
  const photoCardWidth = Math.min(
    compact ? 320 : 640,
    Math.max(compact ? 220 : 280, windowWidth - (compact ? 72 : 40)),
  );
  const photoHeight = Math.min(
    compact ? 168 : 216,
    Math.round(photoCardWidth / 1.9),
  );
  const photoMaxDimension = Math.min(1400, Math.round(photoCardWidth * 3));

  const statusColor = status.tone === 'muted'
    ? colors.mutedForeground
    : status.tone === 'open' ? colors.openForeground : colors.closedForeground;
  const statusBg = status.tone === 'muted'
    ? colors.muted
    : status.tone === 'open' ? colors.openBackground : colors.closedBackground;

  const runAction = async (event: GestureResponderEvent, action: Action) => {
    event.stopPropagation();
    if (busy) return;
    setBusy(action.kind);
    try {
      await openNonHospitalityAction(venue, action, activitySurface);
    } catch (error) {
      Alert.alert(
        `Couldn't open ${action.label.toLowerCase()}`,
        error instanceof Error && error.message ? error.message : 'Please try again in a moment.',
      );
    } finally {
      setBusy(null);
    }
  };

  const onSave = (event: GestureResponderEvent) => {
    event.stopPropagation();
    recordVenueActivity('save_click', venue, activitySurface);
    onToggleSaved();
  };

  if (isRetail) {
    const shopActions = actions.filter((action) => action.kind === 'directions' || action.kind === 'website');
    const openingLabel = retailOpeningTimeLabel(venue.openingHours, venue.openNow);
    const meta = [venue.type || 'Retail', addressLine, venue.rating ? `${venue.rating} rating` : '', status.label, openingLabel]
      .filter(Boolean)
      .join(', ');

    return (
      <Pressable
        testID={`non-hospitality-card-${venue.id}`}
        accessibilityRole="button"
        accessibilityLabel={`${venue.name}, retail${meta ? `, ${meta}` : ''}`}
        onPress={onPress}
        onPressIn={onPressIn}
        style={({ pressed }) => [
          retailStyles.card,
          compact && retailStyles.compactCard,
          { backgroundColor: colors.card, borderColor: colors.border, shadowColor: colors.green950 },
          pressed && sharedStyles.pressed,
        ]}
      >
        <View style={[retailStyles.hero, { height: photoHeight }]}>
          <VenuePhoto
            venue={venue}
            venueId={venue.id}
            venueName={venue.name}
            height={photoHeight}
            maxDimension={photoMaxDimension}
            cachePolicy={activitySurface === 'discovery' ? 'memory-disk' : 'memory'}
            photoVisibilitySurface={activitySurface === 'discovery' ? 'discovery' : undefined}
            showPagination={false}
          />
          <LinearGradient
            pointerEvents="none"
            colors={['transparent', colors.photoOverlay]}
            locations={[0.42, 1]}
            style={StyleSheet.absoluteFillObject}
          />
          <View style={retailStyles.heroTop}>
            <View style={[retailStyles.badge, { backgroundColor: colors.goldSoft, borderColor: colors.goldLine }]}>
              <Text style={[retailStyles.badgeText, { color: colors.honeyInk }]}>RETAIL</Text>
            </View>
            <Pressable
              testID={`save-${venue.id}`}
              accessibilityLabel={saved ? `Remove ${venue.name} from saved places` : `Save ${venue.name}`}
              accessibilityRole="button"
              hitSlop={10}
              onPress={onSave}
              style={({ pressed }) => [
                retailStyles.heartButton,
                compact && retailStyles.compactHeart,
                { backgroundColor: colors.ivory },
                pressed && sharedStyles.iconPressed,
              ]}
            >
              <Ionicons
                name={saved ? 'heart' : 'heart-outline'}
                size={compact ? 16 : 18}
                color={saved ? colors.destructive : colors.green800}
              />
            </Pressable>
          </View>

          {(venue.rating || venue.ratingCount > 0 || venue.walkingTime || venue.distance) ? (
            <View style={retailStyles.heroBottom}>
              {venue.rating ? (
                <View style={[retailStyles.heroPill, { backgroundColor: colors.photoOverlay }]}>
                  <PandaIcon name="star" size={12} color={colors.honey} strokeWidth={2.2} />
                  <Text style={[retailStyles.heroPillText, { color: colors.photoCredit }]}>
                    {venue.rating}
                  </Text>
                </View>
              ) : null}
              {venue.ratingCount > 0 ? (
                <View style={[retailStyles.heroPill, { backgroundColor: colors.photoOverlay }]}>
                  <Text style={[retailStyles.heroPillText, { color: colors.photoCredit }]}>{venue.ratingCount.toLocaleString()} reviews</Text>
                </View>
              ) : null}
              {venue.walkingTime ? (
                <View style={[retailStyles.heroPill, { backgroundColor: colors.photoOverlay }]}>
                  <PandaIcon name="walk" size={12} color={colors.photoCredit} strokeWidth={2} />
                  <Text numberOfLines={1} style={[retailStyles.heroPillText, { color: colors.photoCredit }]}>
                    {venue.walkingTime}
                  </Text>
                </View>
              ) : null}
              {venue.distance ? (
                <View style={[retailStyles.heroPill, { backgroundColor: colors.photoOverlay }]}>
                  <PandaIcon name="map-pin" size={11} color={colors.photoCredit} strokeWidth={2} />
                  <Text style={[retailStyles.heroPillText, { color: colors.photoCredit }]}>{venue.distance}</Text>
                </View>
              ) : null}
            </View>
          ) : null}
        </View>

        <View style={[retailStyles.body, compact && retailStyles.compactBody]}>
          <View style={retailStyles.headerRow}>
            <View style={retailStyles.titleBlock}>
              <Text
                numberOfLines={compact ? 1 : 2}
                ellipsizeMode="tail"
                style={[retailStyles.name, compact && retailStyles.compactName, { color: colors.foreground }]}
              >
                {venue.name}
              </Text>
              <Text numberOfLines={1} style={[retailStyles.type, { color: colors.green700 }]}>
                {venue.type || 'Retail Store'}
              </Text>
            </View>
            <View style={[retailStyles.statusPill, { backgroundColor: statusBg }]}>
              <View style={[retailStyles.statusDot, { backgroundColor: statusColor }]} />
              <Text numberOfLines={1} style={[retailStyles.statusText, { color: statusColor }]}>{status.label}</Text>
            </View>
          </View>

          {(addressLine || venue.distance) ? (
            <View style={retailStyles.addressRow}>
              {addressLine ? <PandaIcon name="map-pin" size={12} color={colors.mutedForeground} strokeWidth={2} /> : null}
              {addressLine ? <Text numberOfLines={1} style={[retailStyles.addressText, { color: colors.mutedForeground }]}>{addressLine}</Text> : null}
              {venue.distance ? <Text numberOfLines={1} style={[retailStyles.distanceText, { color: colors.mutedForeground }]}>{venue.distance}</Text> : null}
            </View>
          ) : null}

          {!compact && openingLabel ? (
            <View testID={`retail-opening-hours-${venue.id}`} accessibilityLabel={openingLabel} style={retailStyles.openingHours}>
              <Ionicons name="time-outline" size={14} color={colors.green800} />
              <Text style={[retailStyles.openingHoursText, { color: colors.green800 }]}>{openingLabel}</Text>
            </View>
          ) : null}

          {shopActions.length ? (
            <View style={[retailStyles.actions, { borderTopColor: colors.border }]}>
              {shopActions.map((action, index) => {
                const isBusy = busy === action.kind;
                const primary = index === 0;
                const fg = primary ? colors.primaryForeground : colors.green800;
                return (
                  <Pressable
                    key={`${action.kind}-${action.url}`}
                    testID={`nh-action-${action.kind}-${venue.id}`}
                    accessibilityRole="link"
                    accessibilityLabel={`${action.label} for ${venue.name}`}
                    accessibilityState={{ busy: isBusy, disabled: !!busy }}
                    disabled={!!busy}
                    onPress={(event) => { void runAction(event, action); }}
                    style={({ pressed }) => [
                      retailStyles.action,
                      primary
                        ? { backgroundColor: colors.green800 }
                        : { backgroundColor: colors.secondary },
                      (pressed || isBusy) && sharedStyles.iconPressed,
                    ]}
                  >
                    <PandaIcon name={actionIcon[action.kind]} size={14} color={fg} strokeWidth={2} />
                    <Text numberOfLines={1} style={[retailStyles.actionText, { color: fg }]}>
                      {isBusy ? 'Opening' : action.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          ) : null}
        </View>
      </Pressable>
    );
  }

  if (isShop) {
    const shopActions = actions.filter((action) => action.kind === 'directions' || action.kind === 'website');
    const thumb = compact ? 92 : 114;
    const eyebrow = shopEyebrow(venue);
    const meta = [eyebrow, addressLine, venue.rating ? `${venue.rating} rating` : '', venue.walkingTime || '', status.label]
      .filter(Boolean)
      .join(', ');

    return (
      <Pressable
        testID={`non-hospitality-card-${venue.id}`}
        accessibilityRole="button"
        accessibilityLabel={`${venue.name}, shop${meta ? `, ${meta}` : ''}`}
        onPress={onPress}
        onPressIn={onPressIn}
        style={({ pressed }) => [
          shopStyles.card,
          compact && shopStyles.compactCard,
          { backgroundColor: colors.card, borderColor: colors.border, shadowColor: colors.green950 },
          pressed && sharedStyles.pressed,
        ]}
      >
        <View style={shopStyles.top}>
          <View style={[shopStyles.thumb, { width: thumb, height: thumb, borderColor: colors.border }]}>
            <VenuePhoto
              venue={venue}
              venueId={venue.id}
              venueName={venue.name}
              height={thumb}
               maxDimension={Math.max(600, Math.round(thumb * 3))}
              cachePolicy={activitySurface === 'discovery' ? 'memory-disk' : 'memory'}
              photoVisibilitySurface={activitySurface === 'discovery' ? 'discovery' : undefined}
              showPagination={false}
            />
            {venue.rating ? (
              <View style={[shopStyles.ratingBadge, { backgroundColor: colors.photoOverlay }]}>
                <PandaIcon name="star" size={10} color={colors.honey} strokeWidth={2.2} />
                <Text style={[shopStyles.ratingText, { color: colors.photoCredit }]}>{venue.rating}</Text>
              </View>
            ) : null}
          </View>

          <View style={shopStyles.info}>
            <View style={shopStyles.eyebrowRow}>
              <View style={[shopStyles.eyebrowPill, { backgroundColor: colors.honeySoft }]}>
                <Text numberOfLines={1} style={[shopStyles.eyebrow, { color: colors.honeyInk }]}>
                  {eyebrow}
                </Text>
              </View>
            </View>

            <Text
              numberOfLines={2}
              ellipsizeMode="tail"
              style={[shopStyles.name, compact && shopStyles.compactName, { color: colors.foreground }]}
            >
              {venue.name}
            </Text>

            {addressLine ? (
              <View style={shopStyles.addressRow}>
                <PandaIcon name="map-pin" size={11} color={colors.mutedForeground} strokeWidth={2} />
                <Text numberOfLines={1} style={[shopStyles.addressText, { color: colors.mutedForeground }]}>
                  {addressLine}
                </Text>
              </View>
            ) : null}

            <View style={shopStyles.metaRow}>
              {venue.walkingTime ? (
                <View style={[sharedStyles.metaItem, sharedStyles.shrink]}>
                  <PandaIcon name="walk" size={12} color={colors.mutedForeground} />
                  <Text numberOfLines={1} style={[shopStyles.metaText, sharedStyles.shrink, { color: colors.mutedForeground }]}>
                    {venue.walkingTime}
                  </Text>
                </View>
              ) : null}
              <View style={sharedStyles.metaItem}>
                <View style={[shopStyles.statusDot, { backgroundColor: statusColor }]} />
                <Text numberOfLines={1} style={[shopStyles.status, { color: statusColor }]}>{status.label}</Text>
              </View>
            </View>
          </View>

          <Pressable
            testID={`save-${venue.id}`}
            accessibilityLabel={saved ? `Remove ${venue.name} from saved places` : `Save ${venue.name}`}
            accessibilityRole="button"
            hitSlop={8}
            onPress={onSave}
            style={({ pressed }) => [
              shopStyles.save,
              { backgroundColor: saved ? colors.closedBackground : colors.secondary },
              pressed && sharedStyles.iconPressed,
            ]}
          >
            <Ionicons name={saved ? 'heart' : 'heart-outline'} size={18} color={saved ? colors.destructive : colors.green800} />
          </Pressable>
        </View>

        {shopActions.length ? (
          <View style={[shopStyles.actions, { borderTopColor: colors.border }]}>
            {shopActions.map((action, index) => {
              const isBusy = busy === action.kind;
              const primary = index === 0;
              const fg = primary ? colors.primaryForeground : colors.green800;
              return (
                <Pressable
                  key={`${action.kind}-${action.url}`}
                  testID={`nh-action-${action.kind}-${venue.id}`}
                  accessibilityRole="link"
                  accessibilityLabel={`${action.label} for ${venue.name}`}
                  accessibilityState={{ busy: isBusy, disabled: !!busy }}
                  disabled={!!busy}
                  onPress={(event) => { void runAction(event, action); }}
                  style={({ pressed }) => [
                    shopStyles.action,
                    primary
                      ? { backgroundColor: colors.green800 }
                      : { backgroundColor: colors.secondary },
                    (pressed || isBusy) && sharedStyles.iconPressed,
                  ]}
                >
                  <PandaIcon name={actionIcon[action.kind]} size={13} color={fg} strokeWidth={2} />
                  <Text numberOfLines={1} style={[shopStyles.actionText, { color: fg }]}>
                    {isBusy ? 'Opening' : action.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        ) : null}
      </Pressable>
    );
  }

  const badge = poiBadgeLabel(venue);
  const verifiedAdmission = verifiedVisitInfo(venue)?.admission ? admissionLabel(venue) : null;
  const attractionMeta = [
    venue.type || venue.category,
    addressLine,
    venue.rating ? `${venue.rating} stars` : '',
    status.label,
  ].filter(Boolean).join(', ');

  return (
    <Pressable
      testID={`non-hospitality-card-${venue.id}`}
      accessibilityRole="button"
      accessibilityLabel={`${venue.name}, place of interest${attractionMeta ? `, ${attractionMeta}` : ''}`}
      onPress={onPress}
      onPressIn={onPressIn}
      style={({ pressed }) => [
        poiStyles.card,
        compact && poiStyles.compactCard,
        { backgroundColor: colors.card, borderColor: colors.border, shadowColor: colors.green950 },
        pressed && sharedStyles.pressed,
      ]}
    >
      <View style={[poiStyles.hero, { height: photoHeight }]}>
        <VenuePhoto
          venue={venue}
          venueId={venue.id}
          venueName={venue.name}
          height={photoHeight}
          maxDimension={photoMaxDimension}
          cachePolicy={activitySurface === 'discovery' ? 'memory-disk' : 'memory'}
          photoVisibilitySurface={activitySurface === 'discovery' ? 'discovery' : undefined}
          showPagination={false}
        />
        <LinearGradient
          pointerEvents="none"
          colors={['transparent', colors.photoOverlay]}
          locations={[0.4, 1]}
          style={StyleSheet.absoluteFillObject}
        />
        <View style={poiStyles.heroTop}>
          <View style={[poiStyles.badge, { backgroundColor: colors.photoOverlay, borderColor: colors.photoCredit }]}>
            <PandaIcon name="map-pin" size={compact ? 11 : 12} color={colors.honey} strokeWidth={2.2} />
            <Text style={[poiStyles.badgeText, compact && poiStyles.compactBadgeText, { color: colors.photoCredit }]}>
              {badge}
            </Text>
          </View>
          <Pressable
            testID={`save-${venue.id}`}
            accessibilityLabel={saved ? `Remove ${venue.name} from saved places` : `Save ${venue.name}`}
            accessibilityRole="button"
            hitSlop={10}
            onPress={onSave}
            style={({ pressed }) => [
              poiStyles.heartButton,
              compact && poiStyles.compactHeart,
              { backgroundColor: colors.ivory },
              pressed && sharedStyles.iconPressed,
            ]}
          >
            <Ionicons
              name={saved ? 'heart' : 'heart-outline'}
              size={compact ? 16 : 18}
              color={saved ? colors.destructive : colors.green800}
            />
          </Pressable>
        </View>

        {(venue.rating || venue.ratingCount > 0 || venue.walkingTime || venue.distance) ? (
          <View style={poiStyles.heroBottom}>
            {venue.rating ? (
              <View style={[poiStyles.heroPill, { backgroundColor: colors.photoOverlay }]}>
                <PandaIcon name="star" size={12} color={colors.honey} strokeWidth={2.2} />
                <Text style={[poiStyles.heroPillText, { color: colors.photoCredit }]}>
                  {venue.rating}
                </Text>
              </View>
            ) : null}
            {venue.ratingCount > 0 ? (
              <View style={[poiStyles.heroPill, { backgroundColor: colors.photoOverlay }]}>
                <Text numberOfLines={1} style={[poiStyles.heroPillText, { color: colors.photoCredit }]}>{venue.ratingCount.toLocaleString()} reviews</Text>
              </View>
            ) : null}
            {venue.walkingTime ? (
              <View style={[poiStyles.heroPill, { backgroundColor: colors.photoOverlay }]}>
                <PandaIcon name="walk" size={12} color={colors.photoCredit} strokeWidth={2} />
                <Text numberOfLines={1} style={[poiStyles.heroPillText, { color: colors.photoCredit }]}>{venue.walkingTime}</Text>
              </View>
            ) : null}
            {venue.distance ? (
              <View style={[poiStyles.heroPill, { backgroundColor: colors.photoOverlay }]}>
                <PandaIcon name="map-pin" size={11} color={colors.photoCredit} strokeWidth={2} />
                <Text numberOfLines={1} style={[poiStyles.heroPillText, { color: colors.photoCredit }]}>{venue.distance}</Text>
              </View>
            ) : null}
          </View>
        ) : null}
      </View>

      <View style={[poiStyles.body, compact && poiStyles.compactBody]}>
        <View style={poiStyles.headerRow}>
          <View style={poiStyles.titleBlock}>
            <Text
              numberOfLines={2}
              ellipsizeMode="tail"
              style={[poiStyles.name, compact && poiStyles.compactName, { color: colors.foreground }]}
            >
              {venue.name}
            </Text>
            <Text numberOfLines={1} style={[poiStyles.typeText, compact && poiStyles.compactTypeText, { color: colors.green700 }]}>
              {venue.type || 'Place to visit'}
            </Text>
          </View>
          <View style={[poiStyles.statusPill, { backgroundColor: statusBg }]}>
            <View style={[poiStyles.statusDot, { backgroundColor: statusColor }]} />
            <Text numberOfLines={1} style={[poiStyles.statusText, { color: statusColor }]}>{status.label}</Text>
          </View>
        </View>

        {addressLine ? (
          <View style={poiStyles.addressRow}>
            <PandaIcon name="map-pin" size={12} color={colors.mutedForeground} strokeWidth={2} />
            <Text numberOfLines={1} style={[poiStyles.addressText, { color: colors.mutedForeground }]}>
              {addressLine}
            </Text>
          </View>
        ) : null}

        {verifiedAdmission ? (
          <View style={[poiStyles.admission, { backgroundColor: colors.honeySoft }]}>
            <PandaIcon name="calendar" size={13} color={colors.honeyInk} strokeWidth={2} />
            <Text numberOfLines={2} style={[poiStyles.admissionText, { color: colors.honeyInk }]}>
              {verifiedAdmission}
            </Text>
          </View>
        ) : null}

        {actions.length ? (
          <View style={[poiStyles.actions, { borderTopColor: colors.border }]}>
            {actions.slice(0, 3).map((action, index) => {
              const primary = action.kind === 'directions'
                || (index === 0 && !actions.some((item) => item.kind === 'directions'));
              const isBusy = busy === action.kind;
              const fg = primary ? colors.primaryForeground : colors.green800;
              return (
                <Pressable
                  key={`${action.kind}-${action.url}`}
                  testID={`nh-action-${action.kind}-${venue.id}`}
                  accessibilityRole="link"
                  accessibilityLabel={`${action.label} for ${venue.name}`}
                  accessibilityState={{ busy: isBusy, disabled: !!busy }}
                  disabled={!!busy}
                  onPress={(event) => { void runAction(event, action); }}
                  style={({ pressed }) => [
                    poiStyles.actionButton,
                    compact && poiStyles.compactAction,
                    primary
                      ? { backgroundColor: colors.green800, borderColor: colors.green800 }
                      : { backgroundColor: colors.secondary, borderColor: colors.border },
                    (pressed || isBusy) && sharedStyles.iconPressed,
                  ]}
                >
                  <PandaIcon name={actionIcon[action.kind]} size={compact ? 12 : 14} color={fg} strokeWidth={2} />
                  <Text numberOfLines={1} style={[poiStyles.actionText, compact && poiStyles.compactActionText, { color: fg }]}>
                    {isBusy ? 'Opening' : action.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        ) : null}

        {actions.length > 3 ? (
          <View style={poiStyles.extraActions}>
            {actions.slice(3).map((action) => {
              const isBusy = busy === action.kind;
              return (
                <Pressable
                  key={`${action.kind}-${action.url}`}
                  testID={`nh-action-${action.kind}-${venue.id}`}
                  accessibilityRole="link"
                  accessibilityLabel={`${action.label} for ${venue.name}`}
                  accessibilityState={{ busy: isBusy, disabled: !!busy }}
                  disabled={!!busy}
                  onPress={(event) => { void runAction(event, action); }}
                  style={({ pressed }) => [
                    poiStyles.extraActionButton,
                    { backgroundColor: colors.goldSoft, borderColor: colors.goldLine },
                    (pressed || isBusy) && sharedStyles.iconPressed,
                  ]}
                >
                  <PandaIcon name={actionIcon[action.kind]} size={13} color={colors.honeyInk} strokeWidth={2} />
                  <Text numberOfLines={1} style={[poiStyles.actionText, { color: colors.honeyInk }]}>
                    {isBusy ? 'Opening' : action.label}
                  </Text>
                  <Feather name="arrow-up-right" size={13} color={colors.honeyInk} />
                </Pressable>
              );
            })}
          </View>
        ) : null}
      </View>
    </Pressable>
  );
}

const sharedStyles = StyleSheet.create({
  pressed: { opacity: 0.92, transform: [{ scale: 0.986 }] },
  iconPressed: { opacity: 0.65, transform: [{ scale: 0.96 }] },
  metaItem: { alignItems: 'center', flexDirection: 'row', gap: 4 },
  shrink: { flexShrink: 1 },
});

const retailStyles = StyleSheet.create({
  card: {
    borderRadius: 22,
    borderWidth: 1,
    elevation: 2,
    overflow: 'hidden',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.07,
    shadowRadius: 10,
    width: '100%',
  },
  compactCard: { borderRadius: 18 },
  hero: { overflow: 'hidden', position: 'relative', width: '100%' },
  heroTop: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    left: 12,
    position: 'absolute',
    right: 12,
    top: 10,
  },
  badge: {
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  badgeText: { fontFamily: 'Inter_700Bold', fontSize: 9.5, letterSpacing: 1.2 },
  heartButton: {
    alignItems: 'center',
    borderRadius: 20,
    height: 38,
    justifyContent: 'center',
    width: 38,
  },
  compactHeart: { borderRadius: 17, height: 34, width: 34 },
  heroBottom: {
    alignItems: 'center',
    bottom: 10,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    left: 12,
    position: 'absolute',
    right: 12,
  },
  heroPill: {
    alignItems: 'center',
    borderRadius: 999,
    flexDirection: 'row',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  heroPillText: { fontFamily: 'Inter_600SemiBold', fontSize: 11 },
  body: { gap: 7, padding: 13 },
  compactBody: { gap: 6, padding: 10 },
  headerRow: { alignItems: 'flex-start', flexDirection: 'row', gap: 10 },
  titleBlock: { flex: 1, minWidth: 0 },
  name: { fontFamily: 'Inter_700Bold', fontSize: 18, letterSpacing: -0.4, lineHeight: 22 },
  compactName: { fontSize: 15.5, lineHeight: 19 },
  type: { fontFamily: 'Inter_600SemiBold', fontSize: 11.5, letterSpacing: 0.25, marginTop: 2 },
  statusPill: {
    alignItems: 'center',
    borderRadius: 999,
    flexDirection: 'row',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  statusDot: { borderRadius: 3.5, height: 6.5, width: 6.5 },
  statusText: { fontFamily: 'Inter_600SemiBold', fontSize: 10.5 },
  addressRow: { alignItems: 'center', flexDirection: 'row', gap: 6 },
  addressText: { flex: 1, fontFamily: 'Inter_500Medium', fontSize: 12 },
  distanceText: { fontFamily: 'Inter_600SemiBold', fontSize: 10.5 },
  openingHours: { alignItems: 'center', flexDirection: 'row', gap: 6, paddingTop: 1 },
  openingHoursText: { fontFamily: 'Inter_600SemiBold', fontSize: 11.5 },
  actions: {
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: 8,
    marginTop: 4,
    paddingTop: 10,
  },
  action: {
    alignItems: 'center',
    borderRadius: 12,
    flex: 1,
    flexDirection: 'row',
    gap: 6,
    justifyContent: 'center',
    minHeight: 42,
    paddingHorizontal: 10,
  },
  actionText: { flexShrink: 1, fontFamily: 'Inter_600SemiBold', fontSize: 12.5 },
});

const shopStyles = StyleSheet.create({
  card: {
    borderRadius: 19,
    borderWidth: 1,
    elevation: 2,
    padding: 12,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.07,
    shadowRadius: 10,
    width: '100%',
  },
  compactCard: { borderRadius: 16, padding: 10 },
  top: { alignItems: 'flex-start', flexDirection: 'row', gap: 10 },
  thumb: { borderRadius: 14, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden', position: 'relative' },
  ratingBadge: {
    alignItems: 'center',
    borderRadius: 999,
    bottom: 6,
    flexDirection: 'row',
    gap: 3,
    left: 6,
    paddingHorizontal: 6,
    paddingVertical: 3,
    position: 'absolute',
  },
  ratingText: { fontFamily: 'Inter_700Bold', fontSize: 10 },
  info: { flex: 1, gap: 5, minWidth: 0, paddingTop: 1 },
  eyebrowRow: { alignItems: 'center', flexDirection: 'row' },
  eyebrowPill: {
    alignItems: 'center',
    borderRadius: 999,
    flexDirection: 'row',
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  eyebrow: { flexShrink: 1, fontFamily: 'Inter_700Bold', fontSize: 9, letterSpacing: 1 },
  name: { fontFamily: 'Inter_700Bold', fontSize: 16.5, letterSpacing: -0.25, lineHeight: 20.5 },
  compactName: { fontSize: 14.5, lineHeight: 18 },
  addressRow: { alignItems: 'center', flexDirection: 'row', gap: 4 },
  addressText: { flex: 1, fontFamily: 'Inter_500Medium', fontSize: 11.5 },
  metaRow: { alignItems: 'center', flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 1 },
  metaText: { fontFamily: 'Inter_600SemiBold', fontSize: 11.5 },
  statusDot: { borderRadius: 3, height: 6, width: 6 },
  status: { fontFamily: 'Inter_600SemiBold', fontSize: 11.5 },
  save: { alignItems: 'center', borderRadius: 19, height: 38, justifyContent: 'center', width: 38 },
  actions: {
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: 8,
    marginTop: 10,
    paddingTop: 10,
  },
  action: {
    alignItems: 'center',
    borderRadius: 12,
    flex: 1,
    flexDirection: 'row',
    gap: 5,
    justifyContent: 'center',
    minHeight: 42,
    paddingHorizontal: 8,
  },
  actionText: { flexShrink: 1, fontFamily: 'Inter_600SemiBold', fontSize: 12.5 },
});

const poiStyles = StyleSheet.create({
  card: {
    borderRadius: 22,
    borderWidth: 1,
    elevation: 3,
    overflow: 'hidden',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.08,
    shadowRadius: 12,
    width: '100%',
  },
  compactCard: { borderRadius: 18, shadowOpacity: 0.06, shadowRadius: 9 },
  hero: { overflow: 'hidden', position: 'relative', width: '100%' },
  heroTop: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    left: 12,
    position: 'absolute',
    right: 12,
    top: 12,
  },
  badge: {
    alignItems: 'center',
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  badgeText: { fontFamily: 'Inter_700Bold', fontSize: 9.5, letterSpacing: 1.15 },
  compactBadgeText: { fontSize: 8.5, letterSpacing: 0.8 },
  heartButton: { alignItems: 'center', borderRadius: 20, height: 40, justifyContent: 'center', width: 40 },
  compactHeart: { borderRadius: 17, height: 34, width: 34 },
  heroBottom: {
    alignItems: 'center',
    bottom: 11,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    left: 12,
    position: 'absolute',
    right: 12,
  },
  heroPill: {
    alignItems: 'center',
    borderRadius: 999,
    flexDirection: 'row',
    gap: 5,
    maxWidth: '100%',
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  heroPillText: { fontFamily: 'Inter_600SemiBold', fontSize: 11 },
  body: { gap: 8, padding: 13 },
  compactBody: { gap: 7, padding: 10 },
  headerRow: { alignItems: 'flex-start', flexDirection: 'row', gap: 10 },
  titleBlock: { flex: 1, minWidth: 0 },
  name: { fontFamily: 'Inter_700Bold', fontSize: 18, letterSpacing: -0.35, lineHeight: 22 },
  compactName: { fontSize: 16, lineHeight: 20 },
  typeText: { fontFamily: 'Inter_600SemiBold', fontSize: 11.5, letterSpacing: 0.25, marginTop: 2 },
  compactTypeText: { fontSize: 10.5 },
  statusPill: {
    alignItems: 'center',
    borderRadius: 999,
    flexDirection: 'row',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  statusDot: { borderRadius: 3.5, height: 6.5, width: 6.5 },
  statusText: { fontFamily: 'Inter_600SemiBold', fontSize: 10.5 },
  addressRow: { alignItems: 'center', flexDirection: 'row', gap: 5 },
  addressText: { flex: 1, fontFamily: 'Inter_500Medium', fontSize: 12 },
  admission: {
    alignItems: 'flex-start',
    borderRadius: 12,
    flexDirection: 'row',
    gap: 7,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  admissionText: { flex: 1, fontFamily: 'Inter_600SemiBold', fontSize: 11.5, lineHeight: 16 },
  actions: {
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: 7,
    marginTop: 2,
    paddingTop: 10,
  },
  actionButton: {
    alignItems: 'center',
    borderRadius: 12,
    borderWidth: 1,
    flex: 1,
    flexDirection: 'row',
    gap: 5,
    justifyContent: 'center',
    minHeight: 42,
    paddingHorizontal: 8,
  },
  compactAction: { borderRadius: 10, gap: 4, minHeight: 36, paddingHorizontal: 6 },
  actionText: { flexShrink: 1, fontFamily: 'Inter_600SemiBold', fontSize: 12 },
  compactActionText: { fontSize: 10.5 },
  extraActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  extraActionButton: {
    alignItems: 'center',
    borderRadius: 12,
    borderWidth: 1,
    flex: 1,
    flexDirection: 'row',
    gap: 6,
    justifyContent: 'center',
    minHeight: 40,
    paddingHorizontal: 10,
  },
});
