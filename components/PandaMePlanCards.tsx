import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { ProfileAvatar } from '@/components/ProfileAvatar';
import { PandaPlanReminderControl } from '@/components/PandaPlanReminderControl';
import { PANDA_RUNTIME_API } from '@/constants/services';
import { useColors } from '@/hooks/useColors';
import {
  subscribePandaBookingGuests,
  type PandaFriend,
  type PandaGuest,
  type PandaMeProfile,
  type PandaTable,
} from '@/utils/panda-me-firestore';

type PandaMePlanCardsProps = {
  tables: PandaTable[];
  focusPlanId?: string;
  accountUid?: string;
  profile: PandaMeProfile | null;
  friends: PandaFriend[];
  venuePhotosByPlaceId: Record<string, { uri: string; attribution: string }>;
  guestStatuses: Record<string, string>;
  home: { formattedAddress: string; lat?: number; lng?: number } | null;
  onOpenVenue: (table: PandaTable) => void;
  onOpenMessages: (table: PandaTable) => void;
  onDirections: (table: PandaTable) => void;
  onUberThere: (table: PandaTable) => void;
  onUberHome: (home: { formattedAddress: string; lat?: number; lng?: number }) => void;
  onSetHome: () => void;
  onEdit: (table: PandaTable) => void;
  onCancel: (table: PandaTable) => void;
  onRespond: (bookingId: string, status: 'going' | 'declined') => void;
};

function dateLabel(value: unknown) {
  const date = value && typeof value === 'object' && 'toDate' in value
    && typeof (value as { toDate?: unknown }).toDate === 'function'
    ? (value as { toDate: () => Date }).toDate()
    : value instanceof Date
      ? value
      : new Date(String(value || ''));
  if (Number.isNaN(date.getTime())) return 'Date to be confirmed';
  return date.toLocaleString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function statusLabel(table: PandaTable, accountUid: string | undefined, statuses: Record<string, string>) {
  if (table.hostUid === accountUid) return 'Host';
  const status = statuses[table.id] || 'invited';
  if (status === 'going') return 'Going';
  if (status === 'declined') return 'Declined';
  return 'Invited';
}

function resolvePhotoUri(value: unknown, apiBase: string): string | undefined {
  if (typeof value !== 'string' || !value.trim()) return undefined;
  const uri = value.trim();
  if (/^(https?:|data:|file:)/i.test(uri)) return uri;
  if (uri.startsWith('/')) return `${apiBase}${uri}`;
  return undefined;
}

function guestPreview(
  table: PandaTable,
  profile: PandaMeProfile | null,
  friends: PandaFriend[],
) {
  const friendByUid = new Map(friends.map((friend) => [friend.uid, friend]));
  return table.guestUids.slice(0, 4).map((uid) => {
    if (profile?.uid === uid) {
      return { uid, name: profile.name, avatar: profile.avatar };
    }
    const friend = friendByUid.get(uid);
    return {
      uid,
      name: friend?.name || 'Panda guest',
      avatar: friend?.avatar || null,
    };
  });
}

function GuestAvatarStack({
  guests,
  remaining,
  colors,
  styles,
}: {
  guests: Array<{ uid: string; name: string; avatar: string | null }>;
  remaining: number;
  colors: ReturnType<typeof useColors>;
  styles: ReturnType<typeof createStyles>;
}) {
  return (
    <View style={styles.avatarStack}>
      {guests.map((guest, index) => (
        <View
          key={guest.uid}
          style={[
            styles.stackedAvatar,
            {
              backgroundColor: colors.secondary,
              borderColor: colors.card,
              marginLeft: index === 0 ? 0 : -9,
              zIndex: guests.length - index,
            },
          ]}
        >
          {guest.avatar ? (
            <Image source={{ uri: guest.avatar }} contentFit="cover" style={styles.avatarPhoto} />
          ) : (
            <Text style={[styles.avatarInitials, { color: colors.green800 }]}>
              {guest.name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase() || 'P'}
            </Text>
          )}
        </View>
      ))}
      {remaining > 0 ? (
        <View
          style={[
            styles.stackedAvatar,
            styles.moreGuestsAvatar,
            { borderColor: colors.card, marginLeft: -9, zIndex: guests.length + 1 },
          ]}
        >
          <Text style={[styles.avatarInitials, { color: colors.green800 }]}>+{remaining}</Text>
        </View>
      ) : null}
    </View>
  );
}

export function PandaMePlanCards({
  tables,
  focusPlanId,
  accountUid,
  profile,
  friends,
  venuePhotosByPlaceId,
  guestStatuses,
  home,
  onOpenVenue,
  onOpenMessages,
  onDirections,
  onUberThere,
  onUberHome,
  onSetHome,
  onEdit,
  onCancel,
  onRespond,
}: PandaMePlanCardsProps) {
  const colors = useColors();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [selectedTable, setSelectedTable] = useState<PandaTable | null>(null);
  const [guests, setGuests] = useState<PandaGuest[]>([]);
  const [loadingGuests, setLoadingGuests] = useState(false);
  const [guestError, setGuestError] = useState('');
  const [resolvedPlanPhotos, setResolvedPlanPhotos] = useState<
    Record<string, { uri: string; attribution: string }>
  >({});
  const [failedPlanPhotos, setFailedPlanPhotos] = useState<Record<string, boolean>>({});
  const requestedPlanPhotoIds = useRef(new Set<string>());
  const handledFocusPlanId = useRef('');
  const photoControllers = useRef(new Map<string, AbortController>());
  const apiBase = PANDA_RUNTIME_API.replace(/\/+$/, '');

  useEffect(() => {
    if (!focusPlanId || handledFocusPlanId.current === focusPlanId) return;
    const focused = tables.find((table) => table.id === focusPlanId);
    if (!focused) return;
    handledFocusPlanId.current = focusPlanId;
    setSelectedTable(focused);
  }, [focusPlanId, tables]);

  useEffect(() => {
    for (const table of tables.slice(0, 3)) {
      const savedPhoto = table.venuePlaceId ? venuePhotosByPlaceId[table.venuePlaceId] : undefined;
      const storedPhoto = failedPlanPhotos[table.id]
        ? undefined
        : resolvePhotoUri(table.venuePhoto, apiBase) || resolvePhotoUri(savedPhoto?.uri, apiBase);
      if (
        !table.venuePlaceId
        || storedPhoto
        || resolvedPlanPhotos[table.id]
        || requestedPlanPhotoIds.current.has(table.id)
      ) continue;

      requestedPlanPhotoIds.current.add(table.id);
      const controller = new AbortController();
      photoControllers.current.set(table.id, controller);
      const timeout = setTimeout(() => controller.abort(), 15_000);
      void fetch(
        `${apiBase}/api/partner/venues/${encodeURIComponent(table.venuePlaceId)}/photos?limit=1`,
        { signal: controller.signal },
      )
        .then(async (response) => {
          if (!response.ok) throw new Error(`Venue photo request failed (${response.status}).`);
          return await response.json() as {
            photos?: Array<{ path?: unknown; attribution?: unknown }>;
          };
        })
        .then((payload) => {
          const photo = payload.photos?.find((item) => resolvePhotoUri(item.path, apiBase));
          if (!photo) return;
          const uri = resolvePhotoUri(photo.path, apiBase);
          if (!uri) return;
          const attribution = Array.isArray(photo.attribution)
            ? photo.attribution
              .map((item) => item && typeof item === 'object' && 'displayName' in item
                && typeof item.displayName === 'string'
                ? item.displayName.trim()
                : '')
              .filter(Boolean)
              .join(', ')
            : typeof photo.attribution === 'string'
              ? photo.attribution.trim()
              : '';
          setResolvedPlanPhotos((current) => ({
            ...current,
            [table.id]: { uri, attribution: attribution || table.venueName },
          }));
        })
        .catch(() => {
          // Retry on a later data refresh without cancelling other plan photo requests.
          requestedPlanPhotoIds.current.delete(table.id);
        })
        .finally(() => {
          clearTimeout(timeout);
          photoControllers.current.delete(table.id);
        });
    }
  }, [apiBase, failedPlanPhotos, resolvedPlanPhotos, tables, venuePhotosByPlaceId]);

  useEffect(() => () => {
    for (const controller of photoControllers.current.values()) controller.abort();
    photoControllers.current.clear();
  }, []);

  useEffect(() => {
    if (!selectedTable) {
      setGuests([]);
      setLoadingGuests(false);
      setGuestError('');
      return;
    }
    setLoadingGuests(true);
    setGuestError('');
    try {
      return subscribePandaBookingGuests(
        selectedTable.id,
        (items) => {
          setGuests(items);
          setLoadingGuests(false);
        },
        () => {
          setGuestError('Guest details could not be loaded. Please try again.');
          setLoadingGuests(false);
        },
      );
    } catch {
      setGuestError('Guest details could not be loaded. Please try again.');
      setLoadingGuests(false);
    }
  }, [selectedTable?.id]);

  const sortedGuests = [...guests].sort((left, right) => {
    const order = { going: 0, invited: 1, declined: 2 };
    return (order[left.status] ?? 3) - (order[right.status] ?? 3)
      || left.name.localeCompare(right.name);
  });

  return (
    <>
      {tables.map((table) => {
        const isHost = table.hostUid === accountUid;
        const isInvited = !isHost && guestStatuses[table.id] === 'invited';
        const avatarGuests = guestPreview(table, profile, friends);
        const remaining = Math.max(0, table.guestUids.length - avatarGuests.length);
        const status = statusLabel(table, accountUid, guestStatuses);
        const savedPhoto = table.venuePlaceId ? venuePhotosByPlaceId[table.venuePlaceId] : undefined;
        const resolvedPhoto = resolvedPlanPhotos[table.id];
        const venuePhoto = failedPlanPhotos[table.id]
          ? resolvedPhoto?.uri
          : resolvePhotoUri(table.venuePhoto, apiBase)
            || resolvePhotoUri(savedPhoto?.uri, apiBase)
            || resolvedPhoto?.uri;
        const venuePhotoAttribution = table.venuePhotoAttribution
          || savedPhoto?.attribution
          || resolvedPhoto?.attribution;
        const companionNames = avatarGuests
          .filter((guest) => guest.uid !== accountUid)
          .map((guest) => guest.name);
        const otherGuestCount = Math.max(0, table.guestUids.length - 1 - companionNames.length);
        const companionLabel = table.guestUids.length > 1
          ? `With ${companionNames.slice(0, 2).join(', ') || `${table.guestUids.length - 1} invited`}${otherGuestCount ? ` +${otherGuestCount}` : ''}`
          : 'Just you';
        return (
          <View key={table.id} style={styles.card}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Open ${table.venueName} details`}
              onPress={() => onOpenVenue(table)}
              style={styles.hero}
              testID={`plan-card-${table.id}`}
            >
              {venuePhoto ? (
                <Image
                  source={{ uri: venuePhoto }}
                  cachePolicy="memory"
                  contentFit="cover"
                  transition={160}
                  style={styles.heroPhoto}
                  accessibilityLabel={`${table.venueName} venue photo`}
                  onError={() => setFailedPlanPhotos((current) => (
                    current[table.id] ? current : { ...current, [table.id]: true }
                  ))}
                />
              ) : (
                <View style={[styles.heroPhoto, styles.heroFallback]}>
                  <Ionicons name="restaurant-outline" size={36} color={colors.ivory} />
                </View>
              )}
              <LinearGradient
                colors={['rgba(3, 59, 43, 0.02)', 'rgba(3, 30, 23, 0.83)']}
                locations={[0.24, 1]}
                style={styles.heroGradient}
              />
              <View style={styles.statusPill}>
                <Text style={styles.statusText}>{status}</Text>
              </View>
              <View style={styles.heroCopy}>
                <Text style={styles.heroEyebrow}>YOUR NEXT PLAN</Text>
                <Text style={styles.heroName} numberOfLines={1}>
                  {table.occasionTitle || table.venueName}
                </Text>
                {table.occasionTitle ? (
                  <Text style={styles.heroVenue} numberOfLines={1}>{table.venueName}</Text>
                ) : null}
                <Text style={styles.heroMeta} numberOfLines={1}>
                  {[table.neighborhood, dateLabel(table.dateTime)].filter(Boolean).join(' · ')}
                </Text>
                {venuePhotoAttribution ? (
                  <Text style={styles.heroAttribution} numberOfLines={1}>
                    Photo: {venuePhotoAttribution}
                  </Text>
                ) : null}
              </View>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`View guests for ${table.venueName}`}
              onPress={() => setSelectedTable(table)}
              style={styles.guestSummary}
              testID={`plan-guests-${table.id}`}
            >
              <GuestAvatarStack
                guests={avatarGuests}
                remaining={remaining}
                colors={colors}
                styles={styles}
              />
              <Text style={styles.guestSummaryText} numberOfLines={1}>
                {companionLabel}
                {' · '}
                {isHost ? 'Hosted by you' : 'Your plan'}
              </Text>
              <Ionicons name="chevron-forward" size={16} color={colors.green800} />
            </Pressable>

            <View style={styles.actions}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Open Uber to ${table.venueName}`}
                onPress={() => onUberThere(table)}
                style={styles.actionButton}
                testID={`plan-uber-there-${table.id}`}
              >
                <Ionicons name="car-outline" size={15} color={colors.green900} />
                <Text style={styles.actionText} numberOfLines={1}>Uber there</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={home ? 'Open Uber home' : 'Set your home address'}
                onPress={() => (home ? onUberHome(home) : onSetHome())}
                style={styles.actionButton}
                testID={`plan-uber-home-${table.id}`}
              >
                <Ionicons name={home ? 'home-outline' : 'add'} size={14} color={colors.green900} />
                <Text style={styles.actionText} numberOfLines={1}>{home ? 'Uber home' : 'Set Home'}</Text>
              </Pressable>
              {isHost && table.source === 'manual' ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Edit ${table.venueName} plan`}
                  onPress={() => onEdit(table)}
                  style={[styles.actionButton, styles.editAction]}
                  testID={`plan-edit-${table.id}`}
                >
                  <Ionicons name="create-outline" size={14} color={colors.green900} />
                  <Text style={styles.actionText}>Edit</Text>
                </Pressable>
              ) : isInvited ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Respond to ${table.venueName} invitation`}
                  onPress={() => {
                    Alert.alert('Your RSVP', `Can you make it to ${table.venueName}?`, [
                      { text: 'Not now', style: 'cancel' },
                      { text: 'Can’t make it', style: 'destructive', onPress: () => onRespond(table.id, 'declined') },
                      { text: 'I’m in', onPress: () => onRespond(table.id, 'going') },
                    ]);
                  }}
                  style={[styles.actionButton, styles.editAction]}
                  testID={`plan-rsvp-${table.id}`}
                >
                  <Ionicons name="checkmark-circle-outline" size={14} color={colors.green900} />
                  <Text style={styles.actionText}>RSVP</Text>
                </Pressable>
              ) : (
                <View style={[styles.actionButton, styles.statusAction]}>
                  <Ionicons
                    name={status === 'Going' || status === 'Host' ? 'checkmark-circle' : 'time-outline'}
                    size={14}
                    color={colors.green900}
                  />
                  <Text style={styles.actionText} numberOfLines={1}>{status}</Text>
                </View>
              )}
            </View>
            {isHost && table.source === 'manual' ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Cancel ${table.venueName} plan`}
                onPress={() => onCancel(table)}
                style={styles.cancelLink}
                testID={`plan-cancel-${table.id}`}
              >
                <Text style={styles.cancelText}>Cancel plan</Text>
              </Pressable>
            ) : null}
          </View>
        );
      })}

      <Modal
        transparent
        visible={Boolean(selectedTable)}
        animationType="slide"
        onRequestClose={() => setSelectedTable(null)}
        statusBarTranslucent
      >
        <View style={styles.sheetScrim}>
          <View style={styles.guestSheet}>
            <View style={styles.handle} />
            <View style={styles.sheetHeader}>
              <View style={styles.sheetCopy}>
                <Text style={styles.sheetEyebrow}>
                  {selectedTable?.occasionTitle
                    ? `${selectedTable.occasionTitle.toUpperCase()} · YOUR PLAN`
                    : 'YOUR PLAN'}
                </Text>
                <Text style={styles.sheetTitle} numberOfLines={2}>
                  {selectedTable?.venueName || 'Guests'}
                </Text>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close guest list"
                onPress={() => setSelectedTable(null)}
                style={styles.closeButton}
                testID="plan-guests-close"
              >
                <Ionicons name="close" size={19} color={colors.green900} />
              </Pressable>
            </View>
            <Text style={styles.sheetSubtitle}>
              {selectedTable ? `${selectedTable.guestUids.length} people on this plan` : ''}
            </Text>
            {selectedTable ? (
              <>
                <PandaPlanReminderControl table={selectedTable} />
                {selectedTable.guestUids.length > 1 ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Open messages for ${selectedTable.occasionTitle || selectedTable.venueName}`}
                    onPress={() => {
                      onOpenMessages(selectedTable);
                      setSelectedTable(null);
                    }}
                    style={styles.messagesButton}
                    testID="plan-open-messages"
                  >
                    <Ionicons name="chatbubble-ellipses-outline" size={15} color={colors.green800} />
                    <Text style={styles.messagesText}>Open group messages</Text>
                    <Ionicons name="arrow-forward" size={14} color={colors.green800} />
                  </Pressable>
                ) : null}
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Open directions to ${selectedTable.venueName}`}
                  onPress={() => onDirections(selectedTable)}
                  style={styles.directionsButton}
                  testID="plan-directions"
                >
                  <Ionicons name="navigate-outline" size={16} color={colors.green800} />
                  <Text style={styles.directionsText}>Directions</Text>
                </Pressable>
              </>
            ) : null}
            {loadingGuests ? (
              <View style={styles.loading}>
                <ActivityIndicator color={colors.green800} />
                <Text style={styles.loadingText}>Loading guest list</Text>
              </View>
            ) : guestError ? (
              <Text style={styles.errorText}>{guestError}</Text>
            ) : (
              <ScrollView
                style={styles.guestList}
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}
              >
                {sortedGuests.map((guest) => (
                  <View key={guest.uid} style={styles.guestRow}>
                    {(() => {
                      const current = guest.uid === profile?.uid
                        ? profile
                        : friends.find((friend) => friend.uid === guest.uid);
                      return (
                        <>
                          <ProfileAvatar
                            size={42}
                            name={current?.name || guest.name}
                            imageUri={current?.avatar ?? guest.avatar}
                          />
                          <View style={styles.guestCopy}>
                            <Text style={styles.guestName} numberOfLines={1}>
                              {current?.name || guest.name}
                            </Text>
                            <Text style={styles.guestHandle} numberOfLines={1}>
                              @{current?.handle || guest.handle}
                            </Text>
                          </View>
                        </>
                      );
                    })()}
                    <View style={[
                      styles.guestStatus,
                      guest.status === 'going' ? styles.guestStatusGoing : null,
                      guest.status === 'declined' ? styles.guestStatusDeclined : null,
                    ]}>
                      <Text style={[
                        styles.guestStatusText,
                        guest.status === 'going' ? styles.guestStatusTextGoing : null,
                        guest.status === 'declined' ? styles.guestStatusTextDeclined : null,
                      ]}>
                        {guest.status === 'going' ? 'Going' : guest.status === 'declined' ? 'Declined' : 'Invited'}
                      </Text>
                    </View>
                  </View>
                ))}
                {!sortedGuests.length ? (
                  <Text style={styles.emptyText}>No guest details are available yet.</Text>
                ) : null}
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>
    </>
  );
}

function createStyles(c: ReturnType<typeof useColors>) {
  return StyleSheet.create({
    card: {
      backgroundColor: c.card,
      borderColor: c.border,
      borderRadius: 20,
      borderWidth: 1,
      overflow: 'hidden',
    },
    hero: { aspectRatio: 2.55, overflow: 'hidden', position: 'relative', width: '100%' },
    heroPhoto: { height: '100%', width: '100%' },
    heroFallback: { alignItems: 'center', backgroundColor: c.green700, justifyContent: 'center' },
    heroGradient: { ...StyleSheet.absoluteFillObject },
    statusPill: {
      backgroundColor: c.ivory,
      borderColor: c.goldLine,
      borderRadius: 12,
      borderWidth: 1,
      paddingHorizontal: 9,
      paddingVertical: 6,
      position: 'absolute',
      right: 11,
      top: 11,
    },
    statusText: { color: c.green900, fontFamily: 'Inter_700Bold', fontSize: 9 },
    heroCopy: { bottom: 13, left: 14, position: 'absolute', right: 14 },
    heroEyebrow: { color: c.mint100, fontFamily: 'Inter_700Bold', fontSize: 8, letterSpacing: 1.2 },
    heroName: { color: c.ivory, fontFamily: 'Georgia', fontSize: 20, lineHeight: 24, marginTop: 3 },
    heroVenue: { color: c.ivory, fontFamily: 'Inter_600SemiBold', fontSize: 10, marginTop: 1, opacity: 0.94 },
    heroMeta: { color: c.ivory, fontFamily: 'Inter_500Medium', fontSize: 10, marginTop: 4 },
    heroAttribution: { color: c.ivory, fontFamily: 'Inter_400Regular', fontSize: 8, marginTop: 3, opacity: 0.9 },
    guestSummary: {
      alignItems: 'center',
      flexDirection: 'row',
      gap: 9,
      minHeight: 44,
      paddingHorizontal: 11,
    },
    avatarStack: { alignItems: 'center', flexDirection: 'row', paddingLeft: 1 },
    stackedAvatar: {
      alignItems: 'center',
      borderRadius: 15,
      borderWidth: 2,
      height: 28,
      justifyContent: 'center',
      overflow: 'hidden',
      width: 28,
    },
    moreGuestsAvatar: { backgroundColor: c.honeySoft, borderRadius: 14, paddingHorizontal: 4, width: 38 },
    avatarPhoto: { height: '100%', width: '100%' },
    avatarInitials: { fontFamily: 'Inter_700Bold', fontSize: 8 },
    guestSummaryText: { color: c.mutedForeground, flex: 1, fontFamily: 'Inter_500Medium', fontSize: 10 },
    actions: { flexDirection: 'row', gap: 6, paddingHorizontal: 10, paddingBottom: 8 },
    actionButton: {
      alignItems: 'center',
      backgroundColor: c.secondary,
      borderRadius: 11,
      flex: 1,
      flexDirection: 'row',
      gap: 4,
      height: 34,
      justifyContent: 'center',
      minWidth: 0,
      paddingHorizontal: 5,
    },
    editAction: { backgroundColor: c.honeySoft },
    statusAction: { backgroundColor: c.secondary },
    actionText: { color: c.green900, fontFamily: 'Inter_600SemiBold', fontSize: 9 },
    cancelLink: { alignSelf: 'flex-end', paddingBottom: 8, paddingHorizontal: 13, paddingTop: 0 },
    cancelText: { color: c.destructive, fontFamily: 'Inter_600SemiBold', fontSize: 10 },
    directionsButton: { alignItems: 'center', alignSelf: 'flex-start', backgroundColor: c.honeySoft, borderRadius: 10, flexDirection: 'row', gap: 7, marginTop: 10, minHeight: 36, paddingHorizontal: 12 },
    directionsText: { color: c.green800, fontFamily: 'Inter_700Bold', fontSize: 10 },
    messagesButton: { alignItems: 'center', alignSelf: 'flex-start', backgroundColor: c.secondary, borderRadius: 10, flexDirection: 'row', gap: 7, marginTop: 8, minHeight: 34, paddingHorizontal: 10 },
    messagesText: { color: c.green800, fontFamily: 'Inter_700Bold', fontSize: 10 },
    sheetScrim: { backgroundColor: c.overlay, flex: 1, justifyContent: 'flex-end' },
    guestSheet: {
      backgroundColor: c.card,
      borderTopLeftRadius: 26,
      borderTopRightRadius: 26,
      maxHeight: '78%',
      minHeight: 270,
      paddingBottom: 30,
      paddingHorizontal: 20,
      paddingTop: 10,
    },
    handle: { alignSelf: 'center', backgroundColor: c.border, borderRadius: 3, height: 4, marginBottom: 16, width: 42 },
    sheetHeader: { alignItems: 'center', flexDirection: 'row', gap: 12, justifyContent: 'space-between' },
    sheetCopy: { flex: 1, minWidth: 0 },
    sheetEyebrow: { color: c.goldDeep, fontFamily: 'Inter_700Bold', fontSize: 9, letterSpacing: 1.4 },
    sheetTitle: { color: c.foreground, fontFamily: 'Georgia', fontSize: 23, marginTop: 4 },
    closeButton: { alignItems: 'center', backgroundColor: c.secondary, borderRadius: 18, height: 36, justifyContent: 'center', width: 36 },
    sheetSubtitle: { color: c.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 11, marginBottom: 10, marginTop: 6 },
    guestList: { flexGrow: 0 },
    guestRow: {
      alignItems: 'center',
      borderBottomColor: c.border,
      borderBottomWidth: StyleSheet.hairlineWidth,
      flexDirection: 'row',
      gap: 10,
      minHeight: 62,
    },
    guestCopy: { flex: 1, minWidth: 0 },
    guestName: { color: c.foreground, fontFamily: 'Inter_600SemiBold', fontSize: 12 },
    guestHandle: { color: c.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 10, marginTop: 3 },
    guestStatus: { backgroundColor: c.honeySoft, borderRadius: 11, paddingHorizontal: 9, paddingVertical: 6 },
    guestStatusGoing: { backgroundColor: c.secondary },
    guestStatusDeclined: { backgroundColor: c.closedBackground },
    guestStatusText: { color: c.goldDeep, fontFamily: 'Inter_700Bold', fontSize: 9 },
    guestStatusTextGoing: { color: c.green800 },
    guestStatusTextDeclined: { color: c.closedForeground },
    loading: { alignItems: 'center', gap: 8, justifyContent: 'center', paddingVertical: 30 },
    loadingText: { color: c.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 11 },
    errorText: { color: c.destructive, fontFamily: 'Inter_500Medium', fontSize: 11, lineHeight: 17, paddingVertical: 20 },
    emptyText: { color: c.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 11, paddingVertical: 18 },
  });
}
