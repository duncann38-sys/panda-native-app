import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const pandaMe = fs.readFileSync(new URL('../app/(tabs)/panda-me.tsx', import.meta.url), 'utf8');
const profile = fs.readFileSync(new URL('../app/(tabs)/profile.tsx', import.meta.url), 'utf8');
const tabs = fs.readFileSync(new URL('../app/(tabs)/_layout.tsx', import.meta.url), 'utf8');
const map = fs.readFileSync(new URL('../app/(tabs)/map.tsx', import.meta.url), 'utf8');
const root = fs.readFileSync(new URL('../app/_layout.tsx', import.meta.url), 'utf8');
const pandaMeData = fs.readFileSync(new URL('../utils/panda-me-firestore.ts', import.meta.url), 'utf8');
const bookingsRoute = fs.readFileSync(new URL('../app/bookings.tsx', import.meta.url), 'utf8');
const bookingHistory = fs.readFileSync(new URL('../components/BookingHistoryScreen.tsx', import.meta.url), 'utf8');
const venuePicker = fs.readFileSync(new URL('../components/PandaMeVenueSearch.tsx', import.meta.url), 'utf8');
const venueSearch = fs.readFileSync(new URL('../utils/panda-me-venue-search.ts', import.meta.url), 'utf8');
const messagesSheet = fs.readFileSync(new URL('../components/PandaMessagesSheet.tsx', import.meta.url), 'utf8');
const planCards = fs.readFileSync(new URL('../components/PandaMePlanCards.tsx', import.meta.url), 'utf8');
const bookingReminders = fs.readFileSync(new URL('../utils/booking-reminders.ts', import.meta.url), 'utf8');
const reminderControl = fs.readFileSync(new URL('../components/PandaPlanReminderControl.tsx', import.meta.url), 'utf8');
const alertErrors = fs.readFileSync(new URL('../utils/message-alert-errors.ts', import.meta.url), 'utf8');
const photoCarousel = fs.readFileSync(new URL('../components/VenuePhotoCarousel.tsx', import.meta.url), 'utf8');
const profileAvatar = fs.readFileSync(new URL('../utils/profile-avatar.ts', import.meta.url), 'utf8');

test('table plans use the live venue input and show validation inline', () => {
  assert.match(pandaMe, /venueNameRef\.current\.trim\(\)/);
  assert.match(pandaMe, /onChangeText=\{\(value\) => \{\s*venueNameRef\.current = value;/);
  assert.match(pandaMe, /tableValidationError/);
  assert.match(pandaMe, /DateTimePicker/);
  assert.match(pandaMe, /<PandaMeVenueSearch/);
});

test('Plan venue results use Discovery search and cards without changing Discovery', () => {
  assert.match(venueSearch, /venuesOnly:\s*true/);
  assert.match(venueSearch, /queryWithArea/);
  assert.match(venuePicker, /<DiscoverVenueCard/);
  assert.match(venuePicker, /onToggleSaved=\{\(\) => onToggleSaved\(venue\)\}/);
  assert.match(venuePicker, /activitySurface="saved"/);
  assert.match(pandaMe, /savedIds=\{savedIds\}/);
});

test('Panda Me permission notices identify which account section failed', () => {
  assert.match(pandaMe, /reportPandaMeSourceError\('your plans'\)/);
  assert.match(pandaMe, /could not sync \$\{source\}\$\{sourceDetail\}; Firestore denied access/);
});

test('My Favourites live in Panda Me and use the same real venue cards as saved listings', () => {
  assert.match(pandaMe, /title="My Favourites"/);
  assert.match(pandaMe, /savedSyncError/);
  assert.match(pandaMe, /<SuggestionRow/);
  assert.match(pandaMe, /buildLiveSavedVenue/);
  assert.doesNotMatch(profile, /title="Saved places"/);
});

test('a friend-saved place opens its venue card rather than sending the user to the map', () => {
  assert.match(pandaMe, /testID=\{`circle-saved-\$\{item\.placeId\}`\}/);
  assert.match(pandaMe, /pathname: '\/venue\/\[id\]'[\s\S]*?venueData: JSON\.stringify\(item\.venue\)/);
  assert.doesNotMatch(pandaMe, /onPress=\{\(\) => openPandaMap\(\)\}\s+style=\{styles\.pulseRow\}/);
});

test('incoming Panda messages use a sound/vibration channel and tap through to the right chat', () => {
  assert.match(root, /setNotificationChannelAsync\('panda-messages'/);
  assert.match(root, /notificationType === 'PANDA_MESSAGE'/);
  assert.match(root, /messageThreadId: threadId, notificationMessageId: messageId/);
  assert.match(pandaMe, /handledMessageNotification/);
  assert.match(pandaMe, /setActiveThread\(thread\);\s*setMessagesOpen\(true\)/);
  assert.match(pandaMeData, /api\/panda-message-notifications/);
  assert.match(profile, /Friend message alerts/);
  assert.match(profile, /Test message alert/);
});

test('the dedicated map tab is hidden and Panda Me can return from global map search', () => {
  assert.match(tabs, /name="map" options=\{\{ href: null \}\}/);
  assert.match(map, /Search places, food or areas|Searching Google Maps/);
  assert.match(map, /returnTo === 'panda-me'/);
});

test('the approved Messages screen is wired to live conversations and plans', () => {
  assert.match(pandaMe, /<PandaMessagesSheet/);
  assert.match(messagesSheet, /PANDA MESSAGES/);
  assert.match(messagesSheet, /FlatList/);
  assert.match(messagesSheet, /onBackToInbox/);
  assert.match(messagesSheet, /message\.bookingId/);
  assert.match(messagesSheet, /onOpenVenue\(message\.venue!\)/);
});

test('Panda Me keeps Maps compact and uses real venue plan cards', () => {
  assert.match(pandaMe, /testID="panda-me-open-maps"/);
  assert.match(pandaMe, /<PandaMePlanCards/);
  assert.doesNotMatch(pandaMe, /EXPLORE WITH GOOGLE/);
  assert.match(planCards, /aspectRatio: 2\.55/);
  assert.match(planCards, /subscribePandaBookingGuests/);
  assert.match(planCards, /Uber there/);
  assert.match(planCards, /Cancel plan/);
});

test('Panda Messages supports participant reactions, inbox tabs and emoji input', () => {
  assert.match(messagesSheet, /QUICK_REACTIONS/);
  assert.match(messagesSheet, /messages-tab-friends/);
  assert.match(messagesSheet, /messages-tab-venues/);
  assert.match(messagesSheet, /emojiPickerOpen/);
  assert.match(messagesSheet, /message-more-reactions-/);
  assert.match(messagesSheet, /canJoinPlan/);
  assert.match(messagesSheet, /Direct concierge chat with partner venues/);
  assert.match(pandaMeData, /togglePandaMessageReaction/);
  assert.match(pandaMeData, /venuePhotoAttribution/);
});

test('editing a plan adds new guests, sends an invite, and reports push delivery status', () => {
  assert.match(pandaMe, /selectedGuests\.filter\([\s\S]*?editingTable\.guestUids/);
  assert.match(pandaMe, /addPandaGuestsToTable\(/);
  assert.match(pandaMe, /invitationDeliveryCopy/);
  assert.match(pandaMe, /notificationStatus/);
  assert.match(pandaMeData, /export async function addPandaGuestsToTable/);
  assert.match(pandaMeData, /sendPandaMessage\([\s\S]*?'table_invite'/);
  assert.match(pandaMeData, /api\/panda-message-notifications/);
});

test('plans keep occasion titles separate and link guests to the group conversation', () => {
  assert.match(pandaMe, /OCCASION TITLE \(OPTIONAL\)/);
  assert.match(pandaMe, /onOpenMessages=\{openPlanMessages\}/);
  assert.match(pandaMe, /Plan updated: \$\{planLabel\}/);
  assert.match(pandaMeData, /occasionTitle\?: string/);
  assert.match(planCards, /Open group messages/);
  assert.match(planCards, /table\.occasionTitle \|\| table\.venueName/);
  assert.match(messagesSheet, /currentPlan\.occasionTitle/);
});

test('plan reminders use compact controls and include the occasion in alert text', () => {
  assert.match(reminderControl, /compactSwitch/);
  assert.match(bookingReminders, /table\.occasionTitle/);
  assert.match(reminderControl, /Remind everyone/);
  assert.match(pandaMeData, /api\/panda-plan-reminders/);
  assert.match(root, /PANDA_PLAN_REMINDER/);
});

test('friend requests can be accepted without a composite index and friends can be removed', () => {
  const incomingRequests = pandaMeData
    .split('export function subscribeIncomingPandaRequests')[1]
    ?.split('export async function respondToPandaRequest')[0] || '';
  assert.doesNotMatch(incomingRequests, /orderBy/);
  assert.match(incomingRequests, /items\.sort/);
  assert.match(pandaMeData, /export async function deletePandaFriend/);
  assert.match(pandaMe, /friend-request-accept-/);
  assert.match(pandaMe, /Friend added/);
  assert.match(pandaMe, /remove-friend-/);
  assert.match(pandaMe, /confirmRemoveFriend/);
  assert.match(pandaMe, /Existing chats and plans will remain/);
});

test('Panda Messages shares saved venue cards and hides deleted conversations per account', () => {
  assert.match(messagesSheet, /accessibilityLabel="Share a venue"/);
  assert.match(messagesSheet, /messages-share-venue-/);
  assert.match(messagesSheet, /onShareVenue\(venue\)/);
  assert.match(messagesSheet, /<GestureHandlerRootView style=\{styles\.inboxGestureRoot\}>/);
  assert.match(messagesSheet, /<Swipeable/);
  assert.match(messagesSheet, /friction=\{1\}/);
  assert.match(messagesSheet, /rightThreshold=\{32\}/);
  assert.match(messagesSheet, /Swipe left to reveal the delete action/);
  assert.match(messagesSheet, /onHideThread\(thread\)/);
  assert.match(pandaMeData, /subscribePandaHiddenThreads/);
  assert.match(pandaMeData, /hidePandaThreadForUser/);
  assert.match(pandaMe, /hiddenThreads=\{hiddenThreads\}/);
});

test('plan cards show guest names and find an on-demand venue photo when available', () => {
  assert.match(planCards, /With \$\{companionNames/);
  assert.match(planCards, /resolvedPlanPhotos/);
  assert.match(planCards, /tables\.slice\(0, 3\)/);
  assert.match(planCards, /requestedPlanPhotoIds/);
  assert.match(planCards, /\/photos\?limit=1/);
  assert.match(planCards, /resolvePhotoUri/);
  assert.match(pandaMe, /venuePhotosByPlaceId=\{venuePhotosByPlaceId\}/);
});

test('home address stays in Profile Settings while Panda Me keeps the Uber shortcut data', () => {
  assert.doesNotMatch(pandaMe, /YOUR HOME|styles\.homeCard|visible=\{homeOpen\}/);
  assert.match(profile, /title="Home for Uber"/);
  assert.match(pandaMe, /onSetHome=\{goToHomeSettings\}/);
  assert.match(pandaMe, /profilePreferenceStore\.read\(uid\)/);
  assert.match(pandaMe, /subscribePandaProfile\(\s*account\.uid/);
  assert.doesNotMatch(pandaMe, /setHome\(data\.homeAddress\)/);
});

test('confirmed bookings open a dedicated history screen', () => {
  assert.doesNotMatch(pandaMe, /BookingHistorySection|panda-me-bookings-section|scrollToBookings|showBookings/);
  assert.match(pandaMe, /onPress=\{\(\) => router\.push\('\/bookings'\)\}/);
  assert.match(bookingsRoute, /<BookingHistoryScreen \/>/);
  assert.match(bookingHistory, /export function BookingHistorySection/);
  assert.match(bookingHistory, /export function BookingHistoryScreen/);
});

test('profile photo changes sync to Panda Me and conversation profiles', () => {
  assert.match(profileAvatar, /ImageManipulator\.manipulateAsync/);
  assert.match(profile, /savePandaProfileAvatar\(account\.uid, sharedAvatar\)/);
  assert.match(pandaMeData, /subscribePandaProfile/);
  assert.match(pandaMeData, /oldPublic\.uid !== uid/);
  assert.match(pandaMeData, /subscribePandaFriends/);
  assert.match(messagesSheet, /senderProfilesByUid\.get\(message\.senderUid\)/);
  assert.match(tabs, /subscribePandaProfile/);
});

test('legacy local profile photos backfill only when the shared avatar is missing', () => {
  assert.match(profileAvatar, /shouldBackfillProfileAvatar/);
  assert.match(profileAvatar, /prepareSharedProfileAvatar/);
  assert.match(pandaMe, /profilePreferenceStore\.read\(uid\)/);
  assert.match(pandaMe, /profileCloudReadyUid !== uid/);
  assert.match(pandaMe, /syncPandaProfileAvatarIfMissing\(uid, sharedAvatar\)/);
  assert.match(pandaMeData, /existingAvatar\.trim\(\)\) return existingAvatar/);
  assert.match(pandaMe, /localProfileAvatar && localProfileAvatar\.uid === account\?\.uid/);
});

test('Panda Messages can clear all messages for the current account only', () => {
  assert.match(pandaMeData, /export async function clearPandaMessagesForUser/);
  assert.match(pandaMeData, /getDocs\(collection\(db, 'threads', threadId, 'messages'\)\)/);
  assert.match(pandaMeData, /deletedForUids: arrayUnion\(uid\)/);
  assert.match(pandaMeData, /offset \+= 450/);
  assert.match(pandaMe, /All messages will be hidden only from your account/);
  assert.match(messagesSheet, /onClearConversation/);
  assert.match(messagesSheet, /testID="messages-clear-conversation"/);
});

test('duplicate friend requests stay pending instead of showing a sync failure', () => {
  assert.match(pandaMeData, /'already_pending'/);
  assert.match(pandaMe, /Your request to \$\{person\.name\} is still waiting for a response/);
  assert.match(pandaMe, /subscribeOutgoingPandaRequests/);
});

test('plans can be created in a conversation with guests, directions, and reminders', () => {
  assert.match(messagesSheet, /testID="messages-plan-table"/);
  assert.match(pandaMe, /planTableInConversation/);
  assert.match(pandaMe, /inviteThread: conversationPlanThread/);
  assert.match(messagesSheet, /subscribePandaBookingGuests/);
  assert.match(messagesSheet, /onOpenDirections\(currentPlan\)/);
  assert.match(messagesSheet, /<PandaPlanReminderControl table=\{currentPlan\} \/>/);
  assert.match(bookingReminders, /pandaPlanReminderBooking/);
  assert.match(bookingReminders, /day-before/);
  assert.match(reminderControl, /1 day and 2 hours before/);
  assert.match(planCards, /testID="plan-directions"/);
});

test('restaurant shares preserve useful venue details without saving photos', () => {
  assert.match(pandaMe, /category: venue\.type \|\| venue\.feature \|\| venue\.category/);
  assert.match(messagesSheet, /venue\.rating/);
  assert.match(messagesSheet, /venue\.phone/);
  assert.match(messagesSheet, /venue\.website/);
  assert.match(messagesSheet, /venue\.fullAddress/);
  assert.doesNotMatch(pandaMe, /photoUri,\s*photoAttribution/);
});

test('shared plans show a swipeable multi-photo gallery with photo credits', () => {
  assert.match(messagesSheet, /function PlanPhotoGallery/);
  assert.match(messagesSheet, /photos\?limit=5/);
  assert.match(messagesSheet, /<VenuePhotoCarousel/);
  assert.match(messagesSheet, /prefetchAdjacentPhotos/);
  assert.match(messagesSheet, /Photo: \{activePhoto\.attribution\}/);
  assert.match(photoCarousel, /pagingEnabled/);
  assert.match(photoCarousel, /cachePolicy="memory"/);
  assert.match(photoCarousel, /onIndexChange\?\.\(next\)/);
});

test('Share a place shows on-demand photos and opens booking history from View plans', () => {
  assert.match(messagesSheet, /onViewableItemsChanged=\{onShareVenueViewableItemsChanged\}/);
  assert.match(messagesSheet, /photos\?limit=1/);
  assert.match(messagesSheet, /cachePolicy="memory"/);
  assert.match(messagesSheet, /testID="messages-share-view-plans"/);
  assert.match(pandaMe, /onOpenBookingsHistory=\{\(\) => \{[\s\S]*?router\.push\('\/bookings'\)/);
});

test('Android Firebase installation failures show actionable setup guidance', () => {
  assert.match(alertErrors, /FIS_AUTH_ERROR/);
  assert.match(profile, /getMessageAlertFailureMessage\(failure, 'Panda could not update weekly alerts\.'/);
});

test('Circle Pulse groups friends and shows venue photos, type, and the people who saved it', () => {
  assert.match(pandaMeData, /grouped\.get\(record\.placeId\)/);
  assert.match(pandaMeData, /existing\.interactions\.push\(person\)/);
  assert.match(pandaMe, /pulseCuisineBadge/);
  assert.match(pandaMe, /item\.interactions\.slice\(0, 3\)/);
  assert.match(pandaMe, /circlePulseSavedByLabel/);
  assert.match(pandaMe, /fetchPandaVenuePhoto\(item\.placeId, item\.placeName/);
});

test('shared venue cards include a photo, cuisine type, and full street address', () => {
  assert.match(messagesSheet, /venue\.photoUri/);
  assert.match(messagesSheet, /venue\.fullAddress/);
  assert.match(messagesSheet, /venue\.type \|\| venue\.category/);
  assert.match(messagesSheet, /isVisible \|\| photoRequestFinished/);
  assert.match(messagesSheet, /\/photos\?limit=1/);
  assert.match(pandaMe, /fullAddress: venue\.fullAddress \|\| venue\.neighborhood/);
  assert.doesNotMatch(pandaMe, /photoUri,\s*photoAttribution/);
});
