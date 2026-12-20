import { Ionicons } from '@expo/vector-icons';
import * as Location from 'expo-location';
import DateTimePicker from '@react-native-community/datetimepicker';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { Image } from 'expo-image';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  Modal,
  Keyboard,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { KeyboardAwareScrollViewCompat } from '@/components/KeyboardAwareScrollViewCompat';
import { ProfileAvatar } from '@/components/ProfileAvatar';
import { PandaMessagesSheet } from '@/components/PandaMessagesSheet';
import { PandaMeVenueSearch } from '@/components/PandaMeVenueSearch';
import { PandaMePlanCards } from '@/components/PandaMePlanCards';
import { SuggestionRow } from '@/components/SuggestionRow';
import {
  derivePandaMeArea,
  sanitizeFavouriteVenueForDisplay,
} from '@/utils/panda-me-area';
import { PANDA_RUNTIME_API } from '@/constants/services';
import { useAuth } from '@/context/auth';
import { useLiveVenues } from '@/context/live-venues';
import { useSavedVenues } from '@/context/saved-venues';
import type { Venue } from '@/data/venues';
import { useColors } from '@/hooks/useColors';
import {
  buildLiveSavedVenue,
  type LiveSavedVenuePhoto,
  type LiveSavedVenueProfile,
} from '@/utils/saved-venue-hydration';
import {
  cancelPandaTable,
  clearPandaMessagesForUser,
  createPandaTable,
  addPandaGuestsToTable,
  deletePandaFriend,
  deletePandaMessagesForUser,
  ensurePandaMeProfile,
  hidePandaThreadForUser,
  markPandaThreadRead,
  respondToPandaInvite,
  respondToPandaRequest,
  searchPandaProfiles,
  syncPandaProfileAvatarIfMissing,
  sendPandaFriendRequest,
  sendPandaMessage,
  setPandaPlanGroupReminder,
  subscribeIncomingPandaRequests,
  subscribeOutgoingPandaRequests,
  subscribePandaBookings,
  subscribePandaCirclePulse,
  subscribePandaFriends,
  subscribePandaGuestStatuses,
  subscribePandaHiddenThreads,
  subscribePandaMessages,
  subscribePandaPromotions,
  subscribePandaProfile,
  subscribePandaThreads,
  togglePandaMessageReaction,
  updatePandaTable,
  type PandaCirclePulseItem,
  type PandaFriend,
  type PandaFriendRequest,
  type PandaMeProfile,
  type PandaMessage,
  type PandaPromotion,
  type PandaSharedVenue,
  type PandaTable,
  type PandaThread,
} from '@/utils/panda-me-firestore';
import { parseProfilePreferences } from '@/utils/profile-preferences';
import { profilePreferenceStore } from '@/utils/profile-preferences-store';
import { prepareSharedProfileAvatar, shouldBackfillProfileAvatar } from '@/utils/profile-avatar';
import { syncPandaPlanReminder } from '@/utils/booking-reminder-device';

function formatTableDate(value: unknown) {
  const date =
    value &&
    typeof value === 'object' &&
    'toDate' in value &&
    typeof (value as { toDate?: unknown }).toDate === 'function'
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

function asLocalDateInput(value: unknown) {
  const date =
    value &&
    typeof value === 'object' &&
    'toDate' in value &&
    typeof (value as { toDate?: unknown }).toDate === 'function'
      ? (value as { toDate: () => Date }).toDate()
      : value instanceof Date
        ? value
        : new Date(String(value || ''));
  if (Number.isNaN(date.getTime())) return makeDateInput();
  const pad = (n: number) => String(n).padStart(2, '0');
  return (
    date.getFullYear() +
    '-' +
    pad(date.getMonth() + 1) +
    '-' +
    pad(date.getDate()) +
    'T' +
    pad(date.getHours()) +
    ':' +
    pad(date.getMinutes())
  );
}

function makeDateInput() {
  const date = new Date(Date.now() + 86_400_000);
  date.setHours(19, 0, 0, 0);
  const pad = (n: number) => String(n).padStart(2, '0');
  return (
    date.getFullYear() +
    '-' +
    pad(date.getMonth() + 1) +
    '-' +
    pad(date.getDate()) +
    'T' +
    pad(date.getHours()) +
    ':' +
    pad(date.getMinutes())
  );
}

function toSharedPandaVenue(venue: Venue, fetchedPhoto?: PandaVenuePhoto | null): PandaSharedVenue {
      const source = venue.source === 'google_places' || venue.source === 'openstreetmap'
        ? venue.source
        : undefined;
      const storedPhoto = venue.photoUris?.find((candidate) => resolvePandaPhotoUri(candidate.uri));
      return {
        placeId: venue.id,
        name: venue.name,
        category: venue.type || venue.feature || venue.category,
        neighborhood: venue.neighborhood,
        fullAddress: venue.fullAddress || venue.neighborhood,
        latitude: venue.latitude,
        longitude: venue.longitude,
        photoUri: resolvePandaPhotoUri(storedPhoto?.uri || venue.primaryPhotoPath) || fetchedPhoto?.uri,
        photoAttribution: storedPhoto?.attribution || fetchedPhoto?.attribution,
        mapsUri: venue.mapsUri,
        website: venue.website,
        phone: venue.phone,
        rating: venue.rating || undefined,
        price: venue.price || undefined,
        openNow: venue.openNow,
        source,
      };
    }

type PandaVenuePhoto = { uri: string; attribution: string };

function resolvePandaPhotoUri(value: unknown): string | undefined {
  if (typeof value !== 'string' || !value.trim()) return undefined;
  const uri = value.trim();
  if (/^(https?:|data:|file:)/i.test(uri)) return uri;
  if (uri.startsWith('/')) return `${PANDA_RUNTIME_API.replace(/\/+$/, '')}${uri}`;
  return undefined;
}

async function fetchPandaVenuePhoto(
  placeId: string,
  venueName: string,
  signal?: AbortSignal,
): Promise<PandaVenuePhoto | null> {
  const apiBase = PANDA_RUNTIME_API.replace(/\/+$/, '');
  const fetchById = async (targetId: string): Promise<PandaVenuePhoto | null> => {
    const response = await fetch(
      `${apiBase}/api/partner/venues/${encodeURIComponent(targetId)}/photos?limit=1`,
      signal ? { signal } : undefined,
    );
    if (!response.ok) return null;
    const payload = await response.json() as {
      photos?: Array<{ path?: unknown; attribution?: unknown }>;
    };
    const photo = payload.photos?.find((item) => resolvePandaPhotoUri(item.path));
    const uri = resolvePandaPhotoUri(photo?.path);
    if (!photo || !uri) return null;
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
    return { uri, attribution: attribution || venueName };
  };

  if (placeId) {
    const direct = await fetchById(placeId);
    if (direct) return direct;
  }

  if (venueName.trim().length >= 3) {
    try {
      const searchRes = await fetch(
        `${apiBase}/api/partner/venues/search?q=${encodeURIComponent(venueName.trim())}`,
        signal ? { signal } : undefined,
      );
      if (searchRes.ok) {
        const searchPayload = await searchRes.json() as {
          venues?: Array<{ id?: unknown; placeId?: unknown }>;
          results?: Array<{ id?: unknown; placeId?: unknown }>;
        };
        const list = searchPayload.venues || searchPayload.results || [];
        const matchedId = list
          .map((item) => (typeof item.placeId === 'string' ? item.placeId : typeof item.id === 'string' ? item.id : ''))
          .find((id) => id && id !== placeId);
        if (matchedId) {
          return await fetchById(matchedId);
        }
      }
    } catch {
      // Fall through to null so UI shows clean fallback icon.
    }
  }

  return null;
}

    async function sharedPandaVenueForMessage(venue: Venue): Promise<PandaSharedVenue> {
      const storedPhoto = venue.photoUris?.find((candidate) => resolvePandaPhotoUri(candidate.uri));
      const storedPhotoUri = resolvePandaPhotoUri(storedPhoto?.uri || venue.primaryPhotoPath);
      if (storedPhotoUri || venue.source !== 'google_places') return toSharedPandaVenue(venue);

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 5_000);
      try {
        const photo = await fetchPandaVenuePhoto(venue.id, venue.name, controller.signal);
        return toSharedPandaVenue(venue, photo);
      } catch {
        return toSharedPandaVenue(venue);
      } finally {
        clearTimeout(timeout);
      }
    }
    
function venueTypeLabel(value: string) {
  return value
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function circlePulseSavedByLabel(people: PandaCirclePulseItem['interactions']) {
  const names = people.map((person) => person.name.trim()).filter(Boolean);
  if (!names.length) return 'A friend saved this';
  if (names.length === 1) return `${names[0]} saved this`;
  if (names.length === 2) return `${names[0]} and ${names[1]} saved this`;
  return `${names[0]}, ${names[1]} +${names.length - 2} saved this`;
}

function invitationDeliveryCopy(names: string[], status: string) {
  const people = names.length ? names.join(', ') : 'Your friends';
  if (status === 'sent') {
    return `${people} were added to the plan. Panda sent an alert to their registered devices.`;
  }
  if (status === 'no_enabled_recipients' || status === 'no_deliveries') {
    return `${people} were added to the plan, but no phone alert was delivered. Their invitation is still in Panda Me. Check Friend message alerts and use Test message alert on their phone.`;
  }
  if (status === 'chat_failed') {
    return `${people} were added to the plan, but Panda could not send the group invitation message. They can still find the plan in Panda Me.`;
  }
  return `${people} were added to the plan. Panda could not confirm phone delivery; the invitation remains in Panda Me.`;
}

function planUpdateDeliveryCopy(status: string) {
  if (status === 'sent') {
    return 'The plan update is in the group chat, and Panda alerted everyone with Friend message alerts enabled.';
  }
  if (status === 'no_enabled_recipients' || status === 'no_deliveries') {
    return 'The plan update is in the group chat, but no phone alert was delivered.';
  }
  if (status === 'chat_failed') {
    return 'The plan is saved, but Panda could not add an update to the group chat.';
  }
  return 'The plan update is in the group chat, but Panda could not confirm phone delivery.';
}

export default function PandaMeScreen() {
  const router = useRouter();
  const { messageThreadId, notificationMessageId, focusPlanId, shareVenueData } = useLocalSearchParams<{
    messageThreadId?: string | string[];
    notificationMessageId?: string | string[];
    focusPlanId?: string | string[];
    shareVenueData?: string | string[];
  }>();
  const insets = useSafeAreaInsets();
  const { height: windowHeight, width: windowWidth } = useWindowDimensions();
  const colors = useColors();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { account } = useAuth();
  const { liveArea, locationStatus, coordinates } = useLiveVenues();
  const {
    savedIds,
    savedVenues,
    hydrated: savedHydrated,
    syncError: savedSyncError,
    toggleSaved,
  } = useSavedVenues();
  const [profile, setProfile] = useState<PandaMeProfile | null>(null);
  const [localProfileAvatar, setLocalProfileAvatar] = useState<{ uid: string; uri: string } | null>(null);
  const [profileCloudReadyUid, setProfileCloudReadyUid] = useState<string | null>(null);
  const avatarBackfillKey = useRef<string | null>(null);
  const [home, setHome] = useState<{
    label: string;
    formattedAddress: string;
    lat?: number;
    lng?: number;
  } | null>(null);
  const [friends, setFriends] = useState<PandaFriend[]>([]);
  const [requests, setRequests] = useState<PandaFriendRequest[]>([]);
  const [outgoingRequests, setOutgoingRequests] = useState<PandaFriendRequest[]>([]);
  const [respondingRequestId, setRespondingRequestId] = useState<string | null>(null);
  const [removingFriendUid, setRemovingFriendUid] = useState<string | null>(null);
  const [tables, setTables] = useState<PandaTable[]>([]);
  const [guestStatuses, setGuestStatuses] = useState<Record<string, string>>({});
  const [threads, setThreads] = useState<PandaThread[]>([]);
  const [hiddenThreads, setHiddenThreads] = useState<Record<string, number>>({});
  const [promotions, setPromotions] = useState<PandaPromotion[]>([]);
  const [circlePulse, setCirclePulse] = useState<PandaCirclePulseItem[]>([]);
  const [circlePulsePhotos, setCirclePulsePhotos] = useState<Record<string, PandaVenuePhoto>>({});
  const [failedCirclePulsePhotos, setFailedCirclePulsePhotos] = useState<Record<string, true>>({});
  const [circlePulseVisible, setCirclePulseVisible] = useState(false);
  const [friendOpen, setFriendOpen] = useState(false);
  const [tableOpen, setTableOpen] = useState(false);
  const [messagesOpen, setMessagesOpen] = useState(false);
  const [conversationPlanThread, setConversationPlanThread] = useState<PandaThread | null>(null);
  const [permissionNotice, setPermissionNotice] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [friendResults, setFriendResults] = useState<PandaMeProfile[]>([]);
  const [searchingFriends, setSearchingFriends] = useState(false);
  const [activeThread, setActiveThread] = useState<PandaThread | null>(null);
  const [messageSelectionMode, setMessageSelectionMode] = useState(false);
  const [selectedMessageIds, setSelectedMessageIds] = useState<string[]>([]);
  const handledMessageNotification = useRef('');
  const handledShareVenueParam = useRef('');
  const [messages, setMessages] = useState<PandaMessage[]>([]);
  const [messageStatus, setMessageStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [messageRetry, setMessageRetry] = useState(0);
  const activeId = activeThread?.id;
  const inInbox = threads.some(thread => thread.id === activeId);
  const shouldLoadMessages = inInbox || Boolean(activeThread?.bookingId || activeThread?.lastMessage);
  const [messageInput, setMessageInput] = useState('');
  const [sendingMessage, setSendingMessage] = useState(false);
  const [venueName, setVenueName] = useState('');
  const [occasionTitle, setOccasionTitle] = useState('');
  const [selectedVenue, setSelectedVenue] = useState<Venue | null>(null);
  const venueNameRef = useRef('');
  const venueInputRef = useRef<TextInput>(null);
  const [tableValidationError, setTableValidationError] = useState('');
  const [venueNeighborhood, setVenueNeighborhood] = useState(liveArea || '');
  const [venueAddress, setVenueAddress] = useState('');
  const [tableDate, setTableDate] = useState(makeDateInput());
  const [datePickerMode, setDatePickerMode] = useState<'date' | 'time' | null>(null);
  const [partySize, setPartySize] = useState('4');
  const [tableNotes, setTableNotes] = useState('');
  const [selectedGuests, setSelectedGuests] = useState<PandaFriend[]>([]);
  const [venueToShare, setVenueToShare] = useState<Venue | null>(null);
  const [creatingTable, setCreatingTable] = useState(false);
  const [editingTable, setEditingTable] = useState<PandaTable | null>(null);
  const [liveSavedVenues, setLiveSavedVenues] = useState<Record<string, Venue>>({});
  const [failedSavedIds, setFailedSavedIds] = useState<string[]>([]);
  const [loadingSavedDetails, setLoadingSavedDetails] = useState(false);
  const [savedRetryKey, setSavedRetryKey] = useState(0);
  const [showAllFavourites, setShowAllFavourites] = useState(false);
  const scrollRef = useRef<ScrollView>(null);
  const plansSectionY = useRef(0);
  const scrollOffsetY = useRef(0);
  const scrollViewportHeight = useRef(0);
  const circlePulseSectionY = useRef(0);
  const circlePulseSectionHeight = useRef(0);
  useEffect(() => {
    const raw = Array.isArray(shareVenueData) ? shareVenueData[0] : shareVenueData;
    if (!raw) {
      handledShareVenueParam.current = '';
      return;
    }
    if (handledShareVenueParam.current === raw) return;
    handledShareVenueParam.current = raw;
    try {
      const parsed = JSON.parse(raw) as Partial<Venue>;
      if (typeof parsed.id !== 'string' || typeof parsed.name !== 'string') throw new Error('Missing venue identity');
      setVenueToShare(parsed as Venue);
      setFriendOpen(true);
    } catch {
      Alert.alert('Could not share this place', 'Return to Discovery and try again.');
    }
    router.setParams({ shareVenueData: '' });
  }, [shareVenueData, router]);
  const requestedCirclePulsePhotos = useRef(new Set<string>());
  const messageSenderProfiles = useMemo(
    () => [
      ...(profile ? [{ uid: profile.uid, name: profile.name, avatar: profile.avatar }] : []),
      ...friends,
    ],
    [friends, profile],
  );
  const tableSheetHeight = Math.max(
    320,
    Math.min(windowHeight * 0.94, windowHeight - insets.top - 8),
  );
  const sheetHorizontalPadding = Math.min(20, Math.max(15, windowWidth * 0.05));
  const updateCirclePulseVisibility = useCallback(() => {
    const sectionBottom = circlePulseSectionY.current + circlePulseSectionHeight.current;
    const visible = circlePulseSectionHeight.current > 0
      && circlePulseSectionY.current < scrollOffsetY.current + scrollViewportHeight.current
      && sectionBottom > scrollOffsetY.current;
    setCirclePulseVisible((current) => current === visible ? current : visible);
  }, []);
  const scrollToPlans = useCallback(() => {
    requestAnimationFrame(() => {
      scrollRef.current?.scrollTo({ y: plansSectionY.current, animated: true });
    });
  }, []);

  useEffect(() => {
    if (!savedHydrated || !savedIds.length) {
      setLoadingSavedDetails(false);
      return;
    }

    const existingById = new Map(
      [...savedVenues, ...Object.values(liveSavedVenues)].map((venue) => [venue.id, venue]),
    );
    const placeIds = savedIds.filter((id) => {
      const venue = existingById.get(id);
      const name = venue?.name.trim().toLowerCase();
      const needsDetails = !venue || !name || name === 'saved place' || name === 'a saved place';
      return needsDetails && !liveSavedVenues[id] && !failedSavedIds.includes(id);
    });
    if (!placeIds.length) {
      setLoadingSavedDetails(false);
      return;
    }

    const controller = new AbortController();
    setLoadingSavedDetails(true);
    const pending = [...placeIds];
    const results: Array<{ id: string; venue: Venue | null }> = [];
    const loadOne = async (placeId: string) => {
      const requestController = new AbortController();
      const cancel = () => requestController.abort();
      controller.signal.addEventListener('abort', cancel);
      const timeout = setTimeout(cancel, 15_000);
      try {
        const profileResponse = await fetch(
          `${PANDA_RUNTIME_API}/api/partner/venues/${encodeURIComponent(placeId)}/profile`,
          { signal: requestController.signal },
        );
        if (!profileResponse.ok) throw new Error('Venue details are unavailable.');
        const profile = await profileResponse.json() as LiveSavedVenueProfile;
        if (profile.id !== placeId) throw new Error('The saved venue did not match.');

        let photos: LiveSavedVenuePhoto[] = [];
        try {
          const photosResponse = await fetch(
            `${PANDA_RUNTIME_API}/api/partner/venues/${encodeURIComponent(placeId)}/photos`,
            { signal: requestController.signal },
          );
          if (photosResponse.ok) {
            const payload = await photosResponse.json() as { photos?: LiveSavedVenuePhoto[] };
            photos = Array.isArray(payload.photos) ? payload.photos : [];
          }
        } catch {
          if (controller.signal.aborted) throw new Error('Saved favourite loading was cancelled.');
        }
        return { id: placeId, venue: buildLiveSavedVenue(profile, photos, PANDA_RUNTIME_API) };
      } catch {
        return { id: placeId, venue: null };
      } finally {
        clearTimeout(timeout);
        controller.signal.removeEventListener('abort', cancel);
      }
    };
    const worker = async () => {
      while (pending.length && !controller.signal.aborted) {
        const id = pending.shift();
        if (id) results.push(await loadOne(id));
      }
    };

    Promise.all([worker(), worker()])
      .then(() => {
        if (controller.signal.aborted) return;
        const successful = results.filter(
          (result): result is { id: string; venue: Venue } => result.venue !== null,
        );
        const failed = results.filter((result) => result.venue === null).map((result) => result.id);
        setLiveSavedVenues((current) => ({
          ...current,
          ...Object.fromEntries(successful.map((result) => [result.id, result.venue])),
        }));
        setFailedSavedIds((current) => [
          ...current.filter((id) => savedIds.includes(id) && !placeIds.includes(id)),
          ...failed,
        ]);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingSavedDetails(false);
      });

    return () => controller.abort();
  }, [
    failedSavedIds,
    liveSavedVenues,
    savedHydrated,
    savedIds,
    savedRetryKey,
    savedVenues,
  ]);

  useEffect(() => {
    setFailedSavedIds((current) => current.filter((id) => savedIds.includes(id)));
  }, [savedIds]);

  const favouriteVenues = useMemo(() => {
    const byId = new Map([...savedVenues, ...Object.values(liveSavedVenues)].map((venue) => [venue.id, venue]));
    return savedIds.flatMap((id) => {
      const venue = byId.get(id);
      if (!venue || !venue.name.trim() || /^(saved place|a saved place)$/i.test(venue.name.trim())) return [];
      return [venue];
    });
  }, [liveSavedVenues, savedIds, savedVenues]);

  const venuePhotosByPlaceId = useMemo(
    () => Object.fromEntries(favouriteVenues.flatMap((venue) => {
      const photo = venue.photoUris?.[0];
      return photo?.uri
        ? [[venue.id, { uri: photo.uri, attribution: photo.attribution || '' }]]
        : [];
    })),
    [favouriteVenues],
  );

  const retrySavedDetails = () => {
    setFailedSavedIds([]);
    setSavedRetryKey((current) => current + 1);
  };

  const reportPandaMeError = (error: Error, source = 'account data') => {
    const isPermissionDenied = /permission[- ]denied|missing or insufficient permissions/i.test(
      `${error.name} ${error.message}`,
    );
    const planListenerSource = error.message.match(/^Plan data listener: ([^;]+)/)?.[1];
    const sourceDetail = planListenerSource ? ` (${planListenerSource})` : '';
    const errorCode =
      'code' in error && typeof (error as Error & { code?: unknown }).code === 'string'
        ? ` (${(error as Error & { code: string }).code})`
        : '';
    setPermissionNotice(
      isPermissionDenied
        ? `Panda Me could not sync ${source}${sourceDetail}; Firestore denied access${errorCode}. Your plan may still be saved.`
        : `Panda Me ${source} sync failed${errorCode}: ${error.message || 'Please try again.'}`,
    );
  };
  const reportPandaMeSourceError = (source: string) => (error: Error) =>
    reportPandaMeError(error, source);

  useFocusEffect(
    useCallback(() => {
    let active = true;
    const uid = account?.uid;
    if (!uid) {
      setLocalProfileAvatar(null);
      setHome(null);
      return () => { active = false; };
    }
    profilePreferenceStore.read(uid)
      .then((stored) => {
        if (!active) return;
        const preferences = parseProfilePreferences(stored);
        setLocalProfileAvatar(
          preferences.avatarUri ? { uid, uri: preferences.avatarUri } : null,
        );
        setHome(
          preferences.homeAddress
            ? {
            label: 'Home',
            formattedAddress: preferences.homeAddress,
            lat: preferences.homeLatitude ?? undefined,
            lng: preferences.homeLongitude ?? undefined,
              }
            : null,
        );
      })
      .catch(() => {
        if (active) {
          setLocalProfileAvatar(null);
          setHome(null);
        }
      });
    return () => { active = false; };
    }, [account?.uid]),
  );

  useEffect(() => {
    setProfileCloudReadyUid(null);
    if (!account) {
      setProfile(null);
      setLocalProfileAvatar(null);
      setFriends([]);
      setRequests([]);
      setOutgoingRequests([]);
      setRespondingRequestId(null);
      setRemovingFriendUid(null);
      setTables([]);
      setThreads([]);
      setPromotions([]);
      setHome(null);
      setActiveThread(null);
      setConversationPlanThread(null);
      return;
    }
    let live = true;
    let offProfile = () => {};
    let offFriends = () => {};
    let offRequests = () => {};
    let offOutgoingRequests = () => {};
    let offTables = () => {};
    let offThreads = () => {};
    let offHiddenThreads = () => {};
    let offPromotions = () => {};
    ensurePandaMeProfile(account.uid, account.name)
      .then((value) => {
        if (!live) return;
        setProfile(value);
        offProfile = subscribePandaProfile(
          account.uid,
          (data) => {
            setProfileCloudReadyUid(account.uid);
            if (!data) return;
            setProfile((current) => {
              if (!current) return current;
              const name = typeof data.name === 'string' ? data.name : current.name;
              const handle = typeof data.handle === 'string' ? data.handle : current.handle;
              return {
                ...current,
                name,
                handle,
                handleLower: typeof data.handleLower === 'string'
                  ? data.handleLower
                  : handle.toLowerCase(),
                avatar: typeof data.avatar === 'string' || data.avatar === null
                  ? data.avatar
                  : current.avatar,
                displayNameLower: typeof data.displayNameLower === 'string'
                  ? data.displayNameLower
                  : name.toLowerCase(),
                discoverable: typeof data.discoverable === 'boolean'
                  ? data.discoverable
                  : current.discoverable,
              };
            });
          },
          reportPandaMeSourceError('your profile'),
        );
        offFriends = subscribePandaFriends(account.uid, setFriends, reportPandaMeSourceError('your friends'));
        offRequests = subscribeIncomingPandaRequests(account.uid, setRequests, reportPandaMeSourceError('friend requests'));
        offOutgoingRequests = subscribeOutgoingPandaRequests(account.uid, setOutgoingRequests, reportPandaMeSourceError('sent friend requests'));
        offTables = subscribePandaBookings(account.uid, setTables, reportPandaMeSourceError('your plans'));
        offThreads = subscribePandaThreads(account.uid, setThreads, reportPandaMeSourceError('group chats'));
        offHiddenThreads = subscribePandaHiddenThreads(account.uid, setHiddenThreads, reportPandaMeSourceError('hidden conversations'));
        offPromotions = subscribePandaPromotions(setPromotions, reportPandaMeSourceError('offers'));
      })
      .catch((error) => {
        if (live) {
          reportPandaMeError(
            error instanceof Error ? error : new Error('Panda Me could not connect.'),
            'profile setup',
          );
        }
      });
    return () => {
      live = false;
      offProfile();
      offFriends();
      offRequests();
      offOutgoingRequests();
      offTables();
      offThreads();
      offHiddenThreads();
      offPromotions();
    };
  }, [account]);

  useEffect(() => {
    const uid = account?.uid;
    const localAvatar = localProfileAvatar;
    if (
      !uid
      || profile?.uid !== uid
      || profileCloudReadyUid !== uid
      || localAvatar?.uid !== uid
      || !shouldBackfillProfileAvatar(localAvatar.uri, profile.avatar)
    ) return;

    const key = `${uid}:${localAvatar.uri}`;
    if (avatarBackfillKey.current === key) return;
    avatarBackfillKey.current = key;
    let active = true;
    void (async () => {
      try {
        const { sharedAvatar } = await prepareSharedProfileAvatar(localAvatar.uri);
        const currentAvatar = await syncPandaProfileAvatarIfMissing(uid, sharedAvatar);
        if (!active) return;
        setProfile((current) => current?.uid === uid
          ? { ...current, avatar: currentAvatar }
          : current);
      } catch (error) {
        if (active) {
          if (avatarBackfillKey.current === key) avatarBackfillKey.current = null;
          reportPandaMeError(
            error instanceof Error ? error : new Error('Panda could not sync your saved profile photo.'),
            'your profile photo',
          );
        }
      }
    })();
    return () => { active = false; };
  }, [
    account?.uid,
    avatarBackfillKey,
    localProfileAvatar,
    profile?.avatar,
    profile?.uid,
    profileCloudReadyUid,
  ]);

  useEffect(() => {
    if (!account) {
      setGuestStatuses({});
      return;
    }
    try {
      return subscribePandaGuestStatuses(
        account.uid,
        setGuestStatuses,
        reportPandaMeSourceError('invite statuses'),
      );
    } catch (error) {
      setGuestStatuses({});
      reportPandaMeError(
        error instanceof Error ? error : new Error('Guest access is unavailable right now.'),
        'invite statuses',
      );
    }
  }, [account?.uid]);

  useEffect(() => {
    setMessages([]);
    setMessageStatus('loading');
    if (!activeId || !account?.uid || !messagesOpen) return;
    if (!shouldLoadMessages) {
      setMessageStatus('ready');
      return;
    }
    let live = true;
    let off: () => void = () => {};
    // A new DM has no parent until its first send. Reconnect when it enters the inbox.
    const fail = (error: Error) => {
      if (!live) return;
      setMessageStatus('error');
      reportPandaMeError(error, 'conversation messages');
    };
    try {
      off = subscribePandaMessages(activeId, items => {
        if (!live) return;
        setMessages(items);
        setMessageStatus('ready');
      }, fail);
      if (inInbox) {
        markPandaThreadRead(activeId, account.uid).catch(error => {
          if (live) reportPandaMeError(error, 'group chat read status');
        });
      }
    } catch (error) {
      fail(error instanceof Error ? error : new Error('Conversation unavailable.'));
    }
    return () => { live = false; off(); };
  }, [activeId, account?.uid, messagesOpen, inInbox, shouldLoadMessages, messageRetry]);

  useEffect(() => {
    const threadId = Array.isArray(messageThreadId) ? messageThreadId[0] : messageThreadId;
    const messageId = Array.isArray(notificationMessageId)
      ? notificationMessageId[0]
      : notificationMessageId;
    if (!account?.uid || !threadId || !messageId) return;
    const notificationKey = `${threadId}:${messageId}`;
    if (handledMessageNotification.current === notificationKey) return;
    const thread = threads.find((item) => item.id === threadId);
    if (!thread) return;
    handledMessageNotification.current = notificationKey;
    setActiveThread(thread);
    setMessagesOpen(true);
  }, [account?.uid, messageThreadId, notificationMessageId, threads]);

  useEffect(() => {
    if (!friends.length) {
      setCirclePulse([]);
      return;
    }
    try {
      return subscribePandaCirclePulse(
        friends,
        setCirclePulse,
        reportPandaMeSourceError('friend activity'),
      );
    } catch (error) {
      setCirclePulse([]);
      reportPandaMeError(
        error instanceof Error ? error : new Error('Your circle activity is unavailable right now.'),
        'friend activity',
      );
    }
  }, [friends]);

  useEffect(() => {
    const requested = Array.isArray(focusPlanId) ? focusPlanId[0] : focusPlanId;
    if (!requested || !tables.some((table) => table.id === requested)) return;
    const timer = setTimeout(() => {
      scrollToPlans();
      router.setParams({ focusPlanId: undefined });
    }, 180);
    return () => clearTimeout(timer);
  }, [focusPlanId, router, scrollToPlans, tables]);

  useEffect(() => {
    if (!circlePulse.length) return;
    let active = true;
    const controllers = new Map<string, AbortController>();
    const settled = new Set<string>();
    for (const item of circlePulse.slice(0, 5)) {
      const existingPhoto = resolvePandaPhotoUri(
        item.photoUri || item.venue.photoUris?.[0]?.uri || item.venue.primaryPhotoPath,
      );
      if (
        item.venue.source === 'openstreetmap'
        || existingPhoto
        || requestedCirclePulsePhotos.current.has(item.placeId)
      ) continue;
      requestedCirclePulsePhotos.current.add(item.placeId);
      const controller = new AbortController();
      controllers.set(item.placeId, controller);
      void fetchPandaVenuePhoto(item.placeId, item.placeName, controller.signal)
        .then((photo) => {
          settled.add(item.placeId);
          if (photo && active) {
            setCirclePulsePhotos((current) => ({ ...current, [item.placeId]: photo }));
          } else {
            requestedCirclePulsePhotos.current.delete(item.placeId);
          }
        })
        .catch(() => {
          settled.add(item.placeId);
          requestedCirclePulsePhotos.current.delete(item.placeId);
        });
    }
    return () => {
      active = false;
      for (const [placeId, controller] of controllers) {
        if (settled.has(placeId)) continue;
        controller.abort();
        requestedCirclePulsePhotos.current.delete(placeId);
      }
    };
  }, [circlePulse, circlePulseVisible]);

  const goToHomeSettings = () => {
    router.push('/(tabs)/profile');
  };
  const openPandaMap = (params: Record<string, string> = {}) => {
    router.push({
      pathname: '/(tabs)/map',
      params: { returnTo: 'panda-me', ...params },
    });
  };

  const searchFriends = async () => {
    if (!account || searchInput.trim().length < 2) return;
    Keyboard.dismiss();
    setSearchingFriends(true);
    try {
      setFriendResults(await searchPandaProfiles(searchInput, account.uid));
    } catch (error) {
      reportPandaMeError(
        error instanceof Error ? error : new Error('Friend search is unavailable right now.'),
        'friend search',
      );
    } finally {
      setSearchingFriends(false);
    }
  };

  const sendRequest = async (person: PandaMeProfile) => {
    if (!profile) return;
    try {
      const result = await sendPandaFriendRequest(profile, person);
      if (result.status === 'already_friends') {
        Alert.alert('Already in your circle', `${person.name} is already a Panda friend.`);
        return;
      }
      if (result.status === 'incoming_pending') {
        Alert.alert('Friend request waiting', `${person.name} has already sent you a request. Accept it in Panda Me.`);
        return;
      }
      if (result.requestId) {
        setOutgoingRequests((current) => current.some((request) => request.id === result.requestId)
          ? current
          : [{
              id: result.requestId!,
              fromUid: profile.uid,
              fromName: profile.name,
              fromHandle: profile.handle,
              fromAvatar: profile.avatar,
              toUid: person.uid,
              status: 'pending',
            }, ...current]);
      }
      setFriendResults((current) => current.filter((item) => item.uid !== person.uid));
      Alert.alert(
        result.status === 'already_pending' ? 'Request already sent' : 'Request sent',
        result.status === 'already_pending'
          ? `Your request to ${person.name} is still waiting for a response.`
          : 'Panda will let you know when ' + person.name + ' responds.',
      );
    } catch (error) {
      reportPandaMeError(
        error instanceof Error ? error : new Error('Could not send the friend request.'),
        'friend request',
      );
    }
  };

  const decideRequest = async (item: PandaFriendRequest, decision: 'accepted' | 'declined') => {
    if (!profile || respondingRequestId) return;
    setRespondingRequestId(item.id);
    try {
      await respondToPandaRequest(item, profile, decision);
      if (decision === 'accepted') {
        Alert.alert('Friend added', `${item.fromName} is now in your circle.`);
      }
    } catch (error) {
      reportPandaMeError(
        error instanceof Error ? error : new Error('Could not update the friend request.'),
        'friend request',
      );
    } finally {
      setRespondingRequestId(null);
    }
  };

  const removeFriend = async (friend: PandaFriend) => {
    if (!account?.uid || removingFriendUid) return;
    setRemovingFriendUid(friend.uid);
    try {
      await deletePandaFriend(account.uid, friend.uid);
    } catch (error) {
      reportPandaMeError(
        error instanceof Error ? error : new Error('Could not remove this friend.'),
        'friend removal',
      );
    } finally {
      setRemovingFriendUid(null);
    }
  };

  const confirmRemoveFriend = (friend: PandaFriend) => {
    Alert.alert(
      'Remove from your circle?',
      `${friend.name} will be removed from your friend list on this account. Existing chats and plans will remain.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: () => { void removeFriend(friend); },
        },
      ],
    );
  };

  const openDirectMessage = async (friend: PandaFriend) => {
    if (!account || !profile) return;
    const ids = [account.uid, friend.uid].sort();
    const thread: PandaThread = {
      id: ids.join('__'),
      participantUids: ids,
      participantProfiles: [profile, friend],
    };
    if (venueToShare) {
      try {
        const venue = venueToShare;
        await sendPandaMessage(
          thread,
          account.uid,
          'Thought you might like ' + venue.name + '.',
          'venue',
          await sharedPandaVenueForMessage(venue),
        );
        setVenueToShare(null);
      } catch (error) {
        reportPandaMeError(
          error instanceof Error ? error : new Error('Place not shared. Please try again.'),
          'place share',
        );
        return;
      }
    }
    setActiveThread(thread);
    setSelectedMessageIds([]);
    setMessageSelectionMode(false);
    setFriendOpen(false);
    setMessagesOpen(true);
  };

  const shareVenueOutsidePanda = async () => {
    if (!venueToShare) return;
    const mapsUri = venueToShare.mapsUri || 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(venueToShare.name + ' ' + (venueToShare.fullAddress || venueToShare.neighborhood));
    const message = [
      venueToShare.name,
      venueToShare.fullAddress || venueToShare.neighborhood,
      venueToShare.rating ? 'Panda rating: ' + venueToShare.rating + '/5' : '',
      mapsUri,
    ].filter(Boolean).join('\n');
    try {
      await Share.share({ title: venueToShare.name, message });
      setFriendOpen(false);
      setVenueToShare(null);
    } catch {
      Alert.alert('Could not open sharing', 'Please try again in a moment.');
    }
  };
  const submitMessage = async () => {
    if (!account || !activeThread || !messageInput.trim()) return;
    setSendingMessage(true);
    try {
      await sendPandaMessage(activeThread, account.uid, messageInput.trim());
      setMessageInput('');
    } catch (error) {
      reportPandaMeError(
        error instanceof Error ? error : new Error('Message not sent. Try again in a moment.'),
        'group chat message',
      );
    } finally {
      setSendingMessage(false);
    }
  };

  const shareVenueInConversation = async (venue: Venue) => {
    if (!account || !activeThread) return;
    setSendingMessage(true);
    try {
      await sendPandaMessage(
        activeThread,
        account.uid,
        `Thought you might like ${venue.name}.`,
        'venue',
        await sharedPandaVenueForMessage(venue),
      );
    } catch (error) {
      reportPandaMeError(
        error instanceof Error ? error : new Error('Place not shared. Please try again.'),
        'place share',
      );
    } finally {
      setSendingMessage(false);
    }
  };

  const hideConversation = (thread: PandaThread) => {
    if (!account) return;
    Alert.alert(
      'Delete conversation for you?',
      'It will disappear from your inbox. Other people will keep their messages.',
      [
        { text: 'Keep conversation', style: 'cancel' },
        {
          text: 'Delete for me',
          style: 'destructive',
          onPress: () => {
            void hidePandaThreadForUser(account.uid, thread.id).catch((error: unknown) => {
              Alert.alert(
                'Could not delete conversation',
                error instanceof Error ? error.message : 'Please try again.',
              );
            });
          },
        },
      ],
    );
  };

  const toggleMessageSelection = (messageId: string) => {
    setMessageSelectionMode(true);
    setSelectedMessageIds(current => current.includes(messageId)
      ? current.filter(id => id !== messageId)
      : [...current, messageId]);
  };

  const deleteSelectedMessages = () => {
    if (!account || !activeThread || !selectedMessageIds.length) return;
    const messageIds = [...selectedMessageIds];
    Alert.alert(
      'Delete for you?',
      'These messages will be hidden only from your account. Other people in the conversation will keep them.',
      [
        { text: 'Keep messages', style: 'cancel' },
        {
          text: `Delete ${messageIds.length === 1 ? 'message' : `${messageIds.length} messages`}`,
          style: 'destructive',
          onPress: () => {
            void deletePandaMessagesForUser(activeThread.id, messageIds, account.uid)
              .then(() => {
                setMessages(current => current.filter(message => !messageIds.includes(message.id)));
                setSelectedMessageIds([]);
                setMessageSelectionMode(false);
              })
              .catch((error: unknown) => Alert.alert(
                'Could not delete messages',
                error instanceof Error ? error.message : 'Please try again.',
              ));
          },
        },
      ],
    );
  };

  const clearActiveConversation = () => {
    if (!account || !activeThread || messages.length === 0) return;
    const threadId = activeThread.id;
    Alert.alert(
      'Clear conversation for you?',
      'All messages will be hidden only from your account. Other people keep their copies, and new messages will still appear.',
      [
        { text: 'Keep messages', style: 'cancel' },
        {
          text: 'Clear for me',
          style: 'destructive',
          onPress: () => {
            void clearPandaMessagesForUser(threadId, account.uid)
              .then((messageIds) => {
                const clearedIds = new Set(messageIds);
                setMessages((current) => current.filter((message) => !clearedIds.has(message.id)));
                setSelectedMessageIds([]);
                setMessageSelectionMode(false);
              })
              .catch((error: unknown) => Alert.alert(
                'Could not clear conversation',
                error instanceof Error ? error.message : 'Please try again.',
              ));
          },
        },
      ],
    );
  };

  const openNewTable = (
    preset?: (typeof savedVenues)[number],
    initialGuests: PandaFriend[] = [],
    inviteThread: PandaThread | null = null,
  ) => {
    setEditingTable(null);
    setConversationPlanThread(inviteThread);
    const initialVenue = preset?.name || '';
    setSelectedVenue(preset ?? null);
    setOccasionTitle('');
    venueNameRef.current = initialVenue;
    setVenueName(initialVenue);
    setTableValidationError('');
    setVenueNeighborhood(preset ? derivePandaMeArea(preset.fullAddress, preset.neighborhood) : '');
    setVenueAddress(preset?.fullAddress || '');
    setTableDate(makeDateInput());
    setPartySize(String(Math.max(2, initialGuests.length + 1)));
    setTableNotes('');
    setSelectedGuests(initialGuests);
    setTableOpen(true);
  };

  const planTableInConversation = () => {
    if (!account || !activeThread) return;
    const guestUids = activeThread.participantUids.filter((uid) => uid !== account.uid);
    if (!guestUids.length) {
      Alert.alert('Choose a friend first', 'Open a friend conversation before planning a table.');
      return;
    }
    if (guestUids.length > 9) {
      Alert.alert('This conversation is too large', 'A table conversation can include up to nine friends.');
      return;
    }
    const selected = guestUids
      .map((uid) => friends.find((friend) => friend.uid === uid))
      .filter((friend): friend is PandaFriend => Boolean(friend));
    if (selected.length !== guestUids.length) {
      Alert.alert('Friend connection needed', 'Only friends in your current circle can be invited to a table from this conversation.');
      return;
    }
    openNewTable(undefined, selected, activeThread);
    setMessagesOpen(false);
  };

  const editTable = (table: PandaTable) => {
    setEditingTable(table);
    setOccasionTitle(table.occasionTitle || '');
    setSelectedVenue(favouriteVenues.find((venue) => venue.id === table.venuePlaceId) || null);
    venueNameRef.current = table.venueName;
    setVenueName(table.venueName);
    setTableValidationError('');
    setVenueNeighborhood(table.neighborhood);
    setVenueAddress(table.venueAddress || '');
    setTableDate(asLocalDateInput(table.dateTime));
    setPartySize(String(table.partySize));
    setTableNotes(table.notes || '');
    setSelectedGuests(friends.filter((friend) => table.guestUids.includes(friend.uid)));
    setTableOpen(true);
  };

  const askCancelTable = (table: PandaTable) => {
    Alert.alert(
      'Cancel this table?',
      'Your friends will see that this shared plan was cancelled.',
      [
        { text: 'Keep it', style: 'cancel' },
        {
          text: 'Cancel plan',
          style: 'destructive',
          onPress: async () => {
            try {
              await cancelPandaTable(table.id);
                let reminderCleanupFailed = false;
                if (table.hostUid === account?.uid && table.groupReminderEnabled) {
                  try {
                    await setPandaPlanGroupReminder(table.id, false);
                  } catch {
                    reminderCleanupFailed = true;
                  }
                }
              if (account?.uid) {
                try {
                  await syncPandaPlanReminder(account.uid, { ...table, status: 'cancelled' });
                } catch {
                    reminderCleanupFailed = true;
                }
              }
                if (reminderCleanupFailed) {
                  Alert.alert(
                    'Plan cancelled',
                    'The plan was cancelled, but Panda could not remove every reminder. Reopen the plan and check the reminder switch.',
                  );
                }
            } catch (error) {
              Alert.alert(
                'Could not cancel',
                error instanceof Error ? error.message : 'Please try again.',
              );
            }
          },
        },
      ],
    );
  };

  const submitTable = async () => {
    const resolvedVenueName = venueName.trim() || venueNameRef.current.trim() || selectedVenue?.name?.trim() || '';
    Keyboard.dismiss();
    if (!profile) {
      setTableValidationError('Your Panda profile is still connecting. Please try again in a moment.');
      return;
    }
    if (!resolvedVenueName) {
      setTableValidationError('Add a venue name, or choose one from your saved places.');
      venueInputRef.current?.focus();
      return;
    }
    setTableValidationError('');
    const requestedPartySize = Math.max(2, Math.min(12, Math.floor(Number(partySize) || 4)));
    const requestedOccasionTitle = occasionTitle.trim().slice(0, 80);
    if (selectedGuests.length + 1 > requestedPartySize) {
      setTableValidationError('Increase the party size or remove a guest before saving.');
      return;
    }
    const date = new Date(tableDate);
    if (Number.isNaN(date.getTime()) || date.getTime() <= Date.now()) {
      setTableValidationError('Choose a future date and time.');
      return;
    }
    setTableValidationError('');
    setCreatingTable(true);
    try {
      let lat: number | undefined = selectedVenue?.latitude;
      let lng: number | undefined = selectedVenue?.longitude;
      if ((typeof lat !== 'number' || typeof lng !== 'number') && venueAddress.trim()) {
        const geocoded = await Location.geocodeAsync(venueAddress.trim()).catch(() => []);
        if (geocoded[0]) {
          lat = geocoded[0].latitude;
          lng = geocoded[0].longitude;
        }
      }
      const resolvedArea = derivePandaMeArea(venueAddress, venueNeighborhood)
        || venueNeighborhood.trim()
        || '';
      if (editingTable) {
        const planDetailsChanged =
          (editingTable.occasionTitle || '') !== requestedOccasionTitle
          || editingTable.venueName !== resolvedVenueName
          || asLocalDateInput(editingTable.dateTime) !== asLocalDateInput(date)
          || editingTable.partySize !== requestedPartySize
          || (editingTable.neighborhood || '') !== resolvedArea
          || (editingTable.venueAddress || '') !== venueAddress.trim()
          || (editingTable.notes || '') !== tableNotes.trim();
        await updatePandaTable(editingTable.id, {
          occasionTitle: requestedOccasionTitle,
          venueName: resolvedVenueName,
          venuePhoto: selectedVenue?.photoUris?.[0]?.uri
            ?? (resolvedVenueName === editingTable.venueName ? editingTable.venuePhoto ?? null : null),
          venuePhotoAttribution: selectedVenue?.photoUris?.[0]?.attribution
            ?? (resolvedVenueName === editingTable.venueName ? editingTable.venuePhotoAttribution ?? null : null),
          neighborhood: resolvedArea,
          venueAddress,
          venueLat: lat ?? null,
          venueLng: lng ?? null,
          dateTime: date,
          partySize: requestedPartySize,
          notes: tableNotes,
        });
        let reminderSyncFailed = false;
        if (account?.uid) {
          try {
            await syncPandaPlanReminder(account.uid, {
              ...editingTable,
              venueName: resolvedVenueName,
              neighborhood: resolvedArea,
              venueAddress,
              venueLat: lat ?? null,
              venueLng: lng ?? null,
              dateTime: date,
              partySize: requestedPartySize,
            });
          } catch {
            reminderSyncFailed = true;
          }
          if (
            editingTable.hostUid === account.uid
            && editingTable.groupReminderEnabled
          ) {
            try {
              await setPandaPlanGroupReminder(editingTable.id, true);
            } catch {
              reminderSyncFailed = true;
            }
          }
        }
        const addedGuests = selectedGuests.filter(
          (friend) => !editingTable.guestUids.includes(friend.uid),
        );
        let inviteResult: { notificationStatus: string } | null = null;
        let inviteFailure: unknown = null;
        let groupUpdateStatus: string | null = null;
        if (addedGuests.length) {
          const inviteThread = threads.find((thread) =>
            thread.id === editingTable.threadId
            || thread.bookingId === editingTable.id
            || thread.lastMessage?.bookingId === editingTable.id,
          );
          try {
            inviteResult = await addPandaGuestsToTable({
              table: {
                ...editingTable,
                occasionTitle: requestedOccasionTitle || undefined,
                venueName: resolvedVenueName,
                partySize: requestedPartySize,
              },
              host: profile,
              guests: addedGuests,
              friends,
              inviteThread,
            });
          } catch (error) {
            inviteFailure = error;
          }
        } else if (planDetailsChanged && editingTable.guestUids.length > 1 && account) {
          const existingThread = threads.find((thread) =>
            thread.id === editingTable.threadId
            || thread.bookingId === editingTable.id
            || thread.lastMessage?.bookingId === editingTable.id,
          );
          const updateThread = existingThread || (editingTable.threadId ? {
            id: editingTable.threadId,
            bookingId: editingTable.id,
            title: [requestedOccasionTitle, resolvedVenueName].filter(Boolean).join(' at '),
            participantUids: editingTable.guestUids,
            participantProfiles: [
              profile,
              ...friends.filter((friend) => editingTable.guestUids.includes(friend.uid)),
            ],
          } : null);
          if (updateThread) {
            try {
              const planLabel = [requestedOccasionTitle, resolvedVenueName].filter(Boolean).join(' at ');
              const result = await sendPandaMessage(
                { ...updateThread, bookingId: editingTable.id },
                account.uid,
                `Plan updated: ${planLabel} · ${formatTableDate(date)}.`,
                'table_invite',
                undefined,
                editingTable.id,
              );
              groupUpdateStatus = result.notificationStatus;
            } catch {
              groupUpdateStatus = 'chat_failed';
            }
          } else {
            groupUpdateStatus = 'chat_failed';
          }
        }
        setTableOpen(false);
        setEditingTable(null);
        if (inviteFailure) {
          const code = (inviteFailure as { code?: string })?.code;
          Alert.alert(
            'Plan updated, invite not added',
            `${code === 'permission-denied'
              ? 'The plan details were saved, but Panda could not add the guest. Publish the updated Firestore rules in Firebase Console, then try again.'
              : inviteFailure instanceof Error
                ? inviteFailure.message
              : 'The plan details were saved, but Panda could not add the guest.'}${reminderSyncFailed ? ' Panda could not update every reminder; reopen the plan and check the reminder switch.' : ''}`,
          );
        } else {
          Alert.alert(
            'Plan updated',
            `${addedGuests.length && inviteResult
              ? invitationDeliveryCopy(addedGuests.map((friend) => friend.name), inviteResult.notificationStatus)
              : groupUpdateStatus
                ? planUpdateDeliveryCopy(groupUpdateStatus)
              : 'Your shared table details are saved.'}${reminderSyncFailed ? ' Panda could not update every reminder; reopen the plan and check the reminder switch.' : ''}`,
          );
        }
      } else {
        const created = await createPandaTable({
          host: profile,
          occasionTitle: requestedOccasionTitle,
          venueName: resolvedVenueName,
          venuePlaceId: selectedVenue?.source === 'google_places' ? selectedVenue.id : null,
          venuePhoto: selectedVenue?.photoUris?.[0]?.uri ?? null,
          venuePhotoAttribution: selectedVenue?.photoUris?.[0]?.attribution ?? null,
          neighborhood: resolvedArea,
          venueAddress,
          venueLat: lat,
          venueLng: lng,
          dateTime: date,
          partySize: requestedPartySize,
          notes: tableNotes,
          guests: selectedGuests,
          inviteThread: conversationPlanThread,
        });
        setTableOpen(false);
        setVenueName('');
          setOccasionTitle('');
          venueNameRef.current = '';
          setSelectedVenue(null);
        setVenueAddress('');
        setTableNotes('');
        setSelectedGuests([]);
        const sourceThread = conversationPlanThread;
        setConversationPlanThread(null);
        if (sourceThread && !created.failedGroupChat) {
          setActiveThread({ ...sourceThread, bookingId: created.bookingId });
          setMessagesOpen(true);
          Alert.alert('Plan added to conversation', 'The restaurant, date, guest list and reminder controls are now in the shared plan card.');
        } else {
          setMessagesOpen(false);
          Alert.alert(
            sourceThread ? 'Plan saved, conversation not updated' : 'Plan shared',
            created.failedGroupChat
              ? 'The plan is saved, but Panda could not add its invitation to the conversation. Your friends can still find it in Panda Me.'
              : selectedGuests.length
                ? invitationDeliveryCopy(selectedGuests.map((friend) => friend.name), created.notificationStatus)
                : 'Your plan is saved in Panda Me.',
          );
        }
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not save this plan. Please try again.';
      const code = (error as { code?: string })?.code;
      setTableValidationError(
        code === 'permission-denied'
          ? 'Panda still cannot save this plan. Check that this app session and Firebase Console use panda-partners and that each invitee is an accepted friend.'
          : message,
      );
      reportPandaMeError(error instanceof Error ? error : new Error(message), 'plan save');
    } finally {
      setCreatingTable(false);
    }
  };

  const openSharedVenue = (venue: NonNullable<PandaMessage['venue']>) => {
    const routeVenue = {
      id: venue.placeId,
      name: venue.name,
      neighborhood: venue.neighborhood,
      category: venue.category,
      type: venue.type || venue.category,
      distance: 'Nearby',
      walkingTime: '',
      rating: venue.rating || '',
      ratingCount: 0,
      price: venue.price || '',
      distanceMeters: 0,
      description: '',
      hours: '',
      feature: '',
      fullAddress: venue.fullAddress || venue.neighborhood,
      latitude: venue.latitude,
      longitude: venue.longitude,
      source: venue.source,
      openNow: venue.openNow ?? false,
      website: venue.website || '',
      mapsUri: venue.mapsUri || '',
      phone: venue.phone || '',
      premium: false,
      banging: false,
      promoted: false,
      photoAttributions: venue.photoAttribution ? [venue.photoAttribution] : [],
      photoUris: venue.photoUri
        ? [{ uri: venue.photoUri, attribution: venue.photoAttribution || '' }]
        : [],
    };
    setMessagesOpen(false);
    router.push({
      pathname: '/venue/[id]',
      params: {
        id: venue.placeId,
        venueData: JSON.stringify(routeVenue),
      },
    });
  };

  const openPlanDirections = async (table: PandaTable) => {
    const destination = typeof table.venueLat === 'number' && typeof table.venueLng === 'number'
      ? `${table.venueLat},${table.venueLng}`
      : table.venueAddress || [table.venueName, table.neighborhood].filter(Boolean).join(', ');
    if (!destination.trim()) {
      Alert.alert('Address unavailable', 'Add the restaurant address to this plan before opening directions.');
      return;
    }
    const uri = `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destination)}`;
    try {
      await Linking.openURL(uri);
    } catch {
      Alert.alert('Directions unavailable', `Open Google Maps and search for ${destination}.`);
    }
  };

  const openTableVenue = (table: PandaTable) => {
    const id = table.venuePlaceId || `panda-table-${table.id}`;
    const address = table.venueAddress || [table.venueName, table.neighborhood].filter(Boolean).join(', ');
    const venue: Venue = {
      id,
      name: table.venueName,
      neighborhood: table.neighborhood || 'Nearby',
      category: 'Restaurant',
      type: 'Restaurant',
      distance: 'Nearby',
      walkingTime: '',
      rating: '',
      ratingCount: 0,
      price: '',
      distanceMeters: 0,
      description: '',
      hours: '',
      feature: '',
      fullAddress: address,
      latitude: table.venueLat ?? undefined,
      longitude: table.venueLng ?? undefined,
      source: 'google_places',
      openNow: false,
      website: '',
      mapsUri: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}${table.venuePlaceId ? `&query_place_id=${encodeURIComponent(table.venuePlaceId)}` : ''}`,
      phone: '',
      premium: false,
      banging: false,
      promoted: false,
      photoAttributions: [],
      photoUris: table.venuePhoto ? [{ uri: table.venuePhoto, attribution: table.venueName }] : [],
    };
    router.push({
      pathname: '/venue/[id]',
      params: { id, venueData: JSON.stringify(venue) },
    });
  };

  const openPlanMessages = (table: PandaTable) => {
    const linkedThread = threads.find((thread) =>
      thread.id === table.threadId
      || thread.bookingId === table.id
      || thread.lastMessage?.bookingId === table.id,
    );
    const thread = linkedThread || (table.threadId ? {
      id: table.threadId,
      bookingId: table.id,
      title: [table.occasionTitle, table.venueName].filter(Boolean).join(' at '),
      participantUids: table.guestUids,
      participantProfiles: [
        ...(profile ? [profile] : []),
        ...friends.filter((friend) => table.guestUids.includes(friend.uid)),
      ],
    } : null);
    if (!thread) {
      Alert.alert('Conversation unavailable', 'This plan does not have a linked group conversation yet.');
      return;
    }
    setActiveThread({ ...thread, bookingId: table.id });
    setSelectedMessageIds([]);
    setMessageSelectionMode(false);
    setMessagesOpen(true);
  };

  const openUber = async (destination: {
    formattedAddress: string;
    lat?: number;
    lng?: number;
  }) => {
    const hasCoordinates =
      typeof destination.lat === 'number' &&
      Number.isFinite(destination.lat) &&
      Math.abs(destination.lat) <= 90 &&
      typeof destination.lng === 'number' &&
      Number.isFinite(destination.lng) &&
      Math.abs(destination.lng) <= 180;
    const dropoff = hasCoordinates
      ? `dropoff[latitude]=${destination.lat}&dropoff[longitude]=${destination.lng}&dropoff[formatted_address]=${encodeURIComponent(destination.formattedAddress)}`
      : `dropoff[formatted_address]=${encodeURIComponent(destination.formattedAddress)}`;
    const url = `https://m.uber.com/ul/?action=setPickup&pickup=my_location&${dropoff}`;
    try {
      await Linking.openURL(url);
    } catch {
      Alert.alert('Uber link unavailable', 'Copy this destination into Uber: ' + destination.formattedAddress);
    }
  };

  const requestedPlanId = Array.isArray(focusPlanId) ? focusPlanId[0] : focusPlanId;
  const upcomingTables = tables
    .filter(
      (table) =>
        table.status === 'upcoming' &&
        (() => {
          const value = table.dateTime as { toMillis?: () => number } | undefined;
          return value?.toMillis
            ? value.toMillis() > Date.now()
            : new Date(String(table.dateTime || '')).getTime() > Date.now();
        })(),
    )
    .slice(0, 4);
  const focusedUpcomingPlan = requestedPlanId
    ? tables.find((table) => table.id === requestedPlanId && table.status === 'upcoming')
    : undefined;
  if (focusedUpcomingPlan && !upcomingTables.some((table) => table.id === focusedUpcomingPlan.id)) {
    upcomingTables.unshift(focusedUpcomingPlan);
    upcomingTables.splice(4);
  }
  const unread =
    requests.length > 0 ||
    threads.some((thread) => thread.unreadBy?.includes(account?.uid || '')) ||
    Object.values(guestStatuses).some((status) => status === 'invited');

  const SectionTitle = ({
    eyebrow,
    title,
    action,
    onPress,
  }: {
    eyebrow: string;
    title: string;
    action?: string;
    onPress?: () => void;
  }) => (
    <View style={styles.sectionTitleRow}>
      <View>
        <Text style={styles.eyebrow}>{eyebrow}</Text>
        <Text style={styles.sectionTitle}>{title}</Text>
      </View>
      {action && onPress ? (
        <Pressable onPress={onPress} style={styles.textAction}>
          <Text style={styles.textActionText}>{action}</Text>
          <Ionicons name="arrow-forward" size={14} color={colors.green800} />
        </Pressable>
      ) : null}
    </View>
  );

  return (
    <View style={styles.screen}>
      <View style={[styles.pinnedHeader, { paddingTop: Math.max(insets.top, 12) + 10 }]}>
        <View style={styles.topLine}>
          <Text style={styles.eyebrow}>THE PANDA CLUB</Text>
          <View style={styles.topActions}>
            <Pressable
              style={styles.iconButton}
              onPress={() => openPandaMap()}
              accessibilityRole="button"
              accessibilityLabel="Open Maps"
              testID="panda-me-open-maps"
            >
              <Ionicons name="map-outline" size={20} color={colors.green900} />
            </Pressable>
            <Pressable
              style={styles.iconButton}
              onPress={() => {
                setMessagesOpen(true);
                setActiveThread(null);
              }}
              accessibilityRole="button"
              accessibilityLabel="Open messages"
              testID="panda-me-open-messages"
            >
              <Ionicons name="chatbubble-ellipses-outline" size={21} color={colors.green900} />
              {unread ? <View style={styles.unreadDot} /> : null}
            </Pressable>
          </View>
        </View>
        <View style={styles.profileRow}>
          <ProfileAvatar
            size={62}
            active
            name={profile?.name || account?.name}
            imageUri={
              profile?.avatar
              || (localProfileAvatar && localProfileAvatar.uid === account?.uid
                ? localProfileAvatar.uri
                : null)
            }
          />
          <View style={styles.profileCopy}>
            <Text style={styles.pageTitle}>Panda Me</Text>
            <Text style={styles.profileName}>
              {profile?.name || account?.name || 'Your Panda profile'}
            </Text>
            <Text style={styles.handle}>
              {profile?.handle ? '@' + profile.handle : 'Your private social space'}
            </Text>
          </View>
          <Pressable onPress={() => setFriendOpen(true)} style={styles.addFriendButton}>
            <Ionicons name="person-add-outline" size={17} color={colors.ivory} />
            <Text style={styles.addFriendText}>Add</Text>
          </Pressable>
        </View>
      </View>
      <ScrollView
        ref={scrollRef}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingTop: 14, paddingBottom: 132 },
        ]}
        onLayout={(event) => {
          scrollViewportHeight.current = event.nativeEvent.layout.height;
          updateCirclePulseVisibility();
        }}
        onScroll={(event) => {
          scrollOffsetY.current = event.nativeEvent.contentOffset.y;
          updateCirclePulseVisibility();
        }}
        scrollEventThrottle={100}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
      >
        {permissionNotice ? (
          <View style={styles.permissionNotice}>
            <Ionicons name="lock-closed-outline" size={16} color={colors.goldDeep} />
            <Text style={styles.permissionNoticeText}>{permissionNotice}</Text>
            <Pressable
              accessibilityLabel="Dismiss Panda Me sync notice"
              onPress={() => setPermissionNotice('')}
              style={styles.permissionNoticeClose}
            >
              <Ionicons name="close" size={16} color={colors.green800} />
            </Pressable>
          </View>
        ) : null}
        {requests.length ? (
          <View style={styles.requestSection}>
            <SectionTitle eyebrow="YOUR CIRCLE" title="Friend requests" />
            <View style={styles.card}>
              {requests.map((request) => (
                <View key={request.id} style={styles.requestRow}>
                  <ProfileAvatar size={42} name={request.fromName} imageUri={request.fromAvatar} />
                  <View style={styles.friendCopy}>
                    <Text style={styles.friendName}>{request.fromName}</Text>
                    <Text style={styles.handle}>@{request.fromHandle}</Text>
                  </View>
                  <Pressable
                    style={styles.acceptButton}
                    testID={`friend-request-accept-${request.id}`}
                    accessibilityRole="button"
                    accessibilityLabel={`Accept friend request from ${request.fromName}`}
                    disabled={respondingRequestId !== null}
                    onPress={() => decideRequest(request, 'accepted')}
                  >
                    {respondingRequestId === request.id ? (
                      <ActivityIndicator size="small" color={colors.ivory} />
                    ) : (
                      <Text style={styles.acceptText}>Accept</Text>
                    )}
                  </Pressable>
                  <Pressable
                    testID={`friend-request-decline-${request.id}`}
                    accessibilityRole="button"
                    accessibilityLabel={`Decline friend request from ${request.fromName}`}
                    disabled={respondingRequestId !== null}
                    onPress={() => decideRequest(request, 'declined')}
                    style={[styles.declineButton, respondingRequestId !== null && styles.disabled]}
                  >
                    <Ionicons name="close" size={17} color={colors.mutedForeground} />
                  </Pressable>
                </View>
              ))}
            </View>
          </View>
        ) : null}

        <View
          style={styles.section}
          onLayout={(event) => {
            plansSectionY.current = event.nativeEvent.layout.y;
          }}
        >
          <SectionTitle eyebrow="YOUR PLANS" title="Tables & experiences" />
          <View style={styles.tableHero}>
            <View style={styles.tableHeroTop}>
              <View>
                <Text style={styles.tableHeroEyebrow}>GOOD THINGS AHEAD</Text>
                <Text style={styles.tableHeroTitle}>Make a plan together.</Text>
              </View>
              <Ionicons name="sparkles-outline" size={25} color={colors.honeySoft} />
            </View>
            <View style={styles.tableActions}>
              <Pressable style={styles.tablePrimary} onPress={() => openNewTable()}>
                <Ionicons name="add" size={18} color={colors.green950} />
                <Text style={styles.tablePrimaryText}>Plan a table</Text>
              </Pressable>
              <Pressable
                style={styles.tableSecondary}
                onPress={() => router.push('/bookings')}
                accessibilityRole="button"
                accessibilityLabel="View confirmed bookings"
                testID="panda-me-open-bookings"
              >
                <Text style={styles.tableSecondaryText}>Bookings</Text>
                <Ionicons name="arrow-forward" size={14} color={colors.ivory} />
              </Pressable>
            </View>
          </View>
          {upcomingTables.length ? (
            <PandaMePlanCards
              tables={upcomingTables}
              focusPlanId={requestedPlanId}
              accountUid={account?.uid}
              profile={profile}
              friends={friends}
              venuePhotosByPlaceId={venuePhotosByPlaceId}
              guestStatuses={guestStatuses}
              home={home}
              onOpenVenue={openTableVenue}
              onOpenMessages={openPlanMessages}
              onDirections={openPlanDirections}
              onUberThere={(table) => openUber({
                formattedAddress: table.venueAddress || [table.venueName, table.neighborhood].filter(Boolean).join(', '),
                lat: table.venueLat ?? undefined,
                lng: table.venueLng ?? undefined,
              })}
              onUberHome={openUber}
              onSetHome={goToHomeSettings}
              onEdit={editTable}
              onCancel={askCancelTable}
              onRespond={(bookingId, status) => {
                if (!account) return;
                void respondToPandaInvite(bookingId, account.uid, status).catch(() => {
                  Alert.alert('RSVP', 'Could not update your response just now.');
                });
              }}
            />
          ) : (
            <View style={styles.emptyPlan}>
              <Text style={styles.emptyTitle}>No shared plans yet</Text>
              <Text style={styles.emptyText}>
                Start one here, invite friends, and keep the details together.
              </Text>
            </View>
          )}
        </View>

        <View style={styles.section}>
          <SectionTitle
            eyebrow="PEOPLE YOU LIKE"
            title="Your circle"
            action="Add friends"
            onPress={() => setFriendOpen(true)}
          />
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.friendRail}
          >
            {friends.map((friend) => (
              <Pressable
                key={friend.uid}
                onPress={() => openDirectMessage(friend)}
                style={styles.friendBubble}
              >
                <ProfileAvatar size={54} name={friend.name} imageUri={friend.avatar} />
                <Text numberOfLines={1} style={styles.friendBubbleName}>
                  {friend.name.split(' ')[0]}
                </Text>
              </Pressable>
            ))}
            <Pressable onPress={() => setFriendOpen(true)} style={styles.addFriendBubble}>
              <View style={styles.addCircle}>
                <Ionicons name="add" size={24} color={colors.green800} />
              </View>
              <Text style={styles.friendBubbleName}>Find people</Text>
            </Pressable>
          </ScrollView>
        </View>

        <View
          style={styles.section}
          onLayout={(event) => {
            circlePulseSectionY.current = event.nativeEvent.layout.y;
            circlePulseSectionHeight.current = event.nativeEvent.layout.height;
            updateCirclePulseVisibility();
          }}
        >
          <SectionTitle eyebrow="CIRCLE PULSE" title="Lately in your circle" />
          {circlePulse.length ? (
            <View style={styles.pulseCard}>
              {circlePulse.slice(0, 5).map((item) => (
                (() => {
                  const photoUri = !failedCirclePulsePhotos[item.placeId]
                    ? (resolvePandaPhotoUri(
                      item.photoUri
                        || item.venue.photoUris?.[0]?.uri
                        || item.venue.primaryPhotoPath,
                    ) || circlePulsePhotos[item.placeId]?.uri)
                    : undefined;
                  const cuisine = venueTypeLabel(
                    item.venue.type || item.venue.feature || item.category,
                  );
                  const pulseArea = derivePandaMeArea(item.venue.fullAddress, item.neighborhood) || item.neighborhood;
                  const savedBy = circlePulseSavedByLabel(item.interactions);
                  return (
                    <Pressable
                      key={item.id}
                      testID={`circle-saved-${item.placeId}`}
                      accessibilityRole="button"
                      accessibilityLabel={`Open ${item.placeName}; ${cuisine}; ${savedBy}`}
                      onPress={() => router.push({
                        pathname: '/venue/[id]',
                        params: {
                          id: item.placeId,
                          venueData: JSON.stringify(item.venue),
                        },
                      })}
                      style={styles.pulseRow}
                    >
                      {photoUri ? (
                        <Image
                          source={{ uri: photoUri }}
                          cachePolicy="memory"
                          contentFit="cover"
                          transition={160}
                          recyclingKey={item.placeId}
                          onError={() => setFailedCirclePulsePhotos((current) => ({ ...current, [item.placeId]: true }))}
                          style={styles.pulsePhoto}
                        />
                      ) : (
                        <View style={[styles.pulsePhoto, styles.pulsePhotoFallback]}>
                          <Ionicons name="restaurant-outline" size={22} color={colors.green800} />
                        </View>
                      )}
                      <View style={styles.pulseCopy}>
                        <View style={styles.pulseBadgeRow}>
                          <View style={styles.pulseCuisineBadge}>
                            <Ionicons name="restaurant-outline" size={11} color={colors.green800} />
                            <Text style={styles.pulseCuisineText} numberOfLines={1}>{cuisine}</Text>
                          </View>
                          {pulseArea ? (
                            <Text style={styles.pulseLocation} numberOfLines={1}>
                              {pulseArea}
                            </Text>
                          ) : null}
                        </View>
                        <Text style={styles.pulsePlace} numberOfLines={1}>
                          {item.placeName}
                        </Text>
                        <View style={styles.pulsePeopleRow}>
                          <View style={styles.pulsePeopleStack}>
                            {item.interactions.slice(0, 3).map((person, index) => (
                              <View
                                key={person.uid}
                                style={[styles.pulseAvatar, index > 0 && styles.pulseAvatarOverlap]}
                              >
                                <ProfileAvatar
                                  size={23}
                                  name={person.name}
                                  imageUri={person.avatar}
                                />
                              </View>
                            ))}
                          </View>
                          <Text style={styles.pulseMeta} numberOfLines={1}>{savedBy}</Text>
                        </View>
                      </View>
                      <Ionicons name="arrow-forward" size={16} color={colors.green800} />
                    </Pressable>
                  );
                })()
              ))}
            </View>
          ) : (
            <View style={styles.emptyInline}>
              <Text style={styles.emptyText}>
                When friends save a place, you’ll see it here — just for your circle.
              </Text>
            </View>
          )}
        </View>

        <View style={styles.section}>
          <SectionTitle
            eyebrow="KEEP YOUR FAVOURITES CLOSE"
            title="My Favourites"
            action={favouriteVenues.length > 4 ? (showAllFavourites ? 'Show fewer' : 'See all') : undefined}
            onPress={() => setShowAllFavourites((current) => !current)}
          />
          {account && savedHydrated && savedSyncError ? (
            <Text accessibilityLiveRegion="polite" style={styles.homeSaveStatus}>{savedSyncError}</Text>
          ) : null}
          {savedHydrated && favouriteVenues.length ? (
            <View>
              {favouriteVenues
                .slice(0, showAllFavourites ? favouriteVenues.length : 4)
                .map((venue) => (
                  <View key={venue.id} style={styles.favouriteEntry}>
                    <SuggestionRow
                      venue={sanitizeFavouriteVenueForDisplay(venue)}
                      activitySurface="saved"
                      saved
                      onToggleSaved={() => toggleSaved(venue)}
                      onPlan={() => openNewTable(venue)}
                      onShare={() => {
                        setVenueToShare(venue);
                        setFriendOpen(true);
                      }}
                      onPress={() => router.push({
                        pathname: '/venue/[id]',
                        params: {
                          id: venue.id,
                          venueData: JSON.stringify({
                            ...venue,
                            activityContext: { surface: 'saved', placement: 'other' },
                          }),
                        },
                      })}
                    />
                  </View>
                ))}
              {failedSavedIds.length ? (
                <View style={styles.favoriteRefreshNotice}>
                  <Text style={styles.emptyText}>Some favourite details could not be refreshed.</Text>
                  <Pressable accessibilityRole="button" onPress={retrySavedDetails}>
                    <Text style={styles.textActionText}>Retry</Text>
                  </Pressable>
                </View>
              ) : loadingSavedDetails ? (
                <View style={styles.favoriteRefreshNotice}>
                  <ActivityIndicator color={colors.green700} />
                  <Text style={styles.emptyText}>Refreshing your favourites…</Text>
                </View>
              ) : null}
            </View>
          ) : (
            <View style={styles.emptyInline}>
              <Text style={styles.emptyText}>
                {!savedHydrated || loadingSavedDetails
                  ? 'Loading your favourites…'
                  : savedIds.length
                    ? 'Your saved venues are here, but their details could not be refreshed yet.'
                    : 'Save a place you love and it will appear here.'}
              </Text>
              {savedIds.length && failedSavedIds.length ? (
                <Pressable accessibilityRole="button" onPress={retrySavedDetails}>
                  <Text style={styles.textActionText}>Retry</Text>
                </Pressable>
              ) : !savedIds.length ? (
                <Pressable onPress={() => openPandaMap()}>
                  <Text style={styles.textActionText}>Explore places to save</Text>
                </Pressable>
              ) : null}
            </View>
          )}
        </View>

        <View style={styles.section}>
          <SectionTitle eyebrow="A LITTLE EXTRA" title="Panda perks" />
          <View style={styles.promoCard}>
            {promotions.length ? (
              promotions.slice(0, 3).map((promo) => (
                <View key={promo.id} style={styles.promoRow}>
                  <View style={styles.promoMark}>
                    <Ionicons name="gift-outline" size={18} color={colors.goldDeep} />
                  </View>
                  <View style={styles.friendCopy}>
                    <Text style={styles.promoTitle}>{promo.title}</Text>
                    <Text style={styles.promoDescription}>
                      {promo.description || promo.venueName || 'A Panda offer for you.'}
                    </Text>
                  </View>
                </View>
              ))
            ) : (
              <>
                <View style={styles.promoMark}>
                  <Ionicons name="gift-outline" size={20} color={colors.goldDeep} />
                </View>
                <View style={styles.friendCopy}>
                  <Text style={styles.promoTitle}>Good things, when they arrive.</Text>
                  <Text style={styles.promoDescription}>
                    Panda offers will show here. Nothing is being sent to you until it is live.
                  </Text>
                </View>
              </>
            )}
          </View>
        </View>
        <Text style={styles.footerNote}>
          Your map, location and directions still work as before — now they’re part of Panda Me.
        </Text>
      </ScrollView>

      <Modal
        visible={friendOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setFriendOpen(false)}
      >
        <View style={styles.modalScrim}>
          <KeyboardAvoidingView
            behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
            style={styles.sheetWrap}
          >
            <View style={[styles.sheet, styles.tallSheet]}>
              <View style={styles.sheetHandle} />
              <View style={styles.sheetTitleRow}>
                <View>
                  <Text style={styles.sheetEyebrow}>YOUR PEOPLE</Text>
                  <Text style={styles.sheetTitle}>
                    {venueToShare ? 'Share a favourite' : 'Find your circle'}
                  </Text>
                </View>
                <Pressable
                  onPress={() => {
                    setFriendOpen(false);
                    setVenueToShare(null);
                  }}
                  style={styles.closeButton}
                >
                  <Ionicons name="close" size={20} color={colors.green900} />
                </Pressable>
              </View>
              <View style={styles.searchRow}>
                <TextInput
                  value={searchInput}
                  onChangeText={setSearchInput}
                  placeholder="Name or @handle"
                  placeholderTextColor={colors.mutedForeground}
                  style={[styles.input, styles.searchInput]}
                  autoCapitalize="none"
                  returnKeyType="search"
                  blurOnSubmit
                  onSubmitEditing={() => {
                    Keyboard.dismiss();
                    void searchFriends();
                  }}
                />
                <Pressable onPress={searchFriends} style={styles.searchButton}>
                  {searchingFriends ? (
                    <ActivityIndicator color={colors.ivory} />
                  ) : (
                    <Ionicons name="search" size={19} color={colors.ivory} />
                  )}
                </Pressable>
              </View>
              <ScrollView style={styles.sheetList} keyboardShouldPersistTaps="handled">
                {friendResults.map((person) => (
                  <View key={person.uid} style={styles.requestRow}>
                    <ProfileAvatar size={42} name={person.name} imageUri={person.avatar} />
                    <View style={styles.friendCopy}>
                      <Text style={styles.friendName}>{person.name}</Text>
                      <Text style={styles.handle}>@{person.handle}</Text>
                    </View>
                    {friends.some((friend) => friend.uid === person.uid) ? (
                      <Pressable onPress={() => openDirectMessage(friends.find((friend) => friend.uid === person.uid)!)} style={styles.messageFriendButton}>
                        <Text style={styles.messageFriendText}>Message</Text>
                      </Pressable>
                    ) : outgoingRequests.some((request) => request.toUid === person.uid) ? (
                      <View style={[styles.acceptButton, styles.disabled]}>
                        <Text style={styles.acceptText}>Pending</Text>
                      </View>
                    ) : requests.some((request) => request.fromUid === person.uid) ? (
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => decideRequest(requests.find((request) => request.fromUid === person.uid)!, 'accepted')}
                        style={styles.acceptButton}
                      >
                        <Text style={styles.acceptText}>Accept</Text>
                      </Pressable>
                    ) : (
                      <Pressable onPress={() => sendRequest(person)} style={styles.acceptButton}>
                        <Text style={styles.acceptText}>Add</Text>
                      </Pressable>
                    )}
                  </View>
                ))}
                {friendResults.length === 0 ? (
                  <Text style={styles.sheetHint}>
                    Search Panda by name or handle. Accepting a request creates a private connection
                    between you.
                  </Text>
                ) : null}
                <Text style={styles.sheetEyebrow}>YOUR FRIENDS</Text>
                {friends.map((friend) => (
                  <View key={friend.uid} style={styles.requestRow}>
                    <ProfileAvatar size={40} name={friend.name} imageUri={friend.avatar} />
                    <View style={styles.friendCopy}>
                      <Text style={styles.friendName}>{friend.name}</Text>
                      <Text style={styles.handle}>@{friend.handle}</Text>
                    </View>
                    <Pressable
                      onPress={() => openDirectMessage(friend)}
                      style={styles.messageFriendButton}
                    >
                      <Ionicons name="chatbubble-outline" size={16} color={colors.green900} />
                      <Text style={styles.messageFriendText}>
                        {venueToShare ? 'Share' : 'Message'}
                      </Text>
                    </Pressable>
                    <Pressable
                      testID={`remove-friend-${friend.uid}`}
                      accessibilityRole="button"
                      accessibilityLabel={`Remove ${friend.name} from your circle`}
                      disabled={removingFriendUid !== null}
                      onPress={() => confirmRemoveFriend(friend)}
                      style={[
                        styles.removeFriendButton,
                        removingFriendUid === friend.uid && styles.disabled,
                      ]}
                    >
                      {removingFriendUid === friend.uid ? (
                        <ActivityIndicator size="small" color={colors.mutedForeground} />
                      ) : (
                        <Ionicons name="person-remove-outline" size={17} color={colors.mutedForeground} />
                      )}
                    </Pressable>
                  </View>
                ))}
                {venueToShare ? (
                  <Pressable
                    testID="share-outside-panda"
                    accessibilityRole="button"
                    onPress={() => void shareVenueOutsidePanda()}
                    style={[styles.messageFriendButton, { alignSelf: 'flex-start', marginHorizontal: 4, marginVertical: 12, paddingHorizontal: 12 }]}
                  >
                    <Ionicons name="share-outline" size={16} color={colors.green900} />
                    <Text style={styles.messageFriendText}>Share outside Panda</Text>
                  </Pressable>
                ) : null}
              </ScrollView>
            </View>
          </KeyboardAvoidingView>
        </View>
      </Modal>

      <Modal
        visible={tableOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setTableOpen(false)}
      >
        <View style={[styles.modalScrim, { paddingTop: Math.max(insets.top, 8) }]}>
          <KeyboardAvoidingView
            behavior="padding"
            keyboardVerticalOffset={0}
            enabled={Platform.OS === 'ios'}
            style={[styles.sheetWrap, { height: tableSheetHeight, maxHeight: tableSheetHeight }]}
          >
            <View
              style={[
                styles.sheet,
                styles.tallSheet,
                styles.tableSheet,
                {
                  height: '100%',
                  borderColor: colors.goldLine,
                  borderTopWidth: 1,
                  paddingBottom: Math.max(insets.bottom, 12),
                  paddingHorizontal: sheetHorizontalPadding,
                },
              ]}
            >
              <View style={[styles.sheetHandle, { backgroundColor: colors.gold }]} />
              <View style={styles.sheetTitleRow}>
                <View style={styles.tableHeaderCopy}>
                  <Text style={[styles.sheetEyebrow, { color: colors.goldDeep }]}>MAKE A PLAN</Text>
                  <Text style={styles.sheetTitle}>
                    {editingTable ? 'Edit your plan' : 'Plan a table'}
                  </Text>
                  <Text style={styles.sheetBody}>
                    This creates a shared Panda plan and invites friends; it does not reserve the
                    venue.
                  </Text>
                </View>
                <Pressable onPress={() => setTableOpen(false)} style={styles.closeButton}>
                  <Ionicons name="close" size={20} color={colors.green900} />
                </Pressable>
              </View>
              <KeyboardAwareScrollViewCompat
                style={styles.formScroll}
                contentContainerStyle={styles.formScrollContent}
                bottomOffset={28}
                keyboardShouldPersistTaps="handled"
                keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
                showsVerticalScrollIndicator
              >
                <Text style={[styles.inputLabel, { color: colors.goldDeep }]}>OCCASION TITLE (OPTIONAL)</Text>
                <TextInput
                  value={occasionTitle}
                  onChangeText={setOccasionTitle}
                  placeholder="Birthday, anniversary, celebration"
                  placeholderTextColor={colors.mutedForeground}
                  style={styles.input}
                  maxLength={80}
                  accessibilityLabel="Optional occasion title"
                  returnKeyType="next"
                />
                <Text style={[styles.inputLabel, { color: colors.goldDeep }]}>VENUE</Text>
                <PandaMeVenueSearch
                  value={venueName}
                  area={venueNeighborhood}
                  location={coordinates}
                  selectedVenue={selectedVenue}
                  inputRef={venueInputRef}
                  savedIds={savedIds}
                  onChangeText={(value) => {
                    venueNameRef.current = value;
                    setVenueName(value);
                    if (selectedVenue && value.trim() !== selectedVenue.name) {
                      setSelectedVenue(null);
                      setVenueAddress('');
                    }
                    if (tableValidationError) setTableValidationError('');
                  }}
                  onSelect={(venue) => {
                    venueNameRef.current = venue.name;
                    setVenueName(venue.name);
                    setSelectedVenue(venue);
                    setVenueAddress(venue.fullAddress);
                    const derivedArea = derivePandaMeArea(venue.fullAddress, venue.neighborhood);
                    if (derivedArea) setVenueNeighborhood(derivedArea);
                    if (tableValidationError) setTableValidationError('');
                  }}
                  onToggleSaved={toggleSaved}
                  onShareVenue={(venue) => { setVenueToShare(venue); setFriendOpen(true); }}
                >
                  <Text style={[styles.inputLabel, { color: colors.goldDeep }]}>AREA</Text>
                  <View style={styles.areaInputRow}>
                    <TextInput
                      value={venueNeighborhood}
                      onChangeText={setVenueNeighborhood}
                      placeholder="Auto-fills from venue, or type any London area"
                      placeholderTextColor={colors.mutedForeground}
                      style={[styles.input, styles.areaInput]}
                    />
                    {venueNeighborhood ? (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="Clear area"
                        onPress={() => setVenueNeighborhood('')}
                        style={styles.clearAreaButton}
                      >
                        <Ionicons name="close-circle" size={18} color={colors.mutedForeground} />
                      </Pressable>
                    ) : null}
                  </View>
                </PandaMeVenueSearch>
                <Text style={[styles.inputLabel, { color: colors.goldDeep }]}>ADDRESS (OPTIONAL, FOR DIRECTIONS)</Text>
                <TextInput
                  value={venueAddress}
                  onChangeText={setVenueAddress}
                  placeholder="Street address"
                  placeholderTextColor={colors.mutedForeground}
                  style={styles.input}
                />
                <Text style={[styles.inputLabel, { color: colors.goldDeep }]}>DATE AND TIME</Text>
                <View style={styles.dateTimeRow}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Choose plan date"
                    onPress={() => setDatePickerMode('date')}
                    style={styles.dateTimeChoice}
                  >
                    <Ionicons name="calendar-outline" size={18} color={colors.green800} />
                    <View>
                      <Text style={styles.dateTimeLabel}>DATE</Text>
                      <Text style={styles.dateTimeValue}>
                        {new Date(tableDate).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}
                      </Text>
                    </View>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Choose plan time"
                    onPress={() => setDatePickerMode('time')}
                    style={styles.dateTimeChoice}
                  >
                    <Ionicons name="time-outline" size={18} color={colors.green800} />
                    <View>
                      <Text style={styles.dateTimeLabel}>TIME</Text>
                      <Text style={styles.dateTimeValue}>
                        {new Date(tableDate).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}
                      </Text>
                    </View>
                  </Pressable>
                </View>
                {datePickerMode ? (
                  <DateTimePicker
                    value={Number.isNaN(new Date(tableDate).getTime()) ? new Date() : new Date(tableDate)}
                    mode={datePickerMode}
                    display={Platform.OS === 'ios' ? 'spinner' : 'default'}
                    minimumDate={datePickerMode === 'date' ? new Date() : undefined}
                    onChange={(event, selectedDate) => {
                      if (event.type === 'dismissed' || !selectedDate) {
                        setDatePickerMode(null);
                        return;
                      }
                      const next = new Date(tableDate);
                      if (datePickerMode === 'date') {
                        next.setFullYear(selectedDate.getFullYear(), selectedDate.getMonth(), selectedDate.getDate());
                      } else {
                        next.setHours(selectedDate.getHours(), selectedDate.getMinutes(), 0, 0);
                      }
                      setTableDate(asLocalDateInput(next));
                      setDatePickerMode(null);
                    }}
                  />
                ) : null}
                <Text style={[styles.inputLabel, { color: colors.goldDeep }]}>PARTY SIZE</Text>
                <View style={styles.partySizeRail}>
                  {['2', '3', '4', '6', '8', '10', '12'].map((size) => (
                    <Pressable
                      key={size}
                      accessibilityRole="button"
                      accessibilityState={{ selected: partySize === size }}
                      onPress={() => setPartySize(size)}
                      style={[styles.partySizeChoice, partySize === size && styles.partySizeChoiceSelected, partySize === size && { backgroundColor: colors.honey, borderColor: colors.goldLine }]}
                    >
                      <Text style={[styles.partySizeText, partySize === size && styles.partySizeTextSelected, partySize === size && { color: colors.green950 }]}>{size}</Text>
                    </Pressable>
                  ))}
                </View>
                <Text style={[styles.inputLabel, { color: colors.goldDeep }]}>INVITE FRIENDS</Text>
                <Text style={styles.planMeta}>
                  Choose up to {Math.min(9, Math.max(1, Math.floor(Number(partySize) || 4) - 1))}{' '}
                  friends. Existing guests stay on the plan; new guests receive an invitation.
                </Text>
                <View style={styles.guestChips}>
                  {friends.map((friend) => {
                    const selected = selectedGuests.some((item) => item.uid === friend.uid);
                    const alreadyInvited = Boolean(editingTable?.guestUids.includes(friend.uid));
                    return (
                      <Pressable
                        key={friend.uid}
                        accessibilityRole="button"
                        accessibilityLabel={alreadyInvited
                          ? `${friend.name} is already invited`
                          : `${selected ? 'Remove' : 'Invite'} ${friend.name}`}
                        accessibilityState={{ selected }}
                        disabled={alreadyInvited}
                        onPress={() =>
                          setSelectedGuests((current) =>
                            selected
                              ? current.filter((item) => item.uid !== friend.uid)
                              : current.length <
                                  Math.min(9, Math.max(1, Math.floor(Number(partySize) || 4) - 1))
                                ? [...current, friend]
                                : current,
                          )
                        }
                        style={[
                          styles.guestChip,
                          selected && styles.guestChipSelected,
                          alreadyInvited && styles.guestChipExisting,
                        ]}
                      >
                        <ProfileAvatar size={22} name={friend.name} imageUri={friend.avatar} />
                        <Text
                          style={[styles.guestChipText, selected && styles.guestChipTextSelected]}
                          numberOfLines={1}
                        >
                          {friend.name}
                        </Text>
                      </Pressable>
                    );
                  })}
                  {!friends.length ? (
                    <Pressable
                      onPress={() => {
                        setTableOpen(false);
                        setFriendOpen(true);
                      }}
                    >
                      <Text style={styles.textActionText}>Add friends first</Text>
                    </Pressable>
                  ) : null}
                </View>
                <TextInput
                  testID="plan-group-note-input"
                  value={tableNotes}
                  onChangeText={setTableNotes}
                  placeholder="A note for the group (optional)"
                  placeholderTextColor={colors.mutedForeground}
                  style={[styles.input, styles.notesInput, { backgroundColor: colors.honeySoft, borderColor: colors.goldLine }]}
                  multiline
                />
              </KeyboardAwareScrollViewCompat>
              {tableValidationError ? (
                <Text accessibilityLiveRegion="polite" style={styles.formError}>{tableValidationError}</Text>
              ) : null}
              <Pressable
                disabled={creatingTable}
                onPress={submitTable}
                style={[styles.sheetPrimary, creatingTable && styles.disabled]}
              >
                {creatingTable ? (
                  <ActivityIndicator color={colors.green950} />
                ) : (
                  <Text style={styles.sheetPrimaryText}>
                    {editingTable ? 'Save changes' : 'Create plan and invite'}
                  </Text>
                )}
              </Pressable>
              {editingTable ? (
                <Pressable
                  onPress={() => {
                    setTableOpen(false);
                    setEditingTable(null);
                  }}
                  style={styles.sheetCancel}
                >
                  <Text style={styles.sheetCancelText}>Discard changes</Text>
                </Pressable>
              ) : null}
              <Pressable
                onPress={() => {
                  setTableOpen(false);
                  openPandaMap();
                }}
                style={styles.sheetCancel}
              >
                <Text style={styles.sheetCancelText}>Explore nearby on map instead</Text>
              </Pressable>
            </View>
          </KeyboardAvoidingView>
        </View>
      </Modal>

      <PandaMessagesSheet
        visible={messagesOpen}
        accountUid={account?.uid}
        senderProfiles={messageSenderProfiles}
        activeThread={activeThread}
        threads={threads}
        hiddenThreads={hiddenThreads}
        messages={messages}
        messageStatus={messageStatus}
        onRetryMessages={() => setMessageRetry(n => n + 1)}
        tables={tables}
        shareableVenues={favouriteVenues}
        guestStatuses={guestStatuses}
        selectionMode={messageSelectionMode}
        selectedMessageIds={selectedMessageIds}
        messageInput={messageInput}
        sendingMessage={sendingMessage}
        onClose={() => {
          setMessagesOpen(false);
          setActiveThread(null);
          setSelectedMessageIds([]);
          setMessageSelectionMode(false);
        }}
        onBackToInbox={() => {
          setActiveThread(null);
          setSelectedMessageIds([]);
          setMessageSelectionMode(false);
        }}
        onOpenThread={(thread) => {
          setActiveThread(thread);
          setSelectedMessageIds([]);
          setMessageSelectionMode(false);
        }}
        onHideThread={hideConversation}
        onSetSelectionMode={(selected) => {
          setMessageSelectionMode(selected);
          if (!selected) setSelectedMessageIds([]);
        }}
        onToggleMessageSelection={toggleMessageSelection}
        onDeleteSelected={deleteSelectedMessages}
        onClearConversation={clearActiveConversation}
        onChangeMessage={setMessageInput}
        onSendMessage={() => {
          void submitMessage();
        }}
        onShareVenue={(venue) => {
          void shareVenueInConversation(venue);
        }}
        onPlanTable={planTableInConversation}
        onOpenVenue={openSharedVenue}
        onOpenDirections={openPlanDirections}
        onReact={(messageId, emoji) => {
          if (!account || !activeThread) return;
          void togglePandaMessageReaction(activeThread.id, messageId, account.uid, emoji).catch((error) => {
            reportPandaMeError(
              error instanceof Error ? error : new Error('Could not add that reaction.'),
              'message reaction',
            );
          });
        }}
        onRespondToInvite={(bookingId, status) => {
          if (!account) return;
          void respondToPandaInvite(bookingId, account.uid, status).catch(() => {
            Alert.alert('RSVP', 'Could not update your response just now.');
          });
        }}
        onOpenBookings={() => {
          setMessagesOpen(false);
          setActiveThread(null);
          scrollToPlans();
        }}
        onOpenBookingsHistory={() => {
          setMessagesOpen(false);
          setActiveThread(null);
          router.push('/bookings');
        }}
      />
    </View>
  );
}

function createStyles(c: ReturnType<typeof useColors>) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: c.background },
    pinnedHeader: {
      flexShrink: 0,
      gap: 8,
      paddingHorizontal: 18,
      paddingBottom: 10,
      borderBottomColor: c.border,
      borderBottomWidth: StyleSheet.hairlineWidth,
      backgroundColor: c.background,
    },
    scrollContent: { paddingHorizontal: 18, gap: 20 },
    topLine: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between' },
    topActions: { alignItems: 'center', flexDirection: 'row', gap: 8 },
    eyebrow: {
      color: c.green800,
      fontFamily: 'Inter_700Bold',
      fontSize: 10,
      letterSpacing: 1.5,
      textTransform: 'uppercase',
    },
    iconButton: {
      alignItems: 'center',
      backgroundColor: c.card,
      borderColor: c.border,
      borderRadius: 18,
      borderWidth: 1,
      height: 38,
      justifyContent: 'center',
      width: 38,
    },
    unreadDot: {
      backgroundColor: c.honey,
      borderColor: c.card,
      borderRadius: 5,
      borderWidth: 1,
      height: 10,
      position: 'absolute',
      right: 1,
      top: 1,
      width: 10,
    },
    profileRow: { alignItems: 'center', flexDirection: 'row', gap: 12 },
    profileCopy: { flex: 1 },
    pageTitle: { color: c.green950, fontFamily: 'Georgia', fontSize: 29, letterSpacing: -0.8 },
    profileName: {
      color: c.foreground,
      fontFamily: 'Inter_600SemiBold',
      fontSize: 14,
      marginTop: 2,
    },
    handle: { color: c.mutedForeground, fontFamily: 'Inter_500Medium', fontSize: 12, marginTop: 2 },
    addFriendButton: {
      alignItems: 'center',
      backgroundColor: c.green800,
      borderRadius: 16,
      flexDirection: 'row',
      gap: 6,
      paddingHorizontal: 12,
      paddingVertical: 10,
    },
    addFriendText: { color: c.ivory, fontFamily: 'Inter_600SemiBold', fontSize: 12 },
    homeSaveStatus: {
      color: c.green700,
      fontFamily: 'Inter_500Medium',
      fontSize: 10,
      lineHeight: 15,
      marginTop: -12,
      paddingHorizontal: 4,
    },
    permissionNotice: {
      alignItems: 'center',
      backgroundColor: c.honeySoft,
      borderColor: c.goldLine,
      borderRadius: 14,
      borderWidth: 1,
      flexDirection: 'row',
      gap: 9,
      paddingHorizontal: 12,
      paddingVertical: 10,
    },
    permissionNoticeText: {
      color: c.green900,
      flex: 1,
      fontFamily: 'Inter_500Medium',
      fontSize: 10,
      lineHeight: 15,
    },
    permissionNoticeClose: { alignItems: 'center', height: 28, justifyContent: 'center', width: 26 },
    discoveryRow: {
      alignItems: 'center',
      backgroundColor: c.card,
      borderColor: c.border,
      borderRadius: 19,
      borderWidth: 1,
      flexDirection: 'row',
      gap: 12,
      paddingHorizontal: 13,
      paddingVertical: 12,
    },
    discoveryRowPressed: { opacity: 0.82, transform: [{ scale: 0.99 }] },
    discoveryIcon: {
      alignItems: 'center',
      backgroundColor: c.secondary,
      borderRadius: 14,
      height: 42,
      justifyContent: 'center',
      width: 42,
    },
    discoveryCopy: { flex: 1, gap: 3 },
    discoveryEyebrow: { color: c.goldDeep, fontFamily: 'Inter_700Bold', fontSize: 8, letterSpacing: 1.1 },
    discoveryTitle: { color: c.green950, fontFamily: 'Inter_700Bold', fontSize: 13 },
    discoverySubtitle: { color: c.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 10 },
    mapCard: {
      backgroundColor: c.green950,
      borderRadius: 22,
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 12,
      overflow: 'hidden',
      padding: 16,
    },
    mapOrb: {
      alignItems: 'center',
      backgroundColor: c.green700,
      borderRadius: 15,
      height: 45,
      justifyContent: 'center',
      width: 45,
    },
    mapCopy: { flex: 1, minWidth: 175 },
    mapEyebrow: { color: c.mint300, fontFamily: 'Inter_700Bold', fontSize: 9, letterSpacing: 1.3 },
    mapTitle: { color: c.ivory, fontFamily: 'Georgia', fontSize: 20, marginTop: 3 },
    mapSubtitle: {
      color: '#D2E8D8',
      fontFamily: 'Inter_400Regular',
      fontSize: 11,
      lineHeight: 16,
      marginTop: 4,
    },
    mapButton: {
      alignItems: 'center',
      backgroundColor: c.honey,
      borderRadius: 14,
      flexDirection: 'row',
      gap: 8,
      justifyContent: 'center',
      marginLeft: 57,
      paddingHorizontal: 14,
      paddingVertical: 11,
    },
    mapButtonText: { color: c.green950, fontFamily: 'Inter_700Bold', fontSize: 12 },
    section: { gap: 12 },
    requestSection: { gap: 10 },
    sectionTitleRow: {
      alignItems: 'flex-end',
      flexDirection: 'row',
      justifyContent: 'space-between',
    },
    sectionTitle: {
      color: c.foreground,
      fontFamily: 'Georgia',
      fontSize: 24,
      letterSpacing: -0.5,
      marginTop: 3,
    },
    textAction: { alignItems: 'center', flexDirection: 'row', gap: 5, paddingBottom: 4 },
    textActionText: { color: c.green800, fontFamily: 'Inter_600SemiBold', fontSize: 12 },
    tableHero: { backgroundColor: c.green900, borderRadius: 23, padding: 17 },
    tableHeroTop: {
      alignItems: 'flex-start',
      flexDirection: 'row',
      justifyContent: 'space-between',
    },
    tableHeroEyebrow: {
      color: c.mint300,
      fontFamily: 'Inter_700Bold',
      fontSize: 9,
      letterSpacing: 1.5,
    },
    tableHeroTitle: { color: c.ivory, fontFamily: 'Georgia', fontSize: 22, marginTop: 5 },
    tableActions: { flexDirection: 'row', gap: 9, marginTop: 16 },
    tablePrimary: {
      alignItems: 'center',
      backgroundColor: c.honey,
      borderRadius: 14,
      flexDirection: 'row',
      gap: 5,
      paddingHorizontal: 13,
      paddingVertical: 11,
    },
    tablePrimaryText: { color: c.green950, fontFamily: 'Inter_700Bold', fontSize: 12 },
    tableSecondary: {
      alignItems: 'center',
      borderColor: '#5F8D78',
      borderRadius: 14,
      borderWidth: 1,
      flexDirection: 'row',
      gap: 6,
      paddingHorizontal: 13,
      paddingVertical: 11,
    },
    tableSecondaryText: { color: c.ivory, fontFamily: 'Inter_600SemiBold', fontSize: 12 },
    emptyPlan: {
      backgroundColor: c.card,
      borderColor: c.border,
      borderRadius: 17,
      borderWidth: 1,
      padding: 16,
    },
    emptyTitle: { color: c.foreground, fontFamily: 'Inter_600SemiBold', fontSize: 14 },
    emptyText: {
      color: c.mutedForeground,
      fontFamily: 'Inter_400Regular',
      fontSize: 12,
      lineHeight: 18,
      marginTop: 5,
    },
    planCard: {
      backgroundColor: c.card,
      borderColor: c.border,
      borderRadius: 18,
      borderWidth: 1,
      gap: 12,
      padding: 14,
    },
    planHeader: { alignItems: 'center', flexDirection: 'row', gap: 10 },
    planIcon: {
      alignItems: 'center',
      backgroundColor: c.secondary,
      borderRadius: 13,
      height: 40,
      justifyContent: 'center',
      width: 40,
    },
    planCopy: { flex: 1 },
    planVenue: { color: c.foreground, fontFamily: 'Inter_700Bold', fontSize: 14 },
    planMeta: {
      color: c.mutedForeground,
      fontFamily: 'Inter_500Medium',
      fontSize: 11,
      marginTop: 3,
    },
    planParty: { color: c.green800, fontFamily: 'Inter_600SemiBold', fontSize: 10, marginTop: 3 },
    planButtons: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
    rsvpButton: {
      backgroundColor: c.green800,
      borderRadius: 12,
      paddingHorizontal: 12,
      paddingVertical: 9,
    },
    rsvpText: { color: c.ivory, fontFamily: 'Inter_600SemiBold', fontSize: 11 },
    rsvpStatus: {
      color: c.green800,
      fontFamily: 'Inter_600SemiBold',
      fontSize: 11,
      paddingHorizontal: 8,
      paddingVertical: 8,
    },
    declinedStatus: {
      color: c.mutedForeground,
      fontFamily: 'Inter_500Medium',
      fontSize: 11,
      paddingHorizontal: 8,
      paddingVertical: 8,
    },
    outlineButton: {
      borderColor: c.border,
      borderRadius: 12,
      borderWidth: 1,
      paddingHorizontal: 10,
      paddingVertical: 9,
    },
    outlineText: { color: c.foreground, fontFamily: 'Inter_500Medium', fontSize: 11 },
    uberButton: {
      alignItems: 'center',
      backgroundColor: c.secondary,
      borderRadius: 12,
      flexDirection: 'row',
      gap: 5,
      paddingHorizontal: 10,
      paddingVertical: 9,
    },
    uberText: { color: c.green900, fontFamily: 'Inter_600SemiBold', fontSize: 11 },
    uberHome: { justifyContent: 'center', paddingHorizontal: 6 },
    uberHomeText: { color: c.goldDeep, fontFamily: 'Inter_600SemiBold', fontSize: 11 },
    cancelText: { color: c.destructive, fontFamily: 'Inter_600SemiBold', fontSize: 11 },
    friendRail: { gap: 16, paddingVertical: 3 },
    friendBubble: { alignItems: 'center', width: 72 },
    friendBubbleName: {
      color: c.foreground,
      fontFamily: 'Inter_600SemiBold',
      fontSize: 11,
      marginTop: 6,
      maxWidth: 72,
    },
    friendBubbleHandle: {
      color: c.mutedForeground,
      fontFamily: 'Inter_400Regular',
      fontSize: 9,
      marginTop: 2,
      maxWidth: 72,
    },
    addFriendBubble: { alignItems: 'center', width: 74 },
    addCircle: {
      alignItems: 'center',
      backgroundColor: c.card,
      borderColor: c.border,
      borderRadius: 27,
      borderStyle: 'dashed',
      borderWidth: 1,
      height: 54,
      justifyContent: 'center',
      width: 54,
    },
    pulseCard: {
      backgroundColor: c.secondary,
      borderColor: c.border,
      borderRadius: 20,
      borderWidth: 1,
      gap: 8,
      padding: 8,
    },
    pulseRow: {
      alignItems: 'center',
      backgroundColor: c.card,
      borderColor: c.border,
      borderRadius: 15,
      borderWidth: 1,
      flexDirection: 'row',
      gap: 10,
      minHeight: 92,
      padding: 8,
    },
    pulsePhoto: { borderRadius: 10, height: 68, width: 68 },
    pulsePhotoFallback: { alignItems: 'center', backgroundColor: c.honeySoft, justifyContent: 'center' },
    pulseCopy: { flex: 1, gap: 5 },
    pulseBadgeRow: { alignItems: 'center', flexDirection: 'row', gap: 6 },
    pulseCuisineBadge: {
      alignItems: 'center',
      backgroundColor: c.honeySoft,
      borderRadius: 999,
      flexDirection: 'row',
      gap: 4,
      maxWidth: '75%',
      paddingHorizontal: 7,
      paddingVertical: 4,
    },
    pulseCuisineText: { color: c.green800, flexShrink: 1, fontFamily: 'Inter_700Bold', fontSize: 8 },
    pulseLocation: { color: c.mutedForeground, flex: 1, fontFamily: 'Inter_500Medium', fontSize: 9 },
    pulsePlace: { color: c.foreground, fontFamily: 'Inter_700Bold', fontSize: 12 },
    pulsePeopleRow: { alignItems: 'center', flexDirection: 'row', gap: 5 },
    pulsePeopleStack: { alignItems: 'center', flexDirection: 'row' },
    pulseAvatar: { borderColor: c.card, borderRadius: 13, borderWidth: 1.5, height: 26, width: 26 },
    pulseAvatarOverlap: { marginLeft: -8 },
    pulseMeta: {
      color: c.mutedForeground,
      fontFamily: 'Inter_400Regular',
      flex: 1,
      fontSize: 9,
    },
    savedRail: { gap: 12, paddingRight: 4 },
    savedCard: {
      backgroundColor: c.card,
      borderColor: c.border,
      borderRadius: 20,
      borderWidth: 1,
      overflow: 'hidden',
      paddingBottom: 11,
      width: 224,
    },
    savedMedia: { height: 138, overflow: 'hidden', position: 'relative', width: '100%' },
    savedPhoto: { height: 138, width: '100%' },
    savedCategoryPill: {
      backgroundColor: 'rgba(255, 250, 238, 0.95)',
      borderRadius: 12,
      left: 10,
      paddingHorizontal: 9,
      paddingVertical: 6,
      position: 'absolute',
      top: 10,
    },
    savedCategoryText: { color: c.green900, fontFamily: 'Inter_700Bold', fontSize: 8, letterSpacing: 0.9 },
    savedOpenOverlay: {
      alignItems: 'center',
      backgroundColor: 'rgba(4, 28, 20, 0.62)',
      bottom: 0,
      flexDirection: 'row',
      justifyContent: 'space-between',
      left: 0,
      paddingHorizontal: 12,
      paddingVertical: 9,
      position: 'absolute',
      right: 0,
    },
    savedOpenText: { color: c.ivory, fontFamily: 'Inter_700Bold', fontSize: 9, letterSpacing: 1 },
    savedPhotoFallback: {
      alignItems: 'center',
      backgroundColor: c.secondary,
      justifyContent: 'center',
    },
    savedName: {
      color: c.foreground,
      fontFamily: 'Inter_700Bold',
      fontSize: 14,
      marginHorizontal: 12,
      marginTop: 9,
    },
    savedMeta: {
      color: c.mutedForeground,
      fontFamily: 'Inter_400Regular',
      fontSize: 10,
      marginHorizontal: 12,
      marginTop: 3,
    },
    savedActions: {
      flexDirection: 'row',
      gap: 7,
      marginHorizontal: 10,
      marginTop: 9,
    },
    favouriteEntry: { marginBottom: 13 },
    favoriteRefreshNotice: {
      alignItems: 'center',
      flexDirection: 'row',
      gap: 9,
      justifyContent: 'center',
      paddingHorizontal: 8,
      paddingVertical: 8,
    },
    savedPlanButton: {
      alignItems: 'center',
      backgroundColor: c.honey,
      borderRadius: 10,
      flex: 1,
      flexDirection: 'row',
      gap: 5,
      height: 34,
      justifyContent: 'center',
    },
    savedPlanText: { color: c.green950, fontFamily: 'Inter_700Bold', fontSize: 10 },
    shareButton: {
      alignItems: 'center',
      backgroundColor: c.secondary,
      borderRadius: 10,
      flex: 1,
      flexDirection: 'row',
      gap: 5,
      height: 34,
      justifyContent: 'center',
    },
    shareText: { color: c.green900, fontFamily: 'Inter_600SemiBold', fontSize: 10 },
    emptyInline: {
      alignItems: 'center',
      backgroundColor: c.card,
      borderColor: c.border,
      borderRadius: 17,
      borderWidth: 1,
      gap: 8,
      padding: 16,
    },
    promoCard: {
      alignItems: 'center',
      backgroundColor: c.honeySoft,
      borderColor: c.goldLine,
      borderRadius: 17,
      borderWidth: 1,
      flexDirection: 'row',
      gap: 11,
      padding: 14,
    },
    promoRow: { alignItems: 'center', flexDirection: 'row', gap: 11, paddingVertical: 4 },
    promoMark: {
      alignItems: 'center',
      backgroundColor: c.card,
      borderRadius: 12,
      height: 38,
      justifyContent: 'center',
      width: 38,
    },
    promoTitle: { color: c.foreground, fontFamily: 'Inter_700Bold', fontSize: 13 },
    promoDescription: {
      color: c.mutedForeground,
      fontFamily: 'Inter_400Regular',
      fontSize: 11,
      lineHeight: 15,
      marginTop: 3,
    },
    footerNote: {
      color: c.mutedForeground,
      fontFamily: 'Inter_400Regular',
      fontSize: 10,
      lineHeight: 15,
      textAlign: 'center',
    },
    card: {
      backgroundColor: c.card,
      borderColor: c.border,
      borderRadius: 17,
      borderWidth: 1,
      paddingHorizontal: 12,
    },
    requestRow: {
      alignItems: 'center',
      borderBottomColor: c.border,
      borderBottomWidth: StyleSheet.hairlineWidth,
      flexDirection: 'row',
      gap: 9,
      minHeight: 62,
    },
    friendCopy: { flex: 1 },
    friendName: { color: c.foreground, fontFamily: 'Inter_600SemiBold', fontSize: 13 },
    acceptButton: {
      backgroundColor: c.green800,
      borderRadius: 11,
      paddingHorizontal: 12,
      paddingVertical: 8,
    },
    acceptText: { color: c.ivory, fontFamily: 'Inter_600SemiBold', fontSize: 11 },
    declineButton: { alignItems: 'center', height: 34, justifyContent: 'center', width: 30 },
    modalScrim: { backgroundColor: c.overlay, flex: 1, justifyContent: 'flex-end' },
    sheetWrap: { maxHeight: '94%' },
    sheet: {
      backgroundColor: c.card,
      borderTopLeftRadius: 26,
      borderTopRightRadius: 26,
      paddingBottom: 28,
      paddingHorizontal: 20,
      paddingTop: 10,
    },
    tallSheet: { height: '86%' },
    tableSheet: { maxHeight: '100%' },
    messageSheet: { height: '92%' },
    sheetHandle: {
      alignSelf: 'center',
      backgroundColor: c.border,
      borderRadius: 3,
      height: 4,
      marginBottom: 16,
      width: 42,
    },
    sheetTitleRow: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between' },
    tableHeaderCopy: { flex: 1, minWidth: 0, paddingRight: 8 },
    sheetEyebrow: {
      color: c.green800,
      fontFamily: 'Inter_700Bold',
      fontSize: 9,
      letterSpacing: 1.4,
    },
    sheetTitle: { color: c.foreground, fontFamily: 'Georgia', fontSize: 25, marginTop: 3 },
    sheetBody: {
      color: c.mutedForeground,
      fontFamily: 'Inter_400Regular',
      fontSize: 12,
      lineHeight: 18,
      marginTop: 7,
    },
    input: {
      backgroundColor: c.secondary,
      borderColor: c.border,
      borderRadius: 13,
      borderWidth: 1,
      color: c.foreground,
      fontFamily: 'Inter_500Medium',
      fontSize: 14,
      minHeight: 48,
      paddingHorizontal: 13,
      marginTop: 13,
    },
    areaInputRow: {
      position: 'relative',
      justifyContent: 'center',
    },
    areaInput: {
      paddingRight: 40,
    },
    clearAreaButton: {
      position: 'absolute',
      right: 10,
      top: 13,
      bottom: 0,
      justifyContent: 'center',
      paddingHorizontal: 4,
    },
    sheetPrimary: {
      alignItems: 'center',
      backgroundColor: c.honey,
      borderRadius: 14,
      justifyContent: 'center',
      marginTop: 14,
      minHeight: 48,
    },
    sheetPrimaryText: { color: c.green950, fontFamily: 'Inter_700Bold', fontSize: 13 },
    disabled: { opacity: 0.65 },
    sheetCancel: { alignItems: 'center', paddingVertical: 13 },
    sheetCancelText: { color: c.mutedForeground, fontFamily: 'Inter_500Medium', fontSize: 12 },
    closeButton: {
      alignItems: 'center',
      backgroundColor: c.secondary,
      borderRadius: 17,
      height: 34,
      justifyContent: 'center',
      width: 34,
    },
    searchRow: { alignItems: 'center', flexDirection: 'row', gap: 8, marginTop: 14 },
    searchInput: { flex: 1, marginTop: 0 },
    searchButton: {
      alignItems: 'center',
      backgroundColor: c.green800,
      borderRadius: 13,
      height: 48,
      justifyContent: 'center',
      width: 50,
    },
    sheetList: { marginTop: 8 },
    sheetHint: {
      color: c.mutedForeground,
      fontFamily: 'Inter_400Regular',
      fontSize: 12,
      lineHeight: 18,
      paddingVertical: 14,
    },
    messageFriendButton: {
      alignItems: 'center',
      borderColor: c.border,
      borderRadius: 11,
      borderWidth: 1,
      flexDirection: 'row',
      gap: 5,
      paddingHorizontal: 10,
      paddingVertical: 8,
    },
    messageFriendText: { color: c.green900, fontFamily: 'Inter_600SemiBold', fontSize: 10 },
    removeFriendButton: {
      alignItems: 'center',
      borderColor: c.border,
      borderRadius: 11,
      borderWidth: 1,
      height: 34,
      justifyContent: 'center',
      width: 34,
    },
    inputLabel: {
      color: c.green800,
      fontFamily: 'Inter_700Bold',
      fontSize: 9,
      letterSpacing: 1.2,
      marginTop: 14,
    },
    formError: {
      color: c.destructive,
      fontFamily: 'Inter_500Medium',
      fontSize: 11,
      lineHeight: 16,
      marginTop: 6,
      paddingHorizontal: 2,
    },
    formScroll: { flex: 1, minHeight: 0, marginTop: 4 },
    formScrollContent: { paddingBottom: 10 },
    notesInput: { minHeight: 72, paddingTop: 12, textAlignVertical: 'top' },
    dateTimeRow: { flexDirection: 'row', gap: 9, marginTop: 9 },
    dateTimeChoice: {
      alignItems: 'center',
      backgroundColor: c.secondary,
      borderColor: c.border,
      borderRadius: 14,
      borderWidth: 1,
      flex: 1,
      flexDirection: 'row',
      gap: 10,
      minHeight: 58,
      paddingHorizontal: 12,
    },
    dateTimeLabel: { color: c.green700, fontFamily: 'Inter_700Bold', fontSize: 8, letterSpacing: 1 },
    dateTimeValue: { color: c.green950, fontFamily: 'Inter_700Bold', fontSize: 13, marginTop: 3 },
    partySizeRail: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 9 },
    partySizeChoice: {
      alignItems: 'center',
      backgroundColor: c.secondary,
      borderColor: c.border,
      borderRadius: 14,
      borderWidth: 1,
      height: 40,
      justifyContent: 'center',
      minWidth: 43,
      paddingHorizontal: 11,
    },
    partySizeChoiceSelected: { backgroundColor: c.green800, borderColor: c.green800 },
    partySizeText: { color: c.green900, fontFamily: 'Inter_600SemiBold', fontSize: 12 },
    partySizeTextSelected: { color: c.ivory },
    guestChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginTop: 9 },
    guestChip: {
      alignItems: 'center',
      backgroundColor: c.secondary,
      borderColor: c.border,
      borderRadius: 15,
      borderWidth: 1,
      flexDirection: 'row',
      gap: 6,
      maxWidth: '100%',
      minHeight: 38,
      paddingHorizontal: 8,
      paddingVertical: 5,
    },
    guestChipSelected: { backgroundColor: c.green800, borderColor: c.green800 },
    guestChipExisting: { opacity: 0.82 },
    guestChipText: { color: c.foreground, flexShrink: 1, fontFamily: 'Inter_500Medium', fontSize: 11 },
    guestChipTextSelected: { color: c.ivory },
    messageList: { flex: 1, marginTop: 12 },
    messageListContent: { gap: 9, paddingVertical: 8 },
    messageHeaderActions: { alignItems: 'center', flexDirection: 'row', gap: 7 },
    messageSelectButton: {
      alignItems: 'center',
      backgroundColor: c.secondary,
      borderRadius: 11,
      justifyContent: 'center',
      minHeight: 34,
      paddingHorizontal: 10,
    },
    messageSelectText: { color: c.green800, fontFamily: 'Inter_600SemiBold', fontSize: 11 },
    backToConversations: { alignItems: 'center', alignSelf: 'flex-start', flexDirection: 'row', gap: 5, marginTop: 8, paddingVertical: 4 },
    backToConversationsText: { color: c.green800, fontFamily: 'Inter_600SemiBold', fontSize: 11 },
    selectionToolbar: {
      alignItems: 'center',
      backgroundColor: c.secondary,
      borderRadius: 12,
      flexDirection: 'row',
      justifyContent: 'space-between',
      marginTop: 8,
      paddingHorizontal: 11,
      paddingVertical: 7,
    },
    selectionCount: { color: c.green900, fontFamily: 'Inter_600SemiBold', fontSize: 11 },
    deleteMessagesButton: {
      alignItems: 'center',
      backgroundColor: c.destructive,
      borderRadius: 9,
      flexDirection: 'row',
      gap: 5,
      paddingHorizontal: 10,
      paddingVertical: 7,
    },
    deleteMessagesText: { color: c.ivory, fontFamily: 'Inter_600SemiBold', fontSize: 10 },
    threadRow: {
      alignItems: 'center',
      borderBottomColor: c.border,
      borderBottomWidth: StyleSheet.hairlineWidth,
      flexDirection: 'row',
      gap: 10,
      minHeight: 65,
    },
    messageBubble: {
      alignSelf: 'flex-start',
      backgroundColor: c.secondary,
      borderRadius: 16,
      maxWidth: '84%',
      padding: 11,
    },
    messageBubbleWide: { maxWidth: '100%', width: '100%' },
    messageSelected: { borderColor: c.gold, borderWidth: 2 },
    messageOwn: { alignSelf: 'flex-end', backgroundColor: c.green800 },
    messageOther: { borderColor: c.border, borderWidth: 1 },
    messageText: {
      color: c.foreground,
      fontFamily: 'Inter_400Regular',
      fontSize: 13,
      lineHeight: 18,
    },
    messageOwnText: { color: c.ivory },
    messageLink: { color: c.goldDeep, fontFamily: 'Inter_600SemiBold', fontSize: 11, marginTop: 7 },
    sharedVenueCard: {
      backgroundColor: c.ivory,
      borderColor: c.border,
      borderRadius: 14,
      borderWidth: 1,
      marginTop: 10,
      overflow: 'hidden',
    },
    sharedVenueImage: { height: 118, width: '100%' },
    sharedVenueMeta: { gap: 5, padding: 10 },
    sharedVenueTitle: { color: c.green900, fontFamily: 'Inter_600SemiBold', fontSize: 13 },
    sharedVenueDetails: { color: c.mutedForeground, fontFamily: 'Inter_500Medium', fontSize: 11 },
    sharedVenueAttribution: {
      color: c.mutedForeground,
      fontFamily: 'Inter_400Regular',
      fontSize: 9,
    },
    sharedVenueButton: {
      alignItems: 'center',
      backgroundColor: c.green800,
      borderRadius: 10,
      flexDirection: 'row',
      gap: 6,
      justifyContent: 'center',
      marginTop: 5,
      paddingHorizontal: 12,
      paddingVertical: 9,
    },
    sharedVenueButtonText: { color: c.ivory, fontFamily: 'Inter_600SemiBold', fontSize: 11 },
    composeRow: { alignItems: 'center', flexDirection: 'row', gap: 8, paddingTop: 8 },
    composeInput: { flex: 1, marginTop: 0 },
    sendButton: {
      alignItems: 'center',
      backgroundColor: c.green800,
      borderRadius: 14,
      height: 48,
      justifyContent: 'center',
      width: 48,
    },
  });
}
