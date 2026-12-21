import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { arrayUnion, collection, collectionGroup, deleteDoc, doc, getDoc, getDocs, limit, limitToLast, orderBy, query, runTransaction, serverTimestamp, setDoc, updateDoc, where, writeBatch, Timestamp } from 'firebase/firestore';

test('Panda Me rules protect profile data and allow only accepted-friend features', async () => {
  const env = await initializeTestEnvironment({
    projectId: 'demo-panda-me-pr6',
     firestore: { rules: fs.readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8') },
  });
  try {
    await env.clearFirestore();
    const alice = env.authenticatedContext('alice').firestore();
    const bob = env.authenticatedContext('bob').firestore();
    const mallory = env.authenticatedContext('mallory').firestore();
    const hidden = env.authenticatedContext('hidden').firestore();
    const charlie = env.authenticatedContext('charlie').firestore();

    const profile = (uid, name) => ({
      uid, name, handle: name.toLowerCase() + '-1234',
      handleLower: name.toLowerCase() + '-1234', avatar: null,
      displayNameLower: name.toLowerCase(), discoverable: true,
      createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
    });
    await assertSucceeds(setDoc(doc(alice, 'users', 'alice'), { name: 'Alice', handle: 'alice-1234', updatedAt: serverTimestamp() }));
    await assertSucceeds(setDoc(doc(bob, 'users', 'bob'), { name: 'Bob', handle: 'bob-1234', updatedAt: serverTimestamp() }));
    await assertSucceeds(setDoc(doc(alice, 'panda_profiles', 'alice'), profile('alice', 'Alice')));
    await assertSucceeds(setDoc(doc(bob, 'panda_profiles', 'bob'), profile('bob', 'Bob')));
    await assertSucceeds(setDoc(doc(hidden, 'panda_profiles', 'hidden'), {
      ...profile('hidden', 'Hidden'),
      discoverable: false,
    }));
    await env.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), 'panda_profiles', 'legacy'), {
        name: 'Legacy', handle: 'legacy-1234', handleLower: 'legacy-1234',
        avatar: null, displayNameLower: 'legacy', discoverable: true,
        createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
      });
    });
    const legacy = env.authenticatedContext('legacy').firestore();
    await assertSucceeds(updateDoc(doc(legacy, 'panda_profiles', 'legacy'), {
      uid: 'legacy', avatar: 'data:image/jpeg;base64,YWJj', updatedAt: serverTimestamp(),
    }));
    const refreshedLegacy = await assertSucceeds(getDoc(doc(alice, 'panda_profiles', 'legacy')));
    assert.equal(refreshedLegacy.data().avatar, 'data:image/jpeg;base64,YWJj');
    await assertFails(getDoc(doc(alice, 'panda_profiles', 'hidden')));
    await env.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), 'users', 'hidden', 'friends', 'alice'), { uid: 'alice' });
    });
    await assertSucceeds(getDoc(doc(alice, 'panda_profiles', 'hidden')));
    await assertFails(getDoc(doc(charlie, 'panda_profiles', 'hidden')));
    const handleSearch = await assertSucceeds(getDocs(query(
      collection(alice, 'panda_profiles'),
      where('discoverable', '==', true),
      where('handleLower', '>=', 'bo'),
      where('handleLower', '<=', 'bo\uf8ff'),
      limit(12),
    )));
    assert.ok(handleSearch.docs.some(profileDoc => profileDoc.id === 'bob'));
    const nameSearch = await assertSucceeds(getDocs(query(
      collection(alice, 'panda_profiles'),
      where('discoverable', '==', true),
      where('displayNameLower', '>=', 'bo'),
      where('displayNameLower', '<=', 'bo\uf8ff'),
      limit(12),
    )));
    assert.ok(nameSearch.docs.some(profileDoc => profileDoc.id === 'bob'));

    await assertSucceeds(setDoc(doc(alice, 'users', 'alice'), {
      homeAddress: { label: 'Home', formattedAddress: '1 Test Street', lat: 51.5, lng: -0.1 },
      updatedAt: serverTimestamp(),
    }, { merge: true }));
    await assertFails(getDoc(doc(bob, 'users', 'alice')));
    await assertSucceeds(getDoc(doc(alice, 'users', 'alice')));

    const requestRef = doc(collection(alice, 'friend_requests'));
    await assertSucceeds(setDoc(requestRef, {
      fromUid: 'alice', fromName: 'Alice', fromHandle: 'alice-1234', fromAvatar: null,
      toUid: 'bob', status: 'pending', createdAt: serverTimestamp(),
    }));
    await assertSucceeds(getDocs(query(
      collection(alice, 'friend_requests'),
      where('fromUid', '==', 'alice'),
      where('toUid', '==', 'bob'),
      where('status', '==', 'pending'),
      limit(1),
    )));
    await assertSucceeds(getDocs(query(
      collection(bob, 'friend_requests'),
      where('toUid', '==', 'bob'),
      where('status', '==', 'pending'),
      limit(20),
    )));
    await assertFails(getDocs(query(
      collection(mallory, 'friend_requests'),
      where('toUid', '==', 'bob'),
      where('status', '==', 'pending'),
      limit(1),
    )));
    await assertFails(getDoc(doc(mallory, 'friend_requests', requestRef.id)));

    await env.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), 'users', 'alice', 'friends', 'bob'), {
        uid: 'bob', name: 'Bob', handle: 'bob-old', avatar: null,
        requestId: requestRef.id, since: Timestamp.fromDate(new Date()),
      });
    });
    const bobRequestRef = doc(bob, 'friend_requests', requestRef.id);
    await assertSucceeds(runTransaction(bob, async (transaction) => {
      const requestSnapshot = await transaction.get(bobRequestRef);
      assert.equal(requestSnapshot.data().status, 'pending');
      transaction.update(bobRequestRef, { status: 'accepted', respondedAt: serverTimestamp() });
      transaction.set(doc(bob, 'users', 'alice', 'friends', 'bob'), {
        uid: 'bob', name: 'Bob', handle: 'bob-1234', avatar: null,
        requestId: requestRef.id, since: serverTimestamp(),
      });
      transaction.set(doc(bob, 'users', 'bob', 'friends', 'alice'), {
        uid: 'alice', name: 'Alice', handle: 'alice-1234', avatar: null,
        requestId: requestRef.id, since: serverTimestamp(),
      });
    }));
    const aliceFriend = await assertSucceeds(getDoc(doc(alice, 'users', 'alice', 'friends', 'bob')));
    const bobFriend = await assertSucceeds(getDoc(doc(bob, 'users', 'bob', 'friends', 'alice')));
    assert.equal(aliceFriend.data().uid, 'bob');
    assert.equal(bobFriend.data().uid, 'alice');
    await assertFails(updateDoc(doc(bob, 'users', 'bob', 'friends', 'alice'), {
      name: 'Forged name',
    }));
    await assertSucceeds(updateDoc(doc(alice, 'panda_profiles', 'alice'), {
      discoverable: false,
      avatar: 'data:image/jpeg;base64,YWJj',
      updatedAt: serverTimestamp(),
    }));
    const refreshedAlice = await assertSucceeds(getDoc(doc(bob, 'panda_profiles', 'alice')));
    assert.equal(refreshedAlice.data().avatar, 'data:image/jpeg;base64,YWJj');
    await assertFails(getDoc(doc(mallory, 'panda_profiles', 'alice')));

    const venueRef = doc(alice, 'users', 'alice', 'saved_venues', 'place-1');
    await assertSucceeds(setDoc(venueRef, {
      placeId: 'place-1', name: 'Panda Bistro', category: 'Restaurant', neighborhood: 'Soho',
      formattedAddress: '1 Test Street', latitude: 51.5, longitude: -0.1, photoUri: null,
      status: 'want-to-try', savedAt: serverTimestamp(), updatedAt: serverTimestamp(),
      venueData: { id: 'place-1', name: 'Panda Bistro', category: 'Restaurant', neighborhood: 'Soho' },
    }));
    await assertSucceeds(getDoc(doc(alice, 'users', 'alice', 'saved_venues', 'place-1')));
    await assertSucceeds(getDocs(query(
      collection(bob, 'users', 'alice', 'saved_venues'),
      orderBy('savedAt', 'desc'),
      limit(3),
    )));
    await assertSucceeds(getDoc(doc(bob, 'users', 'alice', 'saved_venues', 'place-1')));
    await assertSucceeds(getDoc(doc(alice, 'users', 'alice', 'saved_venues', 'place-1')));
    await assertFails(getDoc(doc(mallory, 'users', 'alice', 'saved_venues', 'place-1')));

    const thread = doc(alice, 'threads', 'table-chat');
    const group = writeBatch(alice);
    group.set(thread, {
      participantUids: ['alice', 'bob'],
      participantProfiles: [{ uid: 'alice', name: 'Alice', handle: 'alice-1234', avatar: null }, { uid: 'bob', name: 'Bob', handle: 'bob-1234', avatar: null }],
      title: 'Table at Panda Bistro', createdAt: serverTimestamp(),
      lastMessage: { type: 'table_invite', text: 'Alice invited everyone.' },
      unreadBy: ['bob'], updatedAt: serverTimestamp(),
    });
    group.set(doc(alice, 'threads', 'table-chat', 'messages', 'invite'), {
      senderUid: 'alice', type: 'table_invite', text: 'Alice invited everyone to dinner.',
      bookingId: 'plan-1', createdAt: serverTimestamp(),
    });
    await assertSucceeds(group.commit());
    await assertSucceeds(getDoc(doc(bob, 'threads', 'table-chat')));
    await assertSucceeds(getDoc(doc(bob, 'threads', 'table-chat', 'messages', 'invite')));
    const bobThreads = await assertSucceeds(getDocs(query(
      collection(bob, 'threads'),
      where('participantUids', 'array-contains', 'bob'),
      orderBy('updatedAt', 'desc'),
      limit(30),
    )));
    assert.equal(bobThreads.size, 1);
    await assertFails(getDocs(query(
      collection(mallory, 'threads'),
      where('participantUids', 'array-contains', 'alice'),
      orderBy('updatedAt', 'desc'),
      limit(30),
    )));
    await assertFails(getDoc(doc(mallory, 'threads', 'table-chat')));
    await assertFails(getDoc(doc(mallory, 'threads', 'table-chat', 'messages', 'invite')));
    await assertSucceeds(setDoc(doc(alice, 'users', 'alice', 'hidden_threads', 'table-chat'), {
      hiddenAt: serverTimestamp(),
    }));
    await assertSucceeds(getDoc(doc(alice, 'users', 'alice', 'hidden_threads', 'table-chat')));
    await assertFails(getDoc(doc(bob, 'users', 'alice', 'hidden_threads', 'table-chat')));
    await assertFails(setDoc(doc(mallory, 'users', 'alice', 'hidden_threads', 'forged'), {
      hiddenAt: serverTimestamp(),
    }));
    await assertFails(setDoc(doc(alice, 'users', 'alice', 'hidden_threads', 'bad'), {
      hiddenAt: serverTimestamp(), deletedForEveryone: true,
    }));
    await assertSucceeds(updateDoc(doc(bob, 'threads', 'table-chat', 'messages', 'invite'), {
      deletedForUids: arrayUnion('bob'),
    }));
    await assertSucceeds(getDoc(doc(alice, 'threads', 'table-chat', 'messages', 'invite')));
    await assertSucceeds(updateDoc(doc(alice, 'threads', 'table-chat', 'messages', 'invite'), {
      deletedForUids: arrayUnion('alice'),
    }));
    await assertFails(updateDoc(doc(mallory, 'threads', 'table-chat', 'messages', 'invite'), {
      deletedForUids: arrayUnion('mallory'),
    }));
    await assertSucceeds(updateDoc(doc(bob, 'threads', 'table-chat', 'messages', 'invite'), {
      reactionByUid: { bob: '🥂' },
    }));
    await assertSucceeds(updateDoc(doc(bob, 'threads', 'table-chat', 'messages', 'invite'), {
      reactionByUid: {},
    }));
    await assertFails(updateDoc(doc(bob, 'threads', 'table-chat', 'messages', 'invite'), {
      reactionByUid: { alice: '❤️' },
    }));
    await assertFails(updateDoc(doc(mallory, 'threads', 'table-chat', 'messages', 'invite'), {
      reactionByUid: { mallory: '❤️' },
    }));

    const badThread = writeBatch(mallory);
    badThread.set(doc(mallory, 'threads', 'forged'), {
      participantUids: ['mallory', 'bob'], participantProfiles: [], updatedAt: serverTimestamp(), unreadBy: [],
    });
    await assertFails(badThread.commit());

    const booking = doc(alice, 'bookings', 'plan-1');
    const plan = writeBatch(alice);
    plan.set(booking, {
      hostUid: 'alice', occasionTitle: 'Birthday', venuePlaceId: null, venueName: 'Panda Bistro', venuePhoto: null,
      venuePhotoAttribution: null,
      neighborhood: 'Soho', venueAddress: '', venueLat: null, venueLng: null,
      dateTime: Timestamp.fromDate(new Date(Date.now() + 86_400_000)), partySize: 4,
      notes: '', status: 'upcoming', source: 'manual', promotionId: null,
      guestUids: ['alice', 'bob'], createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
    });
    plan.set(doc(alice, 'bookings', 'plan-1', 'guests', 'alice'), {
      uid: 'alice', name: 'Alice', handle: 'alice-1234', avatar: null,
      status: 'going', invitedAt: serverTimestamp(), respondedAt: serverTimestamp(),
    });
    plan.set(doc(alice, 'bookings', 'plan-1', 'guests', 'bob'), {
      uid: 'bob', name: 'Bob', handle: 'bob-1234', avatar: null,
      status: 'invited', invitedAt: serverTimestamp(),
    });
    await assertSucceeds(plan.commit());
    await assertSucceeds(getDoc(doc(bob, 'bookings', 'plan-1')));
    const aliceHostedPlans = await assertSucceeds(getDocs(query(
      collection(alice, 'bookings'),
      where('hostUid', '==', 'alice'),
      orderBy('dateTime', 'asc'),
      limit(40),
    )));
    assert.equal(aliceHostedPlans.size, 1);
    await assertSucceeds(getDoc(doc(alice, 'bookings', 'plan-1', 'guests', 'bob')));
    await assertSucceeds(getDoc(doc(bob, 'bookings', 'plan-1', 'guests', 'alice')));
    await assertFails(getDoc(doc(mallory, 'bookings', 'plan-1')));
    await assertFails(getDoc(doc(mallory, 'bookings', 'plan-1', 'guests', 'bob')));
    const bobPlanGuests = await assertSucceeds(getDocs(collection(bob, 'bookings', 'plan-1', 'guests')));
    assert.equal(bobPlanGuests.size, 2);
    await assertFails(getDocs(collection(mallory, 'bookings', 'plan-1', 'guests')));
    const bobGuestRows = await assertSucceeds(getDocs(query(
      collectionGroup(bob, 'guests'),
      where('uid', '==', 'bob'),
      limit(50),
    )));
    assert.equal(bobGuestRows.size, 1);
    const aliceGuestRows = await assertSucceeds(getDocs(query(
      collectionGroup(alice, 'guests'),
      where('uid', '==', 'alice'),
      limit(50),
    )));
    assert.equal(aliceGuestRows.size, 1);
    const bobInvites = await assertSucceeds(getDocs(query(
      collectionGroup(bob, 'guests'),
      where('uid', '==', 'bob'),
      where('status', '==', 'invited'),
      limit(1),
    )));
    assert.equal(bobInvites.size, 1);
    await env.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), 'users', 'alice', 'friends', 'charlie'), {
        uid: 'charlie', name: 'Charlie', handle: 'charlie-1234', avatar: null,
      });
    });
    await assertSucceeds(updateDoc(booking, {
      guestUids: ['alice', 'bob', 'charlie'],
      threadId: 'table-chat',
      updatedAt: serverTimestamp(),
    }));
    await assertSucceeds(setDoc(doc(alice, 'bookings', 'plan-1', 'guests', 'charlie'), {
      uid: 'charlie', name: 'Charlie', handle: 'charlie-1234', avatar: null,
      status: 'invited', invitedAt: serverTimestamp(),
    }));
    await assertSucceeds(updateDoc(doc(alice, 'threads', 'table-chat'), {
      participantUids: ['alice', 'bob', 'charlie'],
      participantProfiles: [
        { uid: 'alice', name: 'Alice', handle: 'alice-1234', avatar: null },
        { uid: 'bob', name: 'Bob', handle: 'bob-1234', avatar: null },
        { uid: 'charlie', name: 'Charlie', handle: 'charlie-1234', avatar: null },
      ],
      bookingId: 'plan-1',
      lastMessage: { type: 'table_invite', text: 'Alice invited Charlie.' },
      unreadBy: ['bob', 'charlie'],
      updatedAt: serverTimestamp(),
    }));
    await assertSucceeds(setDoc(doc(alice, 'threads', 'table-chat', 'messages', 'invite-charlie'), {
      senderUid: 'alice', type: 'table_invite', text: 'Alice invited Charlie to dinner.',
      bookingId: 'plan-1', createdAt: serverTimestamp(),
    }));
    await assertSucceeds(getDoc(doc(charlie, 'threads', 'table-chat')));
    await assertSucceeds(getDoc(doc(charlie, 'threads', 'table-chat', 'messages', 'invite-charlie')));
    // A guest can reply to the linked plan and mark it read, without re-linking it.
    const guestThread = doc(bob, 'threads', 'table-chat');
    const reply = writeBatch(bob);
    reply.set(guestThread, {
      participantUids: ['alice', 'bob', 'charlie'], bookingId: 'plan-1',
      participantProfiles: (await getDoc(guestThread)).data().participantProfiles,
      lastMessage: {type: 'text', text: 'Hello'}, unreadBy: ['alice', 'charlie'], updatedAt: serverTimestamp(),
    }, {merge: true});
    reply.set(doc(bob, 'threads', 'table-chat', 'messages', 'reply'), {
      senderUid: 'bob', type: 'text', text: 'Hello', createdAt: serverTimestamp(),
    });
    await assertSucceeds(reply.commit());
    assert.equal((await getDoc(doc(alice, 'threads', 'table-chat', 'messages', 'reply'))).data().text, 'Hello');
    await assertSucceeds(updateDoc(doc(charlie, 'threads', 'table-chat'), {unreadBy: ['alice']}));
    await assertFails(updateDoc(guestThread, {bookingId: 'plan-2'}));
    await assertFails(updateDoc(guestThread, {participantUids: ['alice','bob']}));
    await assertFails(updateDoc(doc(mallory, 'threads', 'table-chat'), {unreadBy: []}));
    const guestPlans = await assertSucceeds(getDocs(query(collectionGroup(bob, 'guests'), where('uid', '==', 'bob'), limit(50))));
    assert.ok(guestPlans.docs.some(d => d.ref.parent.parent.id === 'plan-1'));
    await assertSucceeds(getDoc(doc(bob, 'bookings', 'plan-1')));
    // Direct chats use a separate, sorted pair ID. Verify both directions after a fresh read.
    for (const [from, to, sender, recipient] of [[alice,bob,'alice','bob'], [bob,alice,'bob','alice']]) {
      const pair = [sender, recipient].sort();
      const id = pair.join('__');
      const dm = writeBatch(from);
      dm.set(doc(from, 'threads', id), {participantUids: pair, participantProfiles: [sender,recipient].map(uid=>({uid})), lastMessage:{type:'text',text:'Hello'}, unreadBy:[recipient],updatedAt:serverTimestamp()}, {merge:true});
      dm.set(doc(from, 'threads', id, 'messages', sender), {senderUid:sender,type:'text',text:'Hello',createdAt:serverTimestamp()});
      await assertSucceeds(dm.commit());
      const inbox = await assertSucceeds(getDocs(query(collection(to, 'threads', id, 'messages'),orderBy('createdAt','desc'),limit(50))));
      assert.ok(inbox.docs.some(d => d.data().senderUid === sender));
    }
    // Share a saved place through both chat paths and verify what the recipient reads.
    const place = {placeId: 'place-1', name: 'Café Å', category: 'Restaurant', neighborhood: 'Stockholm',
      fullAddress: 'Example 1, Stockholm', rating: '4.7', price: '££', openNow: true,
      latitude: 59.3, longitude: 18.0, source: 'google_places', website: 'https://example.com'};
    for (const threadId of ['alice__bob', 'table-chat']) {
      const ref = doc(bob, 'threads', threadId);
      const current = (await getDoc(ref)).data();
      const share = writeBatch(bob);
      const text = 'Thought you might like ' + place.name + '.';
      share.set(ref, {
        participantUids: current.participantUids, participantProfiles: current.participantProfiles,
        ...(current.bookingId ? {bookingId: current.bookingId} : {}),
        ...(current.title ? {title: current.title} : {}),
        lastMessage: {type: 'venue', text, venueName: place.name},
        unreadBy: current.participantUids.filter(id => id !== 'bob'), updatedAt: serverTimestamp(),
      }, {merge: true});
      share.set(doc(bob, 'threads', threadId, 'messages', 'shared-place'), {
        senderUid: 'bob', type: 'venue', text, venue: place, createdAt: serverTimestamp(),
      });
      await assertSucceeds(share.commit());
      const received = await assertSucceeds(getDoc(doc(alice, 'threads', threadId, 'messages', 'shared-place')));
      assert.deepEqual(received.data().venue, place);
      await assertFails(getDoc(doc(mallory, 'threads', threadId, 'messages', 'shared-place')));
    }
    // Older cleared messages must not occupy the first 100 slots and hide a new share.
    await env.withSecurityRulesDisabled(async context => {
      const db = context.firestore();
      const oldMessages = writeBatch(db);
      for (let i = 0; i < 101; i++) {
        oldMessages.set(doc(db, 'threads', 'alice__bob', 'messages', 'cleared-' + i), {
          senderUid: 'alice', type: 'text', text: 'Cleared history',
          deletedForUids: ['alice', 'bob'], createdAt: Timestamp.fromMillis(1000 + i),
        });
      }
      await oldMessages.commit();
    });
    for (const [reader, uid] of [[alice, 'alice'], [bob, 'bob']]) {
      const messagesRef = collection(reader, 'threads', 'alice__bob', 'messages');
      const oldest = await assertSucceeds(getDocs(query(messagesRef, orderBy('createdAt', 'asc'), limit(100))));
      assert.equal(oldest.docs.some(message => message.id === 'shared-place'), false);
      const latest = await assertSucceeds(getDocs(query(messagesRef, orderBy('createdAt', 'asc'), limitToLast(100))));
      const visible = latest.docs.filter(message => !message.data().deletedForUids?.includes(uid));
      assert.ok(visible.some(message => message.id === 'shared-place' && message.data().venue?.placeId === place.placeId));
    }

    await assertFails(updateDoc(doc(mallory, 'bookings', 'plan-1'), {
      guestUids: ['alice', 'bob', 'charlie', 'mallory'],
      updatedAt: serverTimestamp(),
    }));
    await assertFails(getDocs(query(
      collectionGroup(mallory, 'guests'),
      where('uid', '==', 'bob'),
      where('status', '==', 'invited'),
      limit(1),
    )));
    await assertSucceeds(updateDoc(doc(bob, 'bookings', 'plan-1', 'guests', 'bob'), {
      status: 'going', respondedAt: serverTimestamp(),
    }));
    await assertFails(updateDoc(booking, { partySize: 3.5, updatedAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(booking, { occasionTitle: 'Anniversary', updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(booking, { occasionTitle: 'A'.repeat(81), updatedAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(booking, { partySize: 3, updatedAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(booking, { status: 'cancelled', updatedAt: serverTimestamp() }));
    await assertSucceeds(deleteDoc(doc(alice, 'users', 'alice', 'friends', 'bob')));
    await assertFails(deleteDoc(doc(alice, 'users', 'bob', 'friends', 'alice')));
  } finally {
    await env.cleanup();
  }
});

test('legacy guest IDs still grant only listed guests access to a shared plan', async () => {
  const env = await initializeTestEnvironment({
    projectId: 'demo-panda-me-legacy-guest',
    firestore: { rules: fs.readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8') },
  });
  try {
    await env.clearFirestore();
    const bob = env.authenticatedContext('bob').firestore();
    const mallory = env.authenticatedContext('mallory').firestore();
    await env.withSecurityRulesDisabled(async (context) => {
      const admin = context.firestore();
      await setDoc(doc(admin, 'bookings', 'plan-legacy'), {
        hostUid: 'alice', guestUids: ['alice', 'bob'],
      });
      await setDoc(doc(admin, 'bookings', 'plan-legacy', 'guests', 'legacy-bob-row'), {
        uid: 'bob', name: 'Bob', handle: 'bob-1234', avatar: null, status: 'invited',
      });
    });
    await assertSucceeds(getDoc(doc(bob, 'bookings', 'plan-legacy')));
    const guestRows = await assertSucceeds(getDocs(query(
      collectionGroup(bob, 'guests'),
      where('uid', '==', 'bob'),
      limit(50),
    )));
    assert.equal(guestRows.size, 1);
    assert.equal(guestRows.docs[0].id, 'legacy-bob-row');
    await assertFails(getDoc(doc(mallory, 'bookings', 'plan-legacy')));
  } finally {
    await env.cleanup();
  }
});
