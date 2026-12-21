import { getApps } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import {
  arrayUnion,
  arrayRemove,
  deleteDoc,
  collection,
  collectionGroup,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  limit,
  limitToLast,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type DocumentData,
  type QuerySnapshot,
  type Unsubscribe,
} from 'firebase/firestore';
import { getVenue, type Venue } from '@/data/venues';
import { PANDA_RUNTIME_API } from '@/constants/services';

export type PandaHomeAddress = {
  label: string;
  formattedAddress: string;
  lat: number;
  lng: number;
};
export type PandaMeProfile = {
  uid: string;
  name: string;
  handle: string;
  handleLower: string;
  avatar: string | null;
  displayNameLower: string;
  discoverable: boolean;
};
export type PandaFriend = {
  uid: string;
  name: string;
  handle: string;
  avatar: string | null;
  since?: unknown;
};
export type PandaFriendRequest = {
  id: string;
  fromUid: string;
  fromName: string;
  fromHandle: string;
  fromAvatar: string | null;
  toUid: string;
  status: 'pending' | 'accepted' | 'declined';
  createdAt?: unknown;
};
export type PandaTable = {
  id: string;
  hostUid: string;
  threadId?: string;
  occasionTitle?: string;
  groupReminderEnabled?: boolean;
  venuePlaceId?: string | null;
  venueName: string;
  venuePhoto?: string | null;
  venuePhotoAttribution?: string | null;
  neighborhood: string;
  venueAddress?: string;
  venueLat?: number | null;
  venueLng?: number | null;
  dateTime: unknown;
  partySize: number;
  notes?: string;
  status: 'upcoming' | 'completed' | 'cancelled';
  source: 'opentable' | 'manual';
  promotionId?: string | null;
  guestUids: string[];
  createdAt?: unknown;
};
export type PandaGuest = {
  uid: string;
  name: string;
  handle: string;
  avatar: string | null;
  status: 'going' | 'invited' | 'declined';
  invitedAt?: unknown;
  respondedAt?: unknown;
};
export type PandaThread = {
  id: string;
  bookingId?: string;
  title?: string;
  participantUids: string[];
  participantProfiles?: PandaFriend[];
  lastMessage?: { type?: string; text?: string; venueName?: string; bookingId?: string };
  unreadBy?: string[];
  updatedAt?: unknown;
};
export type PandaSharedVenue = {
  placeId: string;
  name: string;
  type?: string;
  category: string;
  neighborhood: string;
  fullAddress?: string;
  latitude?: number;
  longitude?: number;
  photoUri?: string;
  photoAttribution?: string;
  mapsUri?: string;
  website?: string;
  phone?: string;
  rating?: string;
  price?: string;
  openNow?: boolean;
  source?: 'google_places' | 'openstreetmap';
};
export type PandaMessage = {
  id: string;
  senderUid: string;
  type: 'text' | 'venue' | 'table_invite';
  text?: string;
  venue?: PandaSharedVenue;
  bookingId?: string;
  deletedForUids?: string[];
  reactionByUid?: Record<string, string>;
  createdAt?: unknown;
};
export type PandaPromotion = {
  id: string;
  title: string;
  description?: string;
  venueName?: string;
  active?: boolean;
  priority?: number;
  imageUrl?: string;
  terms?: string;
};

export function getPandaMeDb() {
  const app = getApps().find((candidate) => candidate.name === 'panda-native-auth');
  if (!app) throw new Error('Sign in to Panda before opening Panda Me.');
  return getFirestore(app);
}

function cleanHandle(value: string, uid: string) {
  const base =
    value
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 18) || 'panda';
  return base + '-' + uid.slice(0, 4).toLowerCase();
}

function circlePulseVenue(placeId: string, data: DocumentData): Venue {
  const fallback = getVenue(placeId);
  const stored =
    data.venueData && typeof data.venueData === 'object' && !Array.isArray(data.venueData)
      ? (data.venueData as Partial<Venue>)
      : {};
  const name =
    (typeof stored.name === 'string' && stored.name.trim()) ||
    (typeof data.name === 'string' && data.name.trim()) ||
    fallback?.name ||
    'A saved place';
  const category = stored.category || fallback?.category || 'Place of Interest';
  const neighborhood =
    (typeof stored.neighborhood === 'string' && stored.neighborhood) ||
    (typeof data.neighborhood === 'string' && data.neighborhood) ||
    fallback?.neighborhood ||
    '';
  const photoUris = Array.isArray(stored.photoUris)
    ? stored.photoUris
    : typeof data.photoUri === 'string' && data.photoUri
      ? [{ uri: data.photoUri, attribution: name }]
      : fallback?.photoUris || [];
  return {
    id: placeId,
    name,
    neighborhood,
    category,
    type: stored.type || fallback?.type || category,
    distance: stored.distance || fallback?.distance || 'Saved',
    walkingTime: stored.walkingTime || fallback?.walkingTime || '',
    rating: stored.rating || fallback?.rating || '',
    ratingCount: stored.ratingCount ?? fallback?.ratingCount ?? 0,
    price: stored.price || fallback?.price || '',
    distanceMeters: stored.distanceMeters ?? fallback?.distanceMeters ?? 0,
    description: stored.description || fallback?.description || '',
    hours: stored.hours || fallback?.hours || '',
    feature: stored.feature || fallback?.feature || '',
    fullAddress:
      (typeof stored.fullAddress === 'string' && stored.fullAddress) ||
      (typeof data.formattedAddress === 'string' && data.formattedAddress) ||
      fallback?.fullAddress ||
      neighborhood,
    latitude: stored.latitude ?? (typeof data.latitude === 'number' ? data.latitude : fallback?.latitude),
    longitude: stored.longitude ?? (typeof data.longitude === 'number' ? data.longitude : fallback?.longitude),
    source: stored.source || fallback?.source,
    openNow: stored.openNow ?? fallback?.openNow ?? false,
    website: stored.website || fallback?.website || '',
    mapsUri: stored.mapsUri || fallback?.mapsUri || '',
    phone: stored.phone || fallback?.phone || '',
    premium: stored.premium ?? fallback?.premium ?? false,
    banging: stored.banging ?? fallback?.banging ?? false,
    promoted: stored.promoted ?? fallback?.promoted ?? false,
    photoAttributions: stored.photoAttributions || fallback?.photoAttributions || [],
    photoUris,
  };
}

export async function ensurePandaMeProfile(
  uid: string,
  displayName: string,
): Promise<PandaMeProfile> {
  const db = getPandaMeDb();
  const userRef = doc(db, 'users', uid);
  const publicRef = doc(db, 'panda_profiles', uid);
  const [userSnapshot, publicSnapshot] = await Promise.all([getDoc(userRef), getDoc(publicRef)]);
  const oldPublic = publicSnapshot.exists() ? publicSnapshot.data() : {};
  const name = String(
    oldPublic.name ||
      (userSnapshot.exists() && userSnapshot.data().name) ||
      displayName ||
      'Panda member',
  ).trim();
  const handle = String(oldPublic.handle || cleanHandle(name, uid));
  const profile: PandaMeProfile = {
    uid,
    name,
    handle,
    handleLower: handle.toLowerCase(),
    avatar: typeof oldPublic.avatar === 'string' ? oldPublic.avatar : null,
    displayNameLower: name.toLowerCase(),
    discoverable: oldPublic.discoverable !== false,
  };
  const batch = writeBatch(db);
  const oldUser = userSnapshot.exists() ? userSnapshot.data() : {};
  const userNeedsProfile = !userSnapshot.exists() || !oldUser.handle || !oldUser.name;
  const publicNeedsProfile =
    !publicSnapshot.exists() ||
    oldPublic.uid !== uid ||
    !oldPublic.handleLower ||
    typeof oldPublic.discoverable !== 'boolean';
  if (userNeedsProfile)
    batch.set(userRef, { name, handle, updatedAt: serverTimestamp() }, { merge: true });
  if (publicNeedsProfile)
    batch.set(
      publicRef,
      {
        ...profile,
        updatedAt: serverTimestamp(),
        createdAt: oldPublic.createdAt || serverTimestamp(),
      },
      { merge: true },
    );
  if (userNeedsProfile || publicNeedsProfile) await batch.commit();
  return profile;
}

export async function savePandaHome(uid: string, homeAddress: PandaHomeAddress) {
  await setDoc(
    doc(getPandaMeDb(), 'users', uid),
    { homeAddress, updatedAt: serverTimestamp() },
    { merge: true },
  );
}

export function subscribePandaProfile(
  uid: string,
  callback: (profile: Record<string, unknown> | null) => void,
  onError?: (error: Error) => void,
): Unsubscribe {
  return onSnapshot(
    doc(getPandaMeDb(), 'panda_profiles', uid),
    (snapshot) => callback(snapshot.exists() ? snapshot.data() : null),
    onError,
  );
}

export async function savePandaProfileAvatar(uid: string, avatar: string | null) {
  if (!uid || (avatar && (!avatar.startsWith('data:image/jpeg;base64,') || avatar.length > 350_000))) {
    throw new Error('The profile photo is too large to sync safely.');
  }
  await setDoc(
    doc(getPandaMeDb(), 'panda_profiles', uid),
    { avatar, updatedAt: serverTimestamp() },
    { merge: true },
  );
}

/** Backfill a previously local-only profile photo without replacing a cloud avatar. */
export async function syncPandaProfileAvatarIfMissing(uid: string, avatar: string): Promise<string> {
  if (!uid || !avatar.startsWith('data:image/jpeg;base64,') || avatar.length > 350_000) {
    throw new Error('The profile photo is too large to sync safely.');
  }
  const db = getPandaMeDb();
  const profileRef = doc(db, 'panda_profiles', uid);
  return runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(profileRef);
    const existingAvatar = snapshot.exists() ? snapshot.data().avatar : null;
    if (typeof existingAvatar === 'string' && existingAvatar.trim()) return existingAvatar;
    transaction.set(
      profileRef,
      { uid, avatar, updatedAt: serverTimestamp() },
      { merge: true },
    );
    return avatar;
  });
}

export async function searchPandaProfiles(
  searchText: string,
  currentUid: string,
): Promise<PandaMeProfile[]> {
  const needle = searchText.trim().replace(/^@/, '').toLowerCase();
  if (needle.length < 2) return [];
  const profiles = collection(getPandaMeDb(), 'panda_profiles');
  const handleQuery = query(
    profiles,
    where('discoverable', '==', true),
    where('handleLower', '>=', needle),
    where('handleLower', '<=', needle + '\uf8ff'),
    limit(12),
  );
  const nameQuery = query(
    profiles,
    where('discoverable', '==', true),
    where('displayNameLower', '>=', needle),
    where('displayNameLower', '<=', needle + '\uf8ff'),
    limit(12),
  );
  const [handles, names] = await Promise.all([getDocs(handleQuery), getDocs(nameQuery)]);
  const map = new Map<string, PandaMeProfile>();
  for (const item of [...handles.docs, ...names.docs]) {
    if (item.id === currentUid) continue;
    const data = item.data();
    if (data.discoverable !== false)
      map.set(item.id, {
        uid: item.id,
        name: String(data.name || 'Panda member'),
        handle: String(data.handle || ''),
        handleLower: String(data.handleLower || ''),
        avatar: typeof data.avatar === 'string' ? data.avatar : null,
        displayNameLower: String(data.displayNameLower || ''),
        discoverable: true,
      });
  }
  return [...map.values()].slice(0, 12);
}

export async function sendPandaFriendRequest(
  from: PandaMeProfile,
  to: PandaMeProfile,
): Promise<{
  status: 'sent' | 'already_pending' | 'already_friends' | 'incoming_pending';
  requestId?: string;
}> {
  if (from.uid === to.uid) throw new Error('You cannot add yourself.');
  const db = getPandaMeDb();
  const existingFriend = await getDoc(doc(db, 'users', from.uid, 'friends', to.uid));
  if (existingFriend.exists()) return { status: 'already_friends' };
  const existing = await getDocs(
    query(
      collection(db, 'friend_requests'),
      where('fromUid', '==', from.uid),
      where('toUid', '==', to.uid),
      where('status', '==', 'pending'),
      limit(1),
    ),
  );
  if (!existing.empty) return { status: 'already_pending', requestId: existing.docs[0].id };
  const incoming = await getDocs(query(
    collection(db, 'friend_requests'),
    where('fromUid', '==', to.uid),
    where('toUid', '==', from.uid),
    where('status', '==', 'pending'),
    limit(1),
  ));
  if (!incoming.empty) return { status: 'incoming_pending', requestId: incoming.docs[0].id };
  const requestRef = doc(collection(db, 'friend_requests'));
  await setDoc(requestRef, {
    fromUid: from.uid,
    fromName: from.name,
    fromHandle: from.handle,
    fromAvatar: from.avatar,
    toUid: to.uid,
    status: 'pending',
    createdAt: serverTimestamp(),
  });
  return { status: 'sent', requestId: requestRef.id };
}

export function subscribeIncomingPandaRequests(
  uid: string,
  callback: (items: PandaFriendRequest[]) => void,
  onError?: (error: Error) => void,
): Unsubscribe {
  const db = getPandaMeDb();
  let requests: PandaFriendRequest[] = [];
  const profiles = new Map<string, Partial<PandaFriendRequest>>();
  const profileListeners = new Map<string, Unsubscribe>();
  const emit = () => callback(requests.map((request) => ({
    ...request,
    ...profiles.get(request.fromUid),
  })));
  const requestsQuery = query(
    collection(db, 'friend_requests'),
    where('toUid', '==', uid),
    where('status', '==', 'pending'),
    limit(20),
  );
  const stopRequests = onSnapshot(
    requestsQuery,
    (snapshot) => {
      const items = snapshot.docs.map(
        (item) => ({ id: item.id, ...item.data() }) as PandaFriendRequest,
      );
      items.sort((a, b) => toDate(b.createdAt) - toDate(a.createdAt));
      requests = items;
      const currentIds = new Set(items.map((item) => item.fromUid));
      for (const [profileUid, stop] of profileListeners) {
        if (!currentIds.has(profileUid)) {
          stop();
          profileListeners.delete(profileUid);
          profiles.delete(profileUid);
        }
      }
      for (const item of items) {
        if (profileListeners.has(item.fromUid)) continue;
        profileListeners.set(item.fromUid, onSnapshot(
          doc(db, 'panda_profiles', item.fromUid),
          (profileSnapshot) => {
            if (!profileSnapshot.exists()) return;
            const data = profileSnapshot.data();
            profiles.set(item.fromUid, {
              fromName: typeof data.name === 'string' ? data.name : item.fromName,
              fromHandle: typeof data.handle === 'string' ? data.handle : item.fromHandle,
              fromAvatar: typeof data.avatar === 'string' ? data.avatar : null,
            });
            emit();
          },
          () => undefined,
        ));
      }
      emit();
    },
    onError,
  );
  return () => {
    stopRequests();
    for (const stop of profileListeners.values()) stop();
  };
}

export function subscribeOutgoingPandaRequests(
  uid: string,
  callback: (items: PandaFriendRequest[]) => void,
  onError?: (error: Error) => void,
): Unsubscribe {
  const requestsQuery = query(
    collection(getPandaMeDb(), 'friend_requests'),
    where('fromUid', '==', uid),
    where('status', '==', 'pending'),
    limit(40),
  );
  return onSnapshot(
    requestsQuery,
    (snapshot) => callback(snapshot.docs.map(
      (item) => ({ id: item.id, ...item.data() }) as PandaFriendRequest,
    )),
    onError,
  );
}

export async function respondToPandaRequest(
  requestItem: PandaFriendRequest,
  recipient: PandaMeProfile,
  decision: 'accepted' | 'declined',
) {
  const db = getPandaMeDb();
  const requestRef = doc(db, 'friend_requests', requestItem.id);
  await runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(requestRef);
    if (
      !snapshot.exists() ||
      snapshot.data().toUid !== recipient.uid ||
      snapshot.data().status !== 'pending'
    )
      throw new Error('This request is no longer waiting.');
    transaction.update(requestRef, { status: decision, respondedAt: serverTimestamp() });
    if (decision === 'accepted') {
      const sender: PandaFriend = {
        uid: requestItem.fromUid,
        name: requestItem.fromName,
        handle: requestItem.fromHandle,
        avatar: requestItem.fromAvatar,
      };
      const receiver: PandaFriend = {
        uid: recipient.uid,
        name: recipient.name,
        handle: recipient.handle,
        avatar: recipient.avatar,
      };
      transaction.set(doc(db, 'users', recipient.uid, 'friends', sender.uid), {
        ...sender,
        requestId: requestItem.id,
        since: serverTimestamp(),
      });
      transaction.set(doc(db, 'users', sender.uid, 'friends', recipient.uid), {
        ...receiver,
        requestId: requestItem.id,
        since: serverTimestamp(),
      });
    }
  });
}

export function subscribePandaFriends(
  uid: string,
  callback: (items: PandaFriend[]) => void,
  onError?: (error: Error) => void,
): Unsubscribe {
  const db = getPandaMeDb();
  let friends: PandaFriend[] = [];
  const profiles = new Map<string, Partial<PandaFriend>>();
  const profileListeners = new Map<string, Unsubscribe>();
  const emit = () => callback(friends.map((friend) => ({
    ...friend,
    ...profiles.get(friend.uid),
  })));
  const friendsQuery = query(
    collection(db, 'users', uid, 'friends'),
    orderBy('since', 'desc'),
    limit(40),
  );
  const stopFriends = onSnapshot(
    friendsQuery,
    (snapshot) => {
      friends = snapshot.docs.map((item) => ({ uid: item.id, ...item.data() }) as PandaFriend);
      const currentIds = new Set(friends.map((friend) => friend.uid));
      for (const [profileUid, stop] of profileListeners) {
        if (!currentIds.has(profileUid)) {
          stop();
          profileListeners.delete(profileUid);
          profiles.delete(profileUid);
        }
      }
      for (const friend of friends) {
        if (profileListeners.has(friend.uid)) continue;
        profileListeners.set(friend.uid, onSnapshot(
          doc(db, 'panda_profiles', friend.uid),
          (profileSnapshot) => {
            if (!profileSnapshot.exists()) return;
            const data = profileSnapshot.data();
            profiles.set(friend.uid, {
              name: typeof data.name === 'string' ? data.name : friend.name,
              handle: typeof data.handle === 'string' ? data.handle : friend.handle,
              avatar: typeof data.avatar === 'string' && data.avatar.trim()
                ? data.avatar
                : data.avatar === null
                  ? null
                  : friend.avatar ?? null,
            });
            emit();
          },
          () => undefined,
        ));
      }
      emit();
    },
    onError,
  );
  return () => {
    stopFriends();
    for (const stop of profileListeners.values()) stop();
  };
}

export async function deletePandaFriend(ownerUid: string, friendUid: string): Promise<void> {
  if (!ownerUid || !friendUid || ownerUid === friendUid) {
    throw new Error('Choose a friend to remove from your circle.');
  }
  await deleteDoc(doc(getPandaMeDb(), 'users', ownerUid, 'friends', friendUid));
}

export function subscribePandaBookings(
  uid: string,
  callback: (items: PandaTable[]) => void,
  onError?: (error: Error) => void,
): Unsubscribe {
  const db = getPandaMeDb();
  const itemsById = new Map<string, PandaTable>();
  const guestSubscriptions = new Map<string, Unsubscribe>();
  const emit = () =>
    callback([...itemsById.values()].sort((a, b) => toDate(a.dateTime) - toDate(b.dateTime)));
  const hostQuery = query(
    collection(db, 'bookings'),
    where('hostUid', '==', uid),
    orderBy('dateTime', 'asc'),
    limit(40),
  );
  const guestQuery = query(collectionGroup(db, 'guests'), where('uid', '==', uid), limit(50));
  const reportPlanSubscriptionError = (source: string, error: Error) => {
    if (!onError) return;
    const reported = new Error(`Plan data listener: ${source}; ${error.message}`);
    const code = (error as Error & { code?: unknown }).code;
    if (typeof code === 'string') Object.assign(reported, { code });
    onError(reported);
  };
  const hostSubscription = onSnapshot(
    hostQuery,
    (snapshot) => {
      for (const item of snapshot.docs)
        itemsById.set(item.id, { id: item.id, ...item.data() } as PandaTable);
      emit();
    },
    (error) => reportPlanSubscriptionError('host plan list', error),
  );
  const guestIndexSubscription = onSnapshot(
    guestQuery,
    (snapshot) => {
      const currentIds = new Set(
        snapshot.docs
          .map((item) => item.ref.parent.parent?.id)
          .filter((id): id is string => Boolean(id)),
      );
      for (const [bookingId, unsubscribe] of guestSubscriptions) {
        if (!currentIds.has(bookingId)) {
          unsubscribe();
          guestSubscriptions.delete(bookingId);
          itemsById.delete(bookingId);
        }
      }
      for (const bookingId of currentIds) {
        if (guestSubscriptions.has(bookingId)) continue;
        const unsubscribe = onSnapshot(
          doc(db, 'bookings', bookingId),
          (bookingSnapshot) => {
            if (bookingSnapshot.exists())
              itemsById.set(bookingId, { id: bookingId, ...bookingSnapshot.data() } as PandaTable);
            else itemsById.delete(bookingId);
            emit();
          },
          (error) => reportPlanSubscriptionError('plan details', error),
        );
        guestSubscriptions.set(bookingId, unsubscribe);
      }
      emit();
    },
    (error) => reportPlanSubscriptionError('guest plan index', error),
  );
  return () => {
    hostSubscription();
    guestIndexSubscription();
    for (const unsubscribe of guestSubscriptions.values()) unsubscribe();
  };
}

function toDate(value: unknown): number {
  if (value instanceof Timestamp) return value.toMillis();
  if (value instanceof Date) return value.getTime();
  if (typeof value === 'string') return Date.parse(value) || 0;
  return 0;
}

export async function createPandaTable(input: {
  host: PandaMeProfile;
  occasionTitle?: string;
  venueName: string;
  venuePlaceId?: string | null;
  venuePhoto?: string | null;
  venuePhotoAttribution?: string | null;
  neighborhood: string;
  venueAddress?: string;
  venueLat?: number;
  venueLng?: number;
  dateTime: Date;
  partySize: number;
  notes?: string;
  guests: PandaFriend[];
  inviteThread?: PandaThread | null;
}): Promise<{ bookingId: string; failedGroupChat: boolean; notificationStatus: string }> {
  const db = getPandaMeDb();
  const bookingRef = doc(collection(db, 'bookings'));
  const requestedPartySize = Math.max(2, Math.min(12, Math.floor(input.partySize)));
  if (input.guests.length + 1 > requestedPartySize) {
    throw new Error('The invited guests cannot exceed the party size.');
  }
  if (input.guests.length > 9) {
    throw new Error('A shared table chat can include up to nine friends.');
  }
  const guests = input.guests;
  const occasionTitle = input.occasionTitle?.trim().slice(0, 80) || '';
  const planName = [occasionTitle, input.venueName.trim()].filter(Boolean).join(' at ');
  const guestUids = [input.host.uid, ...guests.map((friend) => friend.uid)];
  const threadRef = guests.length
    ? input.inviteThread?.id
      ? doc(db, 'threads', input.inviteThread.id)
      : doc(collection(db, 'threads'))
    : null;
  const batch = writeBatch(db);
  batch.set(bookingRef, {
    hostUid: input.host.uid,
    ...(threadRef ? { threadId: threadRef.id } : {}),
    ...(occasionTitle ? { occasionTitle } : {}),
    venuePlaceId: input.venuePlaceId || null,
    venueName: input.venueName.trim(),
    venuePhoto: input.venuePhoto || null,
    venuePhotoAttribution: input.venuePhotoAttribution || null,
    neighborhood: input.neighborhood.trim(),
    venueAddress: input.venueAddress?.trim() || '',
    venueLat: input.venueLat ?? null,
    venueLng: input.venueLng ?? null,
    dateTime: Timestamp.fromDate(input.dateTime),
    partySize: requestedPartySize,
    notes: input.notes?.trim() || '',
    status: 'upcoming',
    source: 'manual',
    promotionId: null,
    guestUids,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'bookings', bookingRef.id, 'guests', input.host.uid), {
    uid: input.host.uid,
    name: input.host.name,
    handle: input.host.handle,
    avatar: input.host.avatar ?? null,
    status: 'going',
    invitedAt: serverTimestamp(),
    respondedAt: serverTimestamp(),
  });
  for (const friend of guests) {
    batch.set(doc(db, 'bookings', bookingRef.id, 'guests', friend.uid), {
      uid: friend.uid,
      name: friend.name,
      handle: friend.handle,
      avatar: friend.avatar ?? null,
      status: 'invited',
      invitedAt: serverTimestamp(),
    });
  }
  await batch.commit();

  let failedGroupChat = false;
  let notificationStatus = guests.length ? 'not_sent' : 'not_needed';
  if (guests.length > 0) {
    const thread: PandaThread = {
      ...(input.inviteThread || {}),
      id: threadRef!.id,
      bookingId: bookingRef.id,
      ...(input.inviteThread?.title
        ? { title: input.inviteThread.title }
        : input.inviteThread
          ? {}
          : { title: planName.slice(0, 90) }),
      participantUids: guestUids,
      participantProfiles: [input.host, ...guests],
    };
    try {
      const result = await sendPandaMessage(
        thread,
        input.host.uid,
        `${input.host.name} invited everyone to ${occasionTitle ? `${occasionTitle} at ` : 'a table at '}${input.venueName.trim()}`,
        'table_invite',
        undefined,
        bookingRef.id,
      );
      notificationStatus = result.notificationStatus;
    } catch {
      failedGroupChat = true;
      notificationStatus = 'chat_failed';
    }
  }

  return { bookingId: bookingRef.id, failedGroupChat, notificationStatus };
}

export async function updatePandaTable(
  bookingId: string,
  updates: {
    occasionTitle?: string;
    venueName?: string;
    venuePhoto?: string | null;
    venuePhotoAttribution?: string | null;
    neighborhood?: string;
    venueAddress?: string;
    venueLat?: number | null;
    venueLng?: number | null;
    dateTime?: Date;
    partySize?: number;
    notes?: string;
    status?: 'upcoming' | 'completed' | 'cancelled';
  },
) {
  const payload: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (updates.occasionTitle !== undefined)
    payload.occasionTitle = updates.occasionTitle.trim().slice(0, 80);
  if (updates.venueName !== undefined) payload.venueName = updates.venueName.trim();
  if (updates.venuePhoto !== undefined) payload.venuePhoto = updates.venuePhoto;
  if (updates.venuePhotoAttribution !== undefined)
    payload.venuePhotoAttribution = updates.venuePhotoAttribution;
  if (updates.neighborhood !== undefined) payload.neighborhood = updates.neighborhood.trim();
  if (updates.venueAddress !== undefined) payload.venueAddress = updates.venueAddress.trim();
  if (updates.venueLat !== undefined) payload.venueLat = updates.venueLat;
  if (updates.venueLng !== undefined) payload.venueLng = updates.venueLng;
  if (updates.dateTime !== undefined) payload.dateTime = Timestamp.fromDate(updates.dateTime);
  if (updates.partySize !== undefined)
    payload.partySize = Math.max(2, Math.min(12, Math.floor(updates.partySize)));
  if (updates.notes !== undefined) payload.notes = updates.notes.trim();
  if (updates.status !== undefined) payload.status = updates.status;
  await updateDoc(doc(getPandaMeDb(), 'bookings', bookingId), payload);
}

export async function addPandaGuestsToTable(input: {
  table: PandaTable;
  host: PandaMeProfile;
  guests: PandaFriend[];
  friends: PandaFriend[];
  inviteThread?: PandaThread | null;
}): Promise<{ addedGuests: PandaFriend[]; notificationStatus: string }> {
  const addedGuests = input.guests.filter((guest) => !input.table.guestUids.includes(guest.uid));
  if (!addedGuests.length) return { addedGuests: [], notificationStatus: 'not_needed' };

  const guestUids = [...new Set([...input.table.guestUids, ...addedGuests.map((guest) => guest.uid)])];
  if (guestUids.length > input.table.partySize) {
    throw new Error('Increase the party size or remove a guest before saving.');
  }

  const db = getPandaMeDb();
  const threadId = input.table.threadId
    || input.inviteThread?.id
    || doc(collection(db, 'threads')).id;
  const batch = writeBatch(db);
  batch.update(doc(db, 'bookings', input.table.id), {
    guestUids,
    threadId,
    updatedAt: serverTimestamp(),
  });
  for (const friend of addedGuests) {
    batch.set(doc(db, 'bookings', input.table.id, 'guests', friend.uid), {
      uid: friend.uid,
      name: friend.name,
      handle: friend.handle,
      avatar: friend.avatar ?? null,
      status: 'invited',
      invitedAt: serverTimestamp(),
    });
  }
  await batch.commit();

  const profileByUid = new Map(
    [
      input.host,
      ...input.friends,
      ...(input.inviteThread?.participantProfiles || []),
    ].map((person) => [person.uid, person]),
  );
  const participantProfiles = guestUids.flatMap((uid) => {
    const person = profileByUid.get(uid);
    return person ? [person] : [];
  });
  const thread: PandaThread = {
    id: threadId,
    bookingId: input.table.id,
    title: input.inviteThread?.title
      || [input.table.occasionTitle, input.table.venueName].filter(Boolean).join(' at ').slice(0, 100),
    participantUids: guestUids,
    participantProfiles,
  };
  const names = addedGuests.map((guest) => guest.name).join(', ');
  try {
    const result = await sendPandaMessage(
      thread,
      input.host.uid,
      `${input.host.name} invited ${names} to join ${input.table.occasionTitle ? `${input.table.occasionTitle} at ` : 'the table at '}${input.table.venueName}.`,
      'table_invite',
      undefined,
      input.table.id,
    );
    return { addedGuests, notificationStatus: result.notificationStatus };
  } catch {
    return { addedGuests, notificationStatus: 'chat_failed' };
  }
}

export async function cancelPandaTable(bookingId: string) {
  await updatePandaTable(bookingId, { status: 'cancelled' });
}

export async function respondToPandaInvite(
  bookingId: string,
  uid: string,
  status: 'going' | 'declined',
) {
  await updateDoc(doc(getPandaMeDb(), 'bookings', bookingId, 'guests', uid), {
    status,
    respondedAt: serverTimestamp(),
  });
}

export function subscribePandaGuestStatuses(
  uid: string,
  callback: (statuses: Record<string, string>) => void,
  onError?: (error: Error) => void,
): Unsubscribe {
  const guestQuery = query(
    collectionGroup(getPandaMeDb(), 'guests'),
    where('uid', '==', uid),
    limit(50),
  );
  return onSnapshot(
    guestQuery,
    (snapshot) => {
      const statuses: Record<string, string> = {};
      for (const item of snapshot.docs) {
        const bookingId = item.ref.parent.parent?.id;
        if (bookingId) statuses[bookingId] = String(item.data().status || 'invited');
      }
      callback(statuses);
    },
    onError,
  );
}

export function subscribePandaBookingGuests(
  bookingId: string,
  callback: (guests: PandaGuest[]) => void,
  onError?: (error: Error) => void,
): Unsubscribe {
  return onSnapshot(
    collection(getPandaMeDb(), 'bookings', bookingId, 'guests'),
    (snapshot) => callback(snapshot.docs.map((item) => item.data() as PandaGuest)),
    onError,
  );
}

export function subscribePandaThreads(
  uid: string,
  callback: (items: PandaThread[]) => void,
  onError?: (error: Error) => void,
): Unsubscribe {
  const threadsQuery = query(
    collection(getPandaMeDb(), 'threads'),
    where('participantUids', 'array-contains', uid),
    orderBy('updatedAt', 'desc'),
    limit(30),
  );
  return onSnapshot(
    threadsQuery,
    (snapshot) =>
      callback(snapshot.docs.map((item) => ({ id: item.id, ...item.data() }) as PandaThread)),
    onError,
  );
}

export function subscribePandaHiddenThreads(
  uid: string,
  callback: (items: Record<string, number>) => void,
  onError?: (error: Error) => void,
): Unsubscribe {
  return onSnapshot(
    collection(getPandaMeDb(), 'users', uid, 'hidden_threads'),
    (snapshot) => {
      const hiddenAtByThread: Record<string, number> = {};
      for (const item of snapshot.docs) {
        const value = item.data().hiddenAt;
        const hiddenAt = value && typeof value === 'object'
          && 'toMillis' in value
          && typeof (value as { toMillis?: unknown }).toMillis === 'function'
          ? (value as { toMillis: () => number }).toMillis()
          : 0;
        hiddenAtByThread[item.id] = hiddenAt;
      }
      callback(hiddenAtByThread);
    },
    onError,
  );
}

export async function hidePandaThreadForUser(uid: string, threadId: string) {
  if (!uid || !threadId) return;
  await setDoc(
    doc(getPandaMeDb(), 'users', uid, 'hidden_threads', threadId),
    { hiddenAt: serverTimestamp() },
    { merge: true },
  );
}

export function subscribePandaMessages(
  threadId: string,
  callback: (items: PandaMessage[]) => void,
  onError?: (error: Error) => void,
): Unsubscribe {
  const messagesQuery = query(
    collection(getPandaMeDb(), 'threads', threadId, 'messages'),
    orderBy('createdAt', 'asc'),
    limitToLast(100),
  );
  return onSnapshot(
    messagesQuery,
    (snapshot) =>
      callback(snapshot.docs.map((item) => ({ id: item.id, ...item.data() }) as PandaMessage)),
    onError,
  );
}

/** Hide selected messages from this account only; other participants keep their copies. */
export async function deletePandaMessagesForUser(threadId: string, messageIds: string[], uid: string) {
  const ids = [...new Set(messageIds.filter(id => typeof id === 'string' && id.length > 0))].slice(0, 450);
  if (!ids.length || !uid || !threadId) return;
  const db = getPandaMeDb();
  const batch = writeBatch(db);
  ids.forEach(messageId => {
    batch.update(doc(db, 'threads', threadId, 'messages', messageId), {
      deletedForUids: arrayUnion(uid),
    });
  });
  await batch.commit();
}

/** Hide every existing message in a thread from this account, preserving other participants' copies. */
export async function clearPandaMessagesForUser(threadId: string, uid: string): Promise<string[]> {
  if (!uid || !threadId) throw new Error('Choose a conversation to clear.');
  const db = getPandaMeDb();
  const snapshot = await getDocs(collection(db, 'threads', threadId, 'messages'));
  const messageDocs = snapshot.docs;
  const pending = messageDocs.filter((message) => {
    const deletedForUids = message.data().deletedForUids;
    return !Array.isArray(deletedForUids) || !deletedForUids.includes(uid);
  });
  for (let offset = 0; offset < pending.length; offset += 450) {
    const batch = writeBatch(db);
    pending.slice(offset, offset + 450).forEach((message) => {
      batch.update(message.ref, { deletedForUids: arrayUnion(uid) });
    });
    await batch.commit();
  }
  return messageDocs.map((message) => message.id);
}

export async function togglePandaMessageReaction(
  threadId: string,
  messageId: string,
  uid: string,
  emoji: string,
) {
  const allowedReactions = ['❤️', '🔥', '🥂', '😂', '🙌'];
  if (!allowedReactions.includes(emoji)) throw new Error('This reaction is not available.');
  const db = getPandaMeDb();
  const messageRef = doc(db, 'threads', threadId, 'messages', messageId);
  await runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(messageRef);
    if (!snapshot.exists()) throw new Error('This message is no longer available.');
    const data = snapshot.data();
    const reactions = data.reactionByUid && typeof data.reactionByUid === 'object'
      && !Array.isArray(data.reactionByUid)
      ? { ...data.reactionByUid as Record<string, string> }
      : {};
    if (reactions[uid] === emoji) {
      delete reactions[uid];
    } else {
      reactions[uid] = emoji;
    }
    transaction.update(messageRef, { reactionByUid: reactions });
  });
}

export async function sendPandaMessage(
  thread: PandaThread,
  senderUid: string,
  text: string,
  type: 'text' | 'venue' | 'table_invite' = 'text',
  venue?: PandaSharedVenue,
  bookingId?: string,
) {
  const db = getPandaMeDb();
  const threadRef = doc(db, 'threads', thread.id);
  const messageRef = doc(collection(db, 'threads', thread.id, 'messages'));
  const unreadBy = thread.participantUids.filter((uid) => uid !== senderUid);
  const participantProfiles = (thread.participantProfiles || []).map((person) => ({
    uid: person.uid,
    name: person.name,
    handle: person.handle,
    avatar: person.avatar ?? null,
  }));
  const venueData = venue
    ? Object.fromEntries(Object.entries(venue).filter(([, value]) => value !== undefined))
    : undefined;
  const batch = writeBatch(db);
  batch.set(
    threadRef,
    {
      participantUids: thread.participantUids,
      participantProfiles,
      ...(thread.bookingId ? { bookingId: thread.bookingId } : {}),
      ...(thread.title ? { title: thread.title } : {}),
      lastMessage: {
        type,
        text,
        ...(venue ? { venueName: venue.name } : {}),
        ...(bookingId ? { bookingId } : {}),
      },
      unreadBy,
      updatedAt: serverTimestamp(),
    },
    { merge: true },
  );
  batch.set(messageRef, {
    senderUid,
    type,
    text: text.trim(),
    ...(venueData ? { venue: venueData } : {}),
    ...(bookingId ? { bookingId } : {}),
    createdAt: serverTimestamp(),
  });
  await batch.commit();
  const app = getApps().find((candidate) => candidate.name === 'panda-native-auth');
  const currentUser = app ? getAuth(app).currentUser : null;
  let notificationStatus = 'sender_not_authenticated';
  if (currentUser) {
    try {
      const idToken = await currentUser.getIdToken();
      const response = await fetch(`${PANDA_RUNTIME_API}/api/panda-message-notifications`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${idToken}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          action: 'send',
          threadId: thread.id,
          messageId: messageRef.id,
        }),
      });
      const result = await response.json().catch(() => ({})) as { status?: unknown };
      notificationStatus = response.ok && typeof result.status === 'string'
        ? result.status
        : typeof result.status === 'string'
          ? result.status
          : 'request_failed';
    } catch {
      // Message delivery must not fail because the optional push service is offline.
      notificationStatus = 'request_failed';
    }
  }
  return { messageId: messageRef.id, notificationStatus };
}

export async function setPandaPlanGroupReminder(bookingId: string, enabled: boolean) {
  const app = getApps().find((candidate) => candidate.name === 'panda-native-auth');
  const currentUser = app ? getAuth(app).currentUser : null;
  if (!currentUser) throw new Error('Sign in again to change shared plan reminders.');
  const idToken = await currentUser.getIdToken();
  const response = await fetch(`${PANDA_RUNTIME_API}/api/panda-plan-reminders`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${idToken}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({ action: 'schedule', bookingId, enabled }),
  });
  const result = await response.json().catch(() => ({})) as {
    status?: unknown;
    message?: unknown;
  };
  const expectedStatus = enabled ? 'scheduled' : 'disabled';
  if (!response.ok || result.status !== expectedStatus) {
    throw new Error(
      typeof result.message === 'string'
        ? result.message
        : 'Panda could not update shared plan reminders. Please try again.',
    );
  }
  return result;
}

export async function markPandaThreadRead(threadId: string, uid: string) {
  await updateDoc(doc(getPandaMeDb(), 'threads', threadId), {
    unreadBy: arrayRemove(uid),
  });
}

export type PandaCirclePulsePerson = {
  uid: string;
  name: string;
  handle: string;
  avatar?: string;
};

export type PandaCirclePulseItem = {
  id: string;
  friendUid: string;
  friendName: string;
  friendHandle: string;
  friendAvatar?: string;
  placeId: string;
  venue: Venue;
  placeName: string;
  category: string;
  neighborhood: string;
  photoUri?: string | null;
  savedAt?: unknown;
  interactions: PandaCirclePulsePerson[];
};

export function subscribePandaCirclePulse(
  friends: PandaFriend[],
  callback: (items: PandaCirclePulseItem[]) => void,
  onError?: (error: Error) => void,
): Unsubscribe {
  const db = getPandaMeDb();
  type CirclePulseRecord = Omit<PandaCirclePulseItem, 'interactions'>;
  const byFriend = new Map<string, CirclePulseRecord[]>();
  const emit = () => {
    const fresh = [...byFriend.values()]
      .flat()
      .filter((item) => {
        const timestamp = item.savedAt as { toMillis?: () => number } | undefined;
        return !timestamp?.toMillis || Date.now() - timestamp.toMillis() < 30 * 24 * 60 * 60 * 1000;
      })
      .sort((a, b) => {
        const aTime = (a.savedAt as { toMillis?: () => number } | undefined)?.toMillis?.() || 0;
        const bTime = (b.savedAt as { toMillis?: () => number } | undefined)?.toMillis?.() || 0;
        return bTime - aTime;
      });
    const grouped = new Map<string, PandaCirclePulseItem>();
    for (const record of fresh) {
      const person: PandaCirclePulsePerson = {
        uid: record.friendUid,
        name: record.friendName,
        handle: record.friendHandle,
        avatar: record.friendAvatar || undefined,
      };
      const existing = grouped.get(record.placeId);
      if (!existing) {
        grouped.set(record.placeId, {
          ...record,
          id: record.placeId,
          photoUri: record.photoUri || record.venue.photoUris?.[0]?.uri || null,
          interactions: [person],
        });
      } else if (!existing.interactions.some((interaction) => interaction.uid === person.uid)) {
        existing.interactions.push(person);
      }
    }
    callback([...grouped.values()].slice(0, 12));
  };
  const subscriptions = friends.slice(0, 12).map((friend) =>
    onSnapshot(
      query(
        collection(db, 'users', friend.uid, 'saved_venues'),
        orderBy('savedAt', 'desc'),
        limit(3),
      ),
      (snapshot) => {
        byFriend.set(
          friend.uid,
          snapshot.docs.map((item) => {
            const data = item.data();
            const venue = circlePulseVenue(item.id, data);
            return {
              id: friend.uid + ':' + item.id,
              friendUid: friend.uid,
              friendName: friend.name,
              friendHandle: friend.handle,
              friendAvatar: friend.avatar || undefined,
              placeId: item.id,
              venue,
              placeName: String(data.name || venue.name || 'A saved place'),
              category: String(data.category || venue.category || 'Place'),
              neighborhood: String(data.neighborhood || venue.neighborhood || ''),
              photoUri: typeof data.photoUri === 'string' && data.photoUri
                ? data.photoUri
                : venue.photoUris?.[0]?.uri || null,
              savedAt: data.savedAt,
            };
          }),
        );
        emit();
      },
      onError,
    ),
  );
  emit();
  return () => subscriptions.forEach((unsubscribe) => unsubscribe());
}

export function subscribePandaPromotions(
  callback: (items: PandaPromotion[]) => void,
  onError?: (error: Error) => void,
): Unsubscribe {
  const offers = query(
    collection(getPandaMeDb(), 'promotions'),
    where('active', '==', true),
    orderBy('priority', 'desc'),
    limit(12),
  );
  return onSnapshot(
    offers,
    (snapshot) =>
      callback(snapshot.docs.map((item) => ({ id: item.id, ...item.data() }) as PandaPromotion)),
    onError,
  );
}

export function subscribePandaSavedPlaces(
  uid: string,
  callback: (items: Array<{ id: string; [key: string]: unknown }>) => void,
  onError?: (error: Error) => void,
): Unsubscribe {
  const saved = query(
    collection(getPandaMeDb(), 'users', uid, 'saved_venues'),
    orderBy('savedAt', 'desc'),
    limit(30),
  );
  return onSnapshot(
    saved,
    (snapshot) => callback(snapshot.docs.map((item) => ({ id: item.id, ...item.data() }))),
    onError,
  );
}

export async function savePandaPlace(
  uid: string,
  venue: Venue,
  status: 'want-to-try' | 'visited' = 'want-to-try',
) {
  await setDoc(
    doc(getPandaMeDb(), 'users', uid, 'saved_venues', venue.id),
    {
      placeId: venue.id,
      name: venue.name,
      category: venue.category,
      neighborhood: venue.neighborhood,
      formattedAddress: venue.fullAddress,
      latitude: venue.latitude ?? null,
      longitude: venue.longitude ?? null,
      photoUri: venue.primaryPhotoPath ?? venue.photoUris?.[0]?.uri ?? null,
      status,
      savedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    },
    { merge: true },
  );
}

export async function unsavePandaPlace(uid: string, placeId: string) {
  const db = getPandaMeDb();
  await deleteDoc(doc(db, 'users', uid, 'saved_venues', placeId));
}

export async function setPandaPromotionForTable(bookingId: string, promotionId: string) {
  await updateDoc(doc(getPandaMeDb(), 'bookings', bookingId), {
    promotionId,
    updatedAt: serverTimestamp(),
  });
}

export function subscribePandaUnread(
  uid: string,
  callback: (unread: boolean) => void,
  onError?: (error: Error) => void,
): Unsubscribe {
  const db = getPandaMeDb();
  let incoming = false;
  let invite = false;
  let threadsUnread = false;
  const emit = () => callback(incoming || invite || threadsUnread);
  const a = onSnapshot(
    query(
      collection(db, 'friend_requests'),
      where('toUid', '==', uid),
      where('status', '==', 'pending'),
      limit(1),
    ),
    (s) => {
      incoming = !s.empty;
      emit();
    },
    onError,
  );
  const b = onSnapshot(
    query(
      collectionGroup(db, 'guests'),
      where('uid', '==', uid),
      where('status', '==', 'invited'),
      limit(1),
    ),
    (s) => {
      invite = !s.empty;
      emit();
    },
    onError,
  );
  const c = onSnapshot(
    query(
      collection(db, 'threads'),
      where('participantUids', 'array-contains', uid),
      orderBy('updatedAt', 'desc'),
      limit(30),
    ),
    (s) => {
      threadsUnread = s.docs.some(
        (item) => Array.isArray(item.data().unreadBy) && item.data().unreadBy.includes(uid),
      );
      emit();
    },
    onError,
  );
  return () => {
    a();
    b();
    c();
  };
}

export function snapshotItems<T extends DocumentData>(snapshot: QuerySnapshot<T>) {
  return snapshot.docs.map((item) => ({ id: item.id, ...item.data() }));
}
