/**
 * Cloud House Sync Repository (Firestore + deterministic in-memory test double)
 * and `CloudSyncController` wiring Google SSO, Guest-to-Cloud promotion, family invites,
 * `Owner`/`Editor`/`Viewer` RBAC, and debounced live room synchronization to `PlannerStore`.
 */

import { AuthStatus, HouseRole, StoreEvent, SyncStatus } from '../domain/enums.js';
import {
  buildInitialHouseBatchPayloads,
  buildInvitePayload,
  buildUserProfilePayload,
  canAdministerHouse,
  canEditHouseDesign,
  DEFAULT_DISPLAY_NAME,
  DEFAULT_FLOOR_ID,
  DEFAULT_HOUSE_NAME,
  DEFAULT_ROOM_ID,
  deserializeCloudRoomLayout,
  extractSharedHouseIdFromSearch,
  isValidAssignableInviteRole,
  maskEmailForDisplay,
  normalizeInviteEmail,
  parseHouseSummary,
  sanitizeDisplayName,
  sanitizeHouseName,
  sanitizeSharedHouseId,
  serializeRoomForCloud,
} from '../domain/householdModel.js';
import { validateAndClampRoomScan } from '../domain/roomScan.js';
import { getFirebaseServices, purgeFirebaseSession } from './firebaseClient.js';

export const LIVE_SYNC_DEBOUNCE_MS = 450;

/**
 * @typedef {Object} CloudUserSession
 * @property {string} uid
 * @property {string} displayName
 * @property {string} maskedEmail
 * @property {string | null} normalizedEmail
 * @property {boolean} emailVerified
 */

/**
 * @typedef {Object} CloudSavedScanEntry
 * @property {string} scanId
 * @property {string} roomId
 * @property {string} floorId
 * @property {string} deviceModel
 * @property {string} sourceMode
 * @property {Record<string, unknown>} bundle
 */

/**
 * @typedef {Object} ActiveHouseSubscriptionCallbacks
 * @property {boolean} isOwner
 * @property {(snapshot: { cfg: import('../domain/roomConfig.js').RoomConfig, furniture: import('../domain/furnitureCatalog.js').FurnitureItem[], updatedByUid: string | null, hasPendingWrites: boolean } | null) => void} onRoomSnapshot
 * @property {(scans: CloudSavedScanEntry[]) => void} onScansSnapshot
 * @property {(invites: import('../domain/householdModel.js').HouseInviteSummary[]) => void} onInvitesSnapshot
 * @property {(errorMessage: string) => void} [onError]
 */

/**
 * @typedef {Object} CloudHouseRepository
 * @property {(onUser: (user: CloudUserSession | null) => void, onError?: (msg: string) => void) => (() => void)} subscribeAuthState
 * @property {() => Promise<CloudUserSession | null>} signInWithGoogle
 * @property {() => Promise<void>} signOutAndPurge
 * @property {(forceRefresh?: boolean) => Promise<string | null>} getIdToken
 * @property {(uid: string) => Promise<{ defaultHouseId: string | null } | null>} getUserProfile
 * @property {(uid: string, patch: { displayName: string, theme?: string, snapInches?: number, defaultHouseId?: string | null }) => Promise<void>} upsertUserProfile
 * @property {(params: { uid: string, normalizedEmail: string | null, emailVerified: boolean, displayName: string, directHouseId: string | null }) => Promise<string[]>} claimPendingInvites
 * @property {(uid: string, onHouses: (houses: import('../domain/householdModel.js').CloudHouseSummary[]) => void, onError?: (msg: string) => void) => (() => void)} subscribeUserHouses
 * @property {(params: { uid: string, displayName: string, houseName: string, roomConfig: import('../domain/roomConfig.js').RoomConfig, furnitureItems: ReadonlyArray<import('../domain/furnitureCatalog.js').FurnitureItem> }) => Promise<string>} createHouseWithInitialLayout
 * @property {(houseId: string, callbacks: ActiveHouseSubscriptionCallbacks) => (() => void)} subscribeActiveHouseBundle
 * @property {(params: { houseId: string, roomId?: string, uid: string, roomConfig: import('../domain/roomConfig.js').RoomConfig, furnitureItems: ReadonlyArray<import('../domain/furnitureCatalog.js').FurnitureItem> }) => Promise<void>} saveRoomLayout
 * @property {(params: { houseId: string, houseName: string, ownerUid: string, email: string, role: 'editor' | 'viewer' }) => Promise<import('../domain/householdModel.js').HouseInviteSummary>} createOrUpdateInvite
 * @property {(params: { houseId: string, email: string }) => Promise<void>} revokeInvite
 * @property {(params: { houseId: string, targetUid: string, ownerUid: string, newRole: 'editor' | 'viewer' }) => Promise<void>} updateMemberRole
 * @property {(params: { houseId: string, targetUid: string, ownerUid: string }) => Promise<void>} removeMember
 */

/**
 * @typedef {Object} CloudSyncState
 * @property {import('../domain/enums.js').AuthStatusValue} authStatus
 * @property {import('../domain/enums.js').SyncStatusValue} syncStatus
 * @property {CloudUserSession | null} user
 * @property {import('../domain/householdModel.js').CloudHouseSummary[]} houses
 * @property {import('../domain/householdModel.js').CloudHouseSummary | null} activeHouse
 * @property {import('../domain/householdModel.js').HouseInviteSummary[]} pendingInvites
 * @property {CloudSavedScanEntry[]} cloudScans
 * @property {string | null} errorMessage
 */

/**
 * Converts a Firebase Auth `User` into a PII-masked `CloudUserSession`.
 * @param {import('firebase/auth').User | null} firebaseUser
 * @returns {CloudUserSession | null}
 */
function toCloudUserSession(firebaseUser) {
  if (!firebaseUser) {
    return null;
  }
  const normalizedEmail = normalizeInviteEmail(firebaseUser.email ?? '');
  const maskedEmail = maskEmailForDisplay(firebaseUser.email ?? '');
  const fallbackName =
    normalizedEmail && normalizedEmail.includes('@')
      ? sanitizeDisplayName(normalizedEmail.split('@')[0], DEFAULT_DISPLAY_NAME)
      : DEFAULT_DISPLAY_NAME;
  return {
    uid: firebaseUser.uid,
    displayName: sanitizeDisplayName(firebaseUser.displayName, fallbackName),
    maskedEmail,
    normalizedEmail,
    emailVerified: Boolean(firebaseUser.emailVerified),
  };
}

/**
 * Parses a raw invite document into a PII-masked `HouseInviteSummary`.
 * @param {string} docId
 * @param {unknown} raw
 * @param {string} fallbackHouseId
 * @returns {import('../domain/householdModel.js').HouseInviteSummary | null}
 */
function parseInviteDoc(docId, raw, fallbackHouseId) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  const record = /** @type {Record<string, unknown>} */ (raw);
  const email = normalizeInviteEmail(typeof record.email === 'string' ? record.email : docId);
  if (!email || !isValidAssignableInviteRole(record.role)) {
    return null;
  }
  return {
    email,
    maskedEmail: maskEmailForDisplay(email),
    role: record.role,
    houseId: typeof record.houseId === 'string' ? record.houseId : fallbackHouseId,
    houseName: sanitizeHouseName(record.houseName),
    invitedByUid: typeof record.invitedByUid === 'string' ? record.invitedByUid : '',
  };
}

/**
 * Parses a raw `/houses/{houseId}/scans/{scanId}` document into a `CloudSavedScanEntry`.
 * @param {string} scanId
 * @param {unknown} raw
 * @returns {CloudSavedScanEntry | null}
 */
function parseCloudScanDoc(scanId, raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  const record = /** @type {Record<string, unknown>} */ (raw);
  if (!record.bundle || typeof record.bundle !== 'object' || Array.isArray(record.bundle)) {
    return null;
  }
  return {
    scanId,
    roomId: typeof record.roomId === 'string' ? record.roomId : DEFAULT_ROOM_ID,
    floorId: typeof record.floorId === 'string' ? record.floorId : DEFAULT_FLOOR_ID,
    deviceModel: typeof record.deviceModel === 'string' ? record.deviceModel : 'Android ARCore',
    sourceMode: typeof record.sourceMode === 'string' ? record.sourceMode : 'arcore_depth_fused',
    bundle: /** @type {Record<string, unknown>} */ (record.bundle),
  };
}

/**
 * Production Firebase Auth + Cloud Firestore repository strictly enforcing `firestore.rules`.
 * @implements {CloudHouseRepository}
 */
export class FirestoreCloudHouseRepository {
  /**
   * @param {(user: CloudUserSession | null) => void} onUser
   * @param {(msg: string) => void} [onError]
   * @returns {() => void}
   */
  subscribeAuthState(onUser, onError) {
    let cancelled = false;
    /** @type {(() => void) | null} */
    let unsubscribe = null;

    void getFirebaseServices()
      .then(({ auth, authMod }) => {
        if (cancelled) {
          return;
        }
        unsubscribe = authMod.onAuthStateChanged(
          auth,
          (user) => {
            if (!cancelled) {
              onUser(toCloudUserSession(user));
            }
          },
          () => {
            if (!cancelled) {
              onError?.('Authentication state check failed.');
            }
          }
        );
      })
      .catch(() => {
        if (!cancelled) {
          onUser(null);
        }
      });

    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }

  /**
   * @returns {Promise<CloudUserSession | null>}
   */
  async signInWithGoogle() {
    const { auth, authMod } = await getFirebaseServices();
    const provider = new authMod.GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    const credential = await authMod.signInWithPopup(
      auth,
      provider,
      authMod.browserPopupRedirectResolver
    );
    return toCloudUserSession(credential.user);
  }

  /**
   * @returns {Promise<void>}
   */
  async signOutAndPurge() {
    await purgeFirebaseSession();
  }

  /**
   * @param {boolean} [forceRefresh=false]
   * @returns {Promise<string | null>}
   */
  async getIdToken(forceRefresh = false) {
    try {
      const { auth } = await getFirebaseServices();
      if (!auth.currentUser) {
        return null;
      }
      return await auth.currentUser.getIdToken(forceRefresh);
    } catch {
      return null;
    }
  }

  /**
   * @param {string} uid
   * @returns {Promise<{ defaultHouseId: string | null } | null>}
   */
  async getUserProfile(uid) {
    const { db, firestoreMod } = await getFirebaseServices();
    const snap = await firestoreMod.getDoc(firestoreMod.doc(db, 'users', uid));
    if (!snap.exists()) {
      return null;
    }
    const data = snap.data();
    return {
      defaultHouseId:
        typeof data.defaultHouseId === 'string' ? sanitizeSharedHouseId(data.defaultHouseId) : null,
    };
  }

  /**
   * @param {string} uid
   * @param {{ displayName: string, theme?: string, snapInches?: number, defaultHouseId?: string | null }} patch
   * @returns {Promise<void>}
   */
  async upsertUserProfile(uid, patch) {
    const { db, firestoreMod } = await getFirebaseServices();
    const userRef = firestoreMod.doc(db, 'users', uid);
    const existing = await firestoreMod.getDoc(userRef);
    const serverTs = firestoreMod.serverTimestamp();
    if (existing.exists()) {
      const updatePayload = buildUserProfilePayload({
        ...patch,
        serverTimestampValue: serverTs,
        includeCreatedAt: false,
      });
      await firestoreMod.updateDoc(userRef, updatePayload);
      return;
    }
    const createPayload = buildUserProfilePayload({
      ...patch,
      serverTimestampValue: serverTs,
      includeCreatedAt: true,
    });
    await firestoreMod.setDoc(userRef, createPayload);
  }

  /**
   * @param {import('firebase/firestore').Firestore} db
   * @param {typeof import('firebase/firestore')} firestoreMod
   * @param {string | null} directHouseId
   * @param {string} normalizedEmail
   * @param {Map<string, { inviteRef: import('firebase/firestore').DocumentReference, role: 'editor' | 'viewer' }>} discovered
   */
  async #discoverDirectInvite(db, firestoreMod, directHouseId, normalizedEmail, discovered) {
    const safeDirectId = sanitizeSharedHouseId(directHouseId);
    if (!safeDirectId) {
      return;
    }
    try {
      const directRef = firestoreMod.doc(db, 'houses', safeDirectId, 'invites', normalizedEmail);
      const directSnap = await firestoreMod.getDoc(directRef);
      if (directSnap.exists()) {
        const parsed = parseInviteDoc(directSnap.id, directSnap.data(), safeDirectId);
        if (parsed && isValidAssignableInviteRole(parsed.role)) {
          discovered.set(safeDirectId, { inviteRef: directRef, role: parsed.role });
        }
      }
    } catch {
      // Ignore direct lookup error if no invite exists on that house.
    }
  }

  /**
   * @param {import('firebase/firestore').Firestore} db
   * @param {typeof import('firebase/firestore')} firestoreMod
   * @param {string} normalizedEmail
   * @param {Map<string, { inviteRef: import('firebase/firestore').DocumentReference, role: 'editor' | 'viewer' }>} discovered
   */
  async #discoverCollectionGroupInvites(db, firestoreMod, normalizedEmail, discovered) {
    try {
      const groupQuery = firestoreMod.query(
        firestoreMod.collectionGroup(db, 'invites'),
        firestoreMod.where('email', '==', normalizedEmail)
      );
      const groupSnaps = await firestoreMod.getDocs(groupQuery);
      for (const snap of groupSnaps.docs) {
        const houseId = snap.ref.parent.parent?.id ?? '';
        if (!houseId || discovered.has(houseId)) {
          continue;
        }
        const parsed = parseInviteDoc(snap.id, snap.data(), houseId);
        if (parsed && isValidAssignableInviteRole(parsed.role)) {
          discovered.set(houseId, { inviteRef: snap.ref, role: parsed.role });
        }
      }
    } catch {
      // Collection-group query may fail if index is still building; direct ?houseId= lookup still succeeds.
    }
  }

  /**
   * Discovers pending invites by verified email (both direct `?houseId=` and `collectionGroup('invites')`)
   * and claims each via an atomic `writeBatch`.
   * @param {{ uid: string, normalizedEmail: string | null, emailVerified: boolean, displayName: string, directHouseId: string | null }} params
   * @returns {Promise<string[]>}
   */
  async claimPendingInvites({ uid, normalizedEmail, emailVerified, displayName, directHouseId }) {
    if (!emailVerified || !normalizedEmail) {
      return [];
    }
    const { db, firestoreMod } = await getFirebaseServices();
    /** @type {Map<string, { inviteRef: import('firebase/firestore').DocumentReference, role: 'editor' | 'viewer' }>} */
    const discovered = new Map();

    await this.#discoverDirectInvite(db, firestoreMod, directHouseId, normalizedEmail, discovered);
    await this.#discoverCollectionGroupInvites(db, firestoreMod, normalizedEmail, discovered);

    /** @type {string[]} */
    const claimedHouseIds = [];
    const safeMemberName = sanitizeDisplayName(displayName);

    for (const [houseId, { inviteRef, role }] of discovered.entries()) {
      try {
        const houseRef = firestoreMod.doc(db, 'houses', houseId);
        const batch = firestoreMod.writeBatch(db);
        batch.update(houseRef, {
          [`members.${uid}`]: {
            role,
            displayName: safeMemberName,
            joinedAt: firestoreMod.Timestamp.now(),
          },
          memberUids: firestoreMod.arrayUnion(uid),
          updatedAt: firestoreMod.serverTimestamp(),
        });
        batch.delete(inviteRef);
        await batch.commit();
        claimedHouseIds.push(houseId);
      } catch {
        // If user is already a member, remove redundant invite best-effort.
        await firestoreMod.deleteDoc(inviteRef).catch(() => {});
      }
    }

    return claimedHouseIds;
  }

  /**
   * @param {string} uid
   * @param {(houses: import('../domain/householdModel.js').CloudHouseSummary[]) => void} onHouses
   * @param {(msg: string) => void} [onError]
   * @returns {() => void}
   */
  subscribeUserHouses(uid, onHouses, onError) {
    let cancelled = false;
    /** @type {(() => void) | null} */
    let unsubscribe = null;

    void getFirebaseServices()
      .then(({ db, firestoreMod }) => {
        if (cancelled) {
          return;
        }
        const q = firestoreMod.query(
          firestoreMod.collection(db, 'houses'),
          firestoreMod.where('memberUids', 'array-contains', uid)
        );
        unsubscribe = firestoreMod.onSnapshot(
          q,
          { includeMetadataChanges: true },
          (querySnap) => {
            if (cancelled) {
              return;
            }
            /** @type {import('../domain/householdModel.js').CloudHouseSummary[]} */
            const summaries = [];
            for (const docSnap of querySnap.docs) {
              const summary = parseHouseSummary(
                docSnap.id,
                docSnap.data(),
                uid,
                docSnap.metadata.hasPendingWrites
              );
              if (summary) {
                summaries.push(summary);
              }
            }
            onHouses(summaries);
          },
          () => {
            if (!cancelled) {
              onError?.('Unable to load shared houses.');
            }
          }
        );
      })
      .catch(() => {
        if (!cancelled) {
          onError?.('Cloud database unavailable.');
        }
      });

    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }

  /**
   * @param {{ uid: string, displayName: string, houseName: string, roomConfig: import('../domain/roomConfig.js').RoomConfig, furnitureItems: ReadonlyArray<import('../domain/furnitureCatalog.js').FurnitureItem> }} params
   * @returns {Promise<string>}
   */
  async createHouseWithInitialLayout({ uid, displayName, houseName, roomConfig, furnitureItems }) {
    const { db, firestoreMod } = await getFirebaseServices();
    const houseRef = firestoreMod.doc(firestoreMod.collection(db, 'houses'));
    const houseId = houseRef.id;
    const floorRef = firestoreMod.doc(db, 'houses', houseId, 'floors', DEFAULT_FLOOR_ID);
    const roomRef = firestoreMod.doc(db, 'houses', houseId, 'rooms', DEFAULT_ROOM_ID);

    const { houseDoc, floorDoc, roomDoc } = buildInitialHouseBatchPayloads({
      uid,
      displayName,
      houseName,
      roomConfig,
      furnitureItems,
      joinedAtTimestamp: firestoreMod.Timestamp.now(),
      serverTimestampValue: firestoreMod.serverTimestamp(),
    });

    const batch = firestoreMod.writeBatch(db);
    batch.set(houseRef, houseDoc);
    batch.set(floorRef, floorDoc);
    batch.set(roomRef, roomDoc);
    await batch.commit();

    try {
      await this.upsertUserProfile(uid, {
        displayName,
        defaultHouseId: houseId,
      });
    } catch {
      // Non-fatal if profile preference update is offline-queued or delayed.
    }

    return houseId;
  }

  /**
   * @param {string} houseId
   * @param {ActiveHouseSubscriptionCallbacks} callbacks
   * @returns {() => void}
   */
  subscribeActiveHouseBundle(houseId, callbacks) {
    let cancelled = false;
    /** @type {Array<() => void>} */
    const unsubs = [];

    void getFirebaseServices()
      .then(({ db, firestoreMod }) => {
        if (cancelled) {
          return;
        }
        const roomRef = firestoreMod.doc(db, 'houses', houseId, 'rooms', DEFAULT_ROOM_ID);
        unsubs.push(
          firestoreMod.onSnapshot(
            roomRef,
            { includeMetadataChanges: true },
            (snap) => {
              if (cancelled) {
                return;
              }
              if (!snap.exists()) {
                callbacks.onRoomSnapshot(null);
                return;
              }
              const parsed = deserializeCloudRoomLayout(snap.data());
              if (!parsed) {
                callbacks.onRoomSnapshot(null);
                return;
              }
              callbacks.onRoomSnapshot({
                ...parsed,
                hasPendingWrites: snap.metadata.hasPendingWrites,
              });
            },
            () => {
              if (!cancelled) {
                callbacks.onError?.('Live room sync interrupted.');
              }
            }
          )
        );

        const scansCol = firestoreMod.collection(db, 'houses', houseId, 'scans');
        unsubs.push(
          firestoreMod.onSnapshot(
            scansCol,
            (querySnap) => {
              if (cancelled) {
                return;
              }
              /** @type {CloudSavedScanEntry[]} */
              const scans = [];
              for (const docSnap of querySnap.docs) {
                const entry = parseCloudScanDoc(docSnap.id, docSnap.data());
                if (entry) {
                  scans.push(entry);
                }
              }
              callbacks.onScansSnapshot(scans);
            },
            () => {
              // Non-fatal if scans subcollection is empty or offline.
            }
          )
        );

        if (callbacks.isOwner) {
          const invitesCol = firestoreMod.collection(db, 'houses', houseId, 'invites');
          unsubs.push(
            firestoreMod.onSnapshot(
              invitesCol,
              (querySnap) => {
                if (cancelled) {
                  return;
                }
                /** @type {import('../domain/householdModel.js').HouseInviteSummary[]} */
                const invites = [];
                for (const docSnap of querySnap.docs) {
                  const inv = parseInviteDoc(docSnap.id, docSnap.data(), houseId);
                  if (inv) {
                    invites.push(inv);
                  }
                }
                callbacks.onInvitesSnapshot(invites);
              },
              () => {
                // Non-fatal.
              }
            )
          );
        } else {
          callbacks.onInvitesSnapshot([]);
        }
      })
      .catch(() => {
        if (!cancelled) {
          callbacks.onError?.('Unable to subscribe to active house.');
        }
      });

    return () => {
      cancelled = true;
      for (const unsub of unsubs) {
        unsub();
      }
      unsubs.length = 0;
    };
  }

  /**
   * @param {{ houseId: string, roomId?: string, uid: string, roomConfig: import('../domain/roomConfig.js').RoomConfig, furnitureItems: ReadonlyArray<import('../domain/furnitureCatalog.js').FurnitureItem> }} params
   * @returns {Promise<void>}
   */
  async saveRoomLayout({ houseId, roomId = DEFAULT_ROOM_ID, uid, roomConfig, furnitureItems }) {
    const { db, firestoreMod } = await getFirebaseServices();
    const roomRef = firestoreMod.doc(db, 'houses', houseId, 'rooms', roomId);
    const { legacyRoomConfig, furniture } = serializeRoomForCloud(roomConfig, furnitureItems);
    const serverTs = firestoreMod.serverTimestamp();

    try {
      await firestoreMod.updateDoc(roomRef, {
        furniture,
        legacyRoomConfig,
        updatedByUid: uid,
        updatedAt: serverTs,
      });
    } catch {
      await firestoreMod.setDoc(roomRef, {
        floorId: DEFAULT_FLOOR_ID,
        name: 'Main Room',
        roomType: 'bedroom',
        furniture,
        legacyRoomConfig,
        updatedByUid: uid,
        createdAt: serverTs,
        updatedAt: serverTs,
      });
    }
  }

  /**
   * @param {{ houseId: string, houseName: string, ownerUid: string, email: string, role: 'editor' | 'viewer' }} params
   * @returns {Promise<import('../domain/householdModel.js').HouseInviteSummary>}
   */
  async createOrUpdateInvite({ houseId, houseName, ownerUid, email, role }) {
    const { db, firestoreMod } = await getFirebaseServices();
    const serverTs = firestoreMod.serverTimestamp();
    const normalizedEmail = normalizeInviteEmail(email);
    if (!normalizedEmail) {
      throw new Error('Enter a valid email address (for example, family@gmail.com).');
    }
    const inviteRef = firestoreMod.doc(db, 'houses', houseId, 'invites', normalizedEmail);
    const existing = await firestoreMod.getDoc(inviteRef);
    const { payload } = buildInvitePayload({
      email: normalizedEmail,
      role,
      houseId,
      houseName,
      invitedByUid: ownerUid,
      serverTimestampValue: serverTs,
      includeCreatedAt: !existing.exists(),
    });
    if (existing.exists()) {
      await firestoreMod.updateDoc(inviteRef, payload);
    } else {
      await firestoreMod.setDoc(inviteRef, payload);
    }
    return {
      email: normalizedEmail,
      maskedEmail: maskEmailForDisplay(normalizedEmail),
      role,
      houseId,
      houseName: sanitizeHouseName(houseName),
      invitedByUid: ownerUid,
    };
  }

  /**
   * @param {{ houseId: string, email: string }} params
   * @returns {Promise<void>}
   */
  async revokeInvite({ houseId, email }) {
    const normalizedEmail = normalizeInviteEmail(email);
    if (!normalizedEmail) {
      return;
    }
    const { db, firestoreMod } = await getFirebaseServices();
    await firestoreMod.deleteDoc(
      firestoreMod.doc(db, 'houses', houseId, 'invites', normalizedEmail)
    );
  }

  /**
   * @param {{ houseId: string, targetUid: string, ownerUid: string, newRole: 'editor' | 'viewer' }} params
   * @returns {Promise<void>}
   */
  async updateMemberRole({ houseId, targetUid, ownerUid, newRole }) {
    if (targetUid === ownerUid || !isValidAssignableInviteRole(newRole)) {
      throw new Error('Only non-owner members can be switched between Viewer and Editor.');
    }
    const { db, firestoreMod } = await getFirebaseServices();
    const houseRef = firestoreMod.doc(db, 'houses', houseId);
    await firestoreMod.updateDoc(houseRef, {
      [`members.${targetUid}.role`]: newRole,
      updatedAt: firestoreMod.serverTimestamp(),
    });
  }

  /**
   * @param {{ houseId: string, targetUid: string, ownerUid: string }} params
   * @returns {Promise<void>}
   */
  async removeMember({ houseId, targetUid, ownerUid }) {
    if (targetUid === ownerUid) {
      throw new Error('The house owner cannot be removed.');
    }
    const { db, firestoreMod } = await getFirebaseServices();
    const houseRef = firestoreMod.doc(db, 'houses', houseId);
    await firestoreMod.updateDoc(houseRef, {
      [`members.${targetUid}`]: firestoreMod.deleteField(),
      memberUids: firestoreMod.arrayRemove(targetUid),
      updatedAt: firestoreMod.serverTimestamp(),
    });
  }
}

/**
 * @typedef {Object} InMemoryCloudRepoSeed
 * @property {{ uid?: string, email?: string, displayName?: string, emailVerified?: boolean, idToken?: string }} [testUser]
 * @property {boolean} [startSignedIn]
 * @property {Array<{
 *   houseId: string,
 *   name: string,
 *   ownerUid: string,
 *   members: Record<string, { role: import('../domain/enums.js').HouseRoleValue, displayName: string }>,
 *   roomConfig?: Record<string, unknown>,
 *   furniture?: Array<Record<string, unknown>>,
 *   invites?: Array<{ email: string, role: 'editor' | 'viewer', invitedByUid?: string }>,
 *   scans?: CloudSavedScanEntry[],
 * }>} [houses]
 */

/**
 * @typedef {Object} MemoryHouseRecord
 * @property {Record<string, unknown>} houseDoc
 * @property {Record<string, unknown> | null} roomDoc
 * @property {Map<string, import('../domain/householdModel.js').HouseInviteSummary>} invites
 * @property {CloudSavedScanEntry[]} scans
 */

/**
 * @param {InMemoryCloudRepoSeed['houses']} seedHouses
 * @returns {Map<string, MemoryHouseRecord>}
 */
function buildSeededMemoryHouses(seedHouses) {
  /** @type {Map<string, MemoryHouseRecord>} */
  const housesMap = new Map();
  for (const item of seedHouses ?? []) {
    const memberUids = Object.keys(item.members);
    /** @type {Record<string, { role: import('../domain/enums.js').HouseRoleValue, displayName: string, joinedAt: number }>} */
    const members = {};
    for (const [mUid, entry] of Object.entries(item.members)) {
      members[mUid] = {
        role: entry.role,
        displayName: sanitizeDisplayName(entry.displayName),
        joinedAt: Date.now(),
      };
    }
    /** @type {Map<string, import('../domain/householdModel.js').HouseInviteSummary>} */
    const invites = new Map();
    for (const inv of item.invites ?? []) {
      const norm = normalizeInviteEmail(inv.email);
      if (norm) {
        invites.set(norm, {
          email: norm,
          maskedEmail: maskEmailForDisplay(norm),
          role: inv.role,
          houseId: item.houseId,
          houseName: sanitizeHouseName(item.name),
          invitedByUid: inv.invitedByUid ?? item.ownerUid,
        });
      }
    }
    const hasInitialRoom = Boolean(item.roomConfig || item.furniture);
    housesMap.set(item.houseId, {
      houseDoc: {
        ownerUid: item.ownerUid,
        name: sanitizeHouseName(item.name),
        schemaVersion: 2,
        memberUids,
        members,
        floorOrder: [DEFAULT_FLOOR_ID],
        activeDefaultFloorId: DEFAULT_FLOOR_ID,
      },
      roomDoc: hasInitialRoom
        ? {
            floorId: DEFAULT_FLOOR_ID,
            name: 'Main Room',
            roomType: 'bedroom',
            legacyRoomConfig: item.roomConfig ?? null,
            furniture: item.furniture ?? [],
            updatedByUid: item.ownerUid,
          }
        : null,
      invites,
      scans: [...(item.scans ?? [])],
    });
  }
  return housesMap;
}

/**
 * Deterministic, RBAC-enforcing in-memory `CloudHouseRepository` for Vitest and Playwright E2E.
 * Never writes anything to `localStorage` or `sessionStorage`.
 * @param {InMemoryCloudRepoSeed} [seed={}]
 * @returns {CloudHouseRepository & {
 *   pushRemoteRoomUpdate: (houseId: string, roomConfig: import('../domain/roomConfig.js').RoomConfig, furnitureItems: ReadonlyArray<import('../domain/furnitureCatalog.js').FurnitureItem>, authorUid?: string) => void,
 *   inspectHouses: () => Map<string, unknown>,
 * }}
 */
export function createInMemoryCloudHouseRepository(seed = {}) {
  const rawEmail = seed.testUser?.email ?? 'pete.clodi@gmail.com';
  /** @type {CloudUserSession} */
  const configuredUser = {
    uid: seed.testUser?.uid ?? 'uid-test-owner',
    displayName: sanitizeDisplayName(seed.testUser?.displayName ?? 'Pete'),
    maskedEmail: maskEmailForDisplay(rawEmail),
    normalizedEmail: normalizeInviteEmail(rawEmail),
    emailVerified: seed.testUser?.emailVerified ?? true,
  };
  const configuredIdToken = seed.testUser?.idToken ?? 'rs256-test-id-token';

  /** @type {CloudUserSession | null} */
  let currentUser = seed.startSignedIn ? configuredUser : null;
  let houseCounter = 1;

  const housesMap = buildSeededMemoryHouses(seed.houses);
  /** @type {Map<string, { defaultHouseId: string | null }>} */
  const profilesMap = new Map();
  /** @type {Set<(user: CloudUserSession | null) => void>} */
  const authListeners = new Set();
  /** @type {Set<() => void>} */
  const houseListNotifiers = new Set();
  /** @type {Map<string, Set<() => void>>} */
  const activeBundleNotifiers = new Map();

  const notifyAllHouses = () => {
    for (const fn of houseListNotifiers) {
      fn();
    }
  };

  const notifyHouseBundle = (/** @type {string} */ houseId) => {
    const set = activeBundleNotifiers.get(houseId);
    if (set) {
      for (const fn of set) {
        fn();
      }
    }
  };

  return {
    subscribeAuthState(onUser) {
      authListeners.add(onUser);
      queueMicrotask(() => {
        if (authListeners.has(onUser)) {
          onUser(currentUser);
        }
      });
      return () => {
        authListeners.delete(onUser);
      };
    },

    async signInWithGoogle() {
      currentUser = configuredUser;
      for (const listener of authListeners) {
        listener(currentUser);
      }
      return currentUser;
    },

    async signOutAndPurge() {
      currentUser = null;
      for (const listener of authListeners) {
        listener(null);
      }
    },

    async getIdToken() {
      return currentUser ? configuredIdToken : null;
    },

    async getUserProfile(uid) {
      return profilesMap.get(uid) ?? null;
    },

    async upsertUserProfile(uid, patch) {
      const existing = profilesMap.get(uid);
      profilesMap.set(uid, {
        defaultHouseId:
          patch.defaultHouseId !== undefined
            ? patch.defaultHouseId
            : (existing?.defaultHouseId ?? null),
      });
    },

    async claimPendingInvites({ uid, normalizedEmail, emailVerified, displayName }) {
      if (!emailVerified || !normalizedEmail) {
        return [];
      }
      /** @type {string[]} */
      const claimed = [];
      for (const [houseId, record] of housesMap.entries()) {
        const invite = record.invites.get(normalizedEmail);
        if (!invite) {
          continue;
        }
        const members = /** @type {Record<string, unknown>} */ (record.houseDoc.members);
        const memberUids = /** @type {string[]} */ (record.houseDoc.memberUids);
        if (!(uid in members)) {
          members[uid] = {
            role: invite.role,
            displayName: sanitizeDisplayName(displayName),
            joinedAt: Date.now(),
          };
          memberUids.push(uid);
          claimed.push(houseId);
        }
        record.invites.delete(normalizedEmail);
        notifyHouseBundle(houseId);
      }
      if (claimed.length > 0) {
        notifyAllHouses();
      }
      return claimed;
    },

    subscribeUserHouses(uid, onHouses) {
      const emit = () => {
        /** @type {import('../domain/householdModel.js').CloudHouseSummary[]} */
        const list = [];
        for (const [houseId, record] of housesMap.entries()) {
          const memberUids = /** @type {string[]} */ (record.houseDoc.memberUids);
          if (!memberUids.includes(uid)) {
            continue;
          }
          const summary = parseHouseSummary(houseId, record.houseDoc, uid, false);
          if (summary) {
            list.push(summary);
          }
        }
        onHouses(list);
      };
      houseListNotifiers.add(emit);
      queueMicrotask(() => {
        if (houseListNotifiers.has(emit)) {
          emit();
        }
      });
      return () => {
        houseListNotifiers.delete(emit);
      };
    },

    async createHouseWithInitialLayout({
      uid,
      displayName,
      houseName,
      roomConfig,
      furnitureItems,
    }) {
      const houseId = `house-mem-${houseCounter}`;
      houseCounter += 1;
      const { houseDoc, roomDoc } = buildInitialHouseBatchPayloads({
        uid,
        displayName,
        houseName,
        roomConfig,
        furnitureItems,
        joinedAtTimestamp: Date.now(),
        serverTimestampValue: Date.now(),
      });
      housesMap.set(houseId, {
        houseDoc,
        roomDoc,
        invites: new Map(),
        scans: [],
      });
      profilesMap.set(uid, { defaultHouseId: houseId });
      notifyAllHouses();
      return houseId;
    },

    subscribeActiveHouseBundle(houseId, callbacks) {
      const emit = () => {
        const record = housesMap.get(houseId);
        if (!record) {
          callbacks.onRoomSnapshot(null);
          callbacks.onScansSnapshot([]);
          callbacks.onInvitesSnapshot([]);
          return;
        }
        const parsedRoom = record.roomDoc ? deserializeCloudRoomLayout(record.roomDoc) : null;
        callbacks.onRoomSnapshot(parsedRoom ? { ...parsedRoom, hasPendingWrites: false } : null);
        callbacks.onScansSnapshot([...record.scans]);
        callbacks.onInvitesSnapshot(callbacks.isOwner ? Array.from(record.invites.values()) : []);
      };
      let set = activeBundleNotifiers.get(houseId);
      if (!set) {
        set = new Set();
        activeBundleNotifiers.set(houseId, set);
      }
      set.add(emit);
      queueMicrotask(() => {
        if (activeBundleNotifiers.get(houseId)?.has(emit)) {
          emit();
        }
      });
      return () => {
        activeBundleNotifiers.get(houseId)?.delete(emit);
      };
    },

    async saveRoomLayout({ houseId, uid, roomConfig, furnitureItems }) {
      const record = housesMap.get(houseId);
      if (!record) {
        throw new Error('House not found.');
      }
      const summary = parseHouseSummary(houseId, record.houseDoc, uid);
      if (!summary || !canEditHouseDesign(summary.role)) {
        throw new Error('Permission denied: Viewer role is read-only.');
      }
      const { legacyRoomConfig, furniture } = serializeRoomForCloud(roomConfig, furnitureItems);
      record.roomDoc = {
        floorId: DEFAULT_FLOOR_ID,
        name: 'Main Room',
        roomType: 'bedroom',
        furniture,
        legacyRoomConfig,
        updatedByUid: uid,
      };
      notifyHouseBundle(houseId);
    },

    async createOrUpdateInvite({ houseId, houseName, ownerUid, email, role }) {
      const record = housesMap.get(houseId);
      if (!record || record.houseDoc.ownerUid !== ownerUid) {
        throw new Error('Only the house owner can invite members.');
      }
      const { normalizedEmail } = buildInvitePayload({
        email,
        role,
        houseId,
        houseName,
        invitedByUid: ownerUid,
        serverTimestampValue: Date.now(),
      });
      /** @type {import('../domain/householdModel.js').HouseInviteSummary} */
      const summary = {
        email: normalizedEmail,
        maskedEmail: maskEmailForDisplay(normalizedEmail),
        role,
        houseId,
        houseName: sanitizeHouseName(houseName),
        invitedByUid: ownerUid,
      };
      record.invites.set(normalizedEmail, summary);
      notifyHouseBundle(houseId);
      return summary;
    },

    async revokeInvite({ houseId, email }) {
      const record = housesMap.get(houseId);
      const norm = normalizeInviteEmail(email);
      if (!record || !norm) {
        return;
      }
      record.invites.delete(norm);
      notifyHouseBundle(houseId);
    },

    async updateMemberRole({ houseId, targetUid, ownerUid, newRole }) {
      const record = housesMap.get(houseId);
      if (!record || record.houseDoc.ownerUid !== ownerUid || targetUid === ownerUid) {
        throw new Error('Cannot change owner role.');
      }
      if (!isValidAssignableInviteRole(newRole)) {
        throw new Error('Invalid member role.');
      }
      const members =
        /** @type {Record<string, { role: string, displayName: string, joinedAt: number }>} */ (
          record.houseDoc.members
        );
      if (members[targetUid]) {
        members[targetUid] = { ...members[targetUid], role: newRole };
        notifyAllHouses();
      }
    },

    async removeMember({ houseId, targetUid, ownerUid }) {
      const record = housesMap.get(houseId);
      if (!record || record.houseDoc.ownerUid !== ownerUid || targetUid === ownerUid) {
        throw new Error('Cannot remove owner.');
      }
      const members = /** @type {Record<string, unknown>} */ (record.houseDoc.members);
      delete members[targetUid];
      record.houseDoc.memberUids = /** @type {string[]} */ (record.houseDoc.memberUids).filter(
        (id) => id !== targetUid
      );
      notifyAllHouses();
    },

    pushRemoteRoomUpdate(houseId, roomConfig, furnitureItems, authorUid = 'remote-uid') {
      const record = housesMap.get(houseId);
      if (!record) {
        return;
      }
      const { legacyRoomConfig, furniture } = serializeRoomForCloud(roomConfig, furnitureItems);
      record.roomDoc = {
        floorId: DEFAULT_FLOOR_ID,
        name: 'Main Room',
        roomType: 'bedroom',
        furniture,
        legacyRoomConfig,
        updatedByUid: authorUid,
      };
      notifyHouseBundle(houseId);
    },

    inspectHouses() {
      return housesMap;
    },
  };
}

/**
 * Resolves the active `CloudHouseRepository`, honoring an explicit `options.cloudRepository`
 * or `globalThis.__3D_PLANNER_TEST_CLOUD_REPO__` (either a repository instance or an
 * `InMemoryCloudRepoSeed` object `{ mode: 'in_memory', ... }`).
 * @param {CloudHouseRepository} [injectedRepo]
 * @returns {CloudHouseRepository}
 */
export function resolveCloudHouseRepository(injectedRepo) {
  if (injectedRepo) {
    return injectedRepo;
  }
  const hook = /** @type {Record<string, unknown> | undefined} */ (
    /** @type {{ __3D_PLANNER_TEST_CLOUD_REPO__?: unknown }} */ (globalThis)
      .__3D_PLANNER_TEST_CLOUD_REPO__
  );
  if (hook && typeof hook === 'object') {
    if (typeof hook.subscribeAuthState === 'function') {
      return /** @type {CloudHouseRepository} */ (/** @type {unknown} */ (hook));
    }
    const created = createInMemoryCloudHouseRepository(/** @type {InMemoryCloudRepoSeed} */ (hook));
    /** @type {{ __3D_PLANNER_ACTIVE_CLOUD_REPO__?: unknown }} */ (
      globalThis
    ).__3D_PLANNER_ACTIVE_CLOUD_REPO__ = created;
    return created;
  }
  return new FirestoreCloudHouseRepository();
}

/**
 * Coordinates Google SSO, Guest-to-Cloud promotion, household RBAC (`Owner` / `Editor` / `Viewer`),
 * family invite administration, and debounced live room sync with `PlannerStore`.
 */
export class CloudSyncController {
  /**
   * @param {Object} options
   * @param {import('../state/plannerStore.js').PlannerStore} options.store
   * @param {CloudHouseRepository} [options.cloudRepository]
   * @param {number} [options.debounceMs=LIVE_SYNC_DEBOUNCE_MS]
   * @param {() => string} [options.getLocationSearch]
   * @param {(() => void) | null} [options.onAfterSignOut]
   */
  constructor({
    store,
    cloudRepository,
    debounceMs = LIVE_SYNC_DEBOUNCE_MS,
    getLocationSearch,
    onAfterSignOut = null,
  }) {
    this.store = store;
    this.repo = resolveCloudHouseRepository(cloudRepository);
    this.debounceMs = debounceMs;
    this.getLocationSearch =
      getLocationSearch ??
      (() => (typeof window !== 'undefined' && window.location ? window.location.search : ''));
    this.onAfterSignOut = onAfterSignOut;

    /** @type {CloudSyncState} */
    this.state = {
      authStatus: AuthStatus.SIGNED_OUT,
      syncStatus: SyncStatus.LOCAL_ONLY,
      user: null,
      houses: [],
      activeHouse: null,
      pendingInvites: [],
      cloudScans: [],
      errorMessage: null,
    };

    /** @type {Set<() => void>} */
    this.listeners = new Set();
    /** @type {(() => void) | null} */
    this.authUnsub = null;
    /** @type {(() => void) | null} */
    this.housesUnsub = null;
    /** @type {(() => void) | null} */
    this.bundleUnsub = null;
    /** @type {Array<() => void>} */
    this.storeUnsubs = [];
    /** @type {string | null} */
    this.subscribedHouseId = null;
    /** @type {boolean} */
    this.subscribedAsOwner = false;
    /** @type {string | null} */
    this.preferredHouseId = null;
    /** @type {boolean} */
    this.promotionInFlight = false;
    /** @type {boolean} */
    this.isApplyingRemoteSnapshot = false;
    /** @type {ReturnType<typeof setTimeout> | null} */
    this.saveDebounceTimer = null;
    /** @type {boolean} */
    this.destroyed = false;
  }

  /**
   * @returns {CloudSyncState}
   */
  getState() {
    return {
      ...this.state,
      houses: [...this.state.houses],
      pendingInvites: [...this.state.pendingInvites],
      cloudScans: [...this.state.cloudScans],
    };
  }

  /**
   * @param {() => void} listener
   * @returns {() => void}
   */
  subscribe(listener) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /**
   * @private
   * @param {Partial<CloudSyncState>} patch
   */
  updateState(patch) {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) {
      listener();
    }
  }

  /**
   * Starts listening to auth state, online/offline connectivity, and local `PlannerStore` edits.
   */
  start() {
    if (this.authUnsub || this.destroyed) {
      return;
    }

    const onLocalDesignMutated = () => {
      this.scheduleOutboundRoomSync();
    };
    const onOnlineStatusChanged = () => {
      this.refreshOnlineSyncStatus();
    };

    this.storeUnsubs.push(
      this.store.subscribe(StoreEvent.ROOM_CHANGED, onLocalDesignMutated),
      this.store.subscribe(StoreEvent.FURNITURE_CHANGED, onLocalDesignMutated)
    );

    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('online', onOnlineStatusChanged);
      window.addEventListener('offline', onOnlineStatusChanged);
      this.storeUnsubs.push(() => {
        window.removeEventListener('online', onOnlineStatusChanged);
        window.removeEventListener('offline', onOnlineStatusChanged);
      });
    }

    this.authUnsub = this.repo.subscribeAuthState(
      (user) => {
        void this.handleAuthUserChanged(user);
      },
      (msg) => {
        this.updateState({ authStatus: AuthStatus.ERROR, errorMessage: msg });
      }
    );
  }

  /**
   * Initiates Google OAuth sign-in.
   * @returns {Promise<void>}
   */
  async signInWithGoogle() {
    this.updateState({ authStatus: AuthStatus.LOADING, errorMessage: null });
    try {
      await this.repo.signInWithGoogle();
    } catch {
      this.updateState({
        authStatus: this.state.user ? AuthStatus.SIGNED_IN : AuthStatus.SIGNED_OUT,
        errorMessage: 'Google sign-in was cancelled or blocked by popup settings.',
      });
    }
  }

  /**
   * Signs out, unsubscribes all cloud listeners, purges IndexedDB state, and restores local mode.
   * @returns {Promise<void>}
   */
  async signOut() {
    this.clearHouseSubscriptions();
    await this.repo.signOutAndPurge();
    this.preferredHouseId = null;
    this.store.setReadOnlyMode(false, null);
    this.store.resetToPhotoLayout();
    this.updateState({
      authStatus: AuthStatus.SIGNED_OUT,
      syncStatus: SyncStatus.LOCAL_ONLY,
      user: null,
      houses: [],
      activeHouse: null,
      pendingInvites: [],
      cloudScans: [],
      errorMessage: null,
    });
    this.onAfterSignOut?.();
  }

  /**
   * Switches the active cloud house (`My House` or a shared family house).
   * @param {string} houseId
   */
  selectHouse(houseId) {
    const target = this.state.houses.find((h) => h.houseId === houseId);
    if (!target) {
      return;
    }
    this.preferredHouseId = houseId;
    this.activateHouse(target);
    if (this.state.user) {
      void this.repo
        .upsertUserProfile(this.state.user.uid, {
          displayName: this.state.user.displayName,
          defaultHouseId: houseId,
        })
        .catch(() => {});
    }
  }

  /**
   * Creates a new owned cloud house initialized with the current 3D layout.
   * @param {string} houseName
   * @returns {Promise<string | null>}
   */
  async createNewHouse(houseName) {
    const user = this.state.user;
    if (!user) {
      return null;
    }
    this.updateState({ syncStatus: SyncStatus.SYNCING, errorMessage: null });
    try {
      const newHouseId = await this.repo.createHouseWithInitialLayout({
        uid: user.uid,
        displayName: user.displayName,
        houseName: sanitizeHouseName(houseName),
        roomConfig: this.store.getRoomConfig(),
        furnitureItems: this.store.getFurnitureItems(),
      });
      this.preferredHouseId = newHouseId;
      return newHouseId;
    } catch {
      this.updateState({
        syncStatus: SyncStatus.ERROR,
        errorMessage: 'Unable to create new cloud house.',
      });
      return null;
    }
  }

  /**
   * Invites a family member by email as `Viewer` or `Editor` (`Owner` only).
   * @param {string} email
   * @param {'editor' | 'viewer'} role
   * @returns {Promise<import('../domain/householdModel.js').HouseInviteSummary>}
   */
  async inviteMember(email, role) {
    const house = this.state.activeHouse;
    const user = this.state.user;
    if (!house || !user || !canAdministerHouse(house.role)) {
      throw new Error('Only the house owner can invite family members.');
    }
    return this.repo.createOrUpdateInvite({
      houseId: house.houseId,
      houseName: house.name,
      ownerUid: user.uid,
      email,
      role,
    });
  }

  /**
   * Revokes a pending family invite (`Owner` only).
   * @param {string} email
   * @returns {Promise<void>}
   */
  async revokeInvite(email) {
    const house = this.state.activeHouse;
    if (!house || !canAdministerHouse(house.role)) {
      throw new Error('Only the house owner can revoke invites.');
    }
    await this.repo.revokeInvite({ houseId: house.houseId, email });
  }

  /**
   * Switches a household member between `Viewer` and `Editor` (`Owner` only).
   * @param {string} targetUid
   * @param {'editor' | 'viewer'} newRole
   * @returns {Promise<void>}
   */
  async changeMemberRole(targetUid, newRole) {
    const house = this.state.activeHouse;
    const user = this.state.user;
    if (!house || !user || !canAdministerHouse(house.role)) {
      throw new Error('Only the house owner can change member roles.');
    }
    await this.repo.updateMemberRole({
      houseId: house.houseId,
      targetUid,
      ownerUid: user.uid,
      newRole,
    });
  }

  /**
   * Removes a non-owner member from the active house (`Owner` only).
   * @param {string} targetUid
   * @returns {Promise<void>}
   */
  async removeMember(targetUid) {
    const house = this.state.activeHouse;
    const user = this.state.user;
    if (!house || !user || !canAdministerHouse(house.role)) {
      throw new Error('Only the house owner can remove members.');
    }
    await this.repo.removeMember({
      houseId: house.houseId,
      targetUid,
      ownerUid: user.uid,
    });
  }

  /**
   * Returns a fresh Bearer ID token when signed in, or `null` in Guest mode.
   * @returns {Promise<string | null>}
   */
  getIdToken() {
    return this.repo.getIdToken(false);
  }

  /**
   * Returns active cloud context IDs (`houseId`, `floorId`, `roomId`) for Android deep-link handoffs.
   * @returns {{ houseId: string | null, floorId: string | null, roomId: string }}
   */
  getActiveHandoffIds() {
    const house = this.state.activeHouse;
    if (!house) {
      return { houseId: null, floorId: null, roomId: 'default-room' };
    }
    return {
      houseId: house.houseId,
      floorId: house.activeDefaultFloorId || DEFAULT_FLOOR_ID,
      roomId: DEFAULT_ROOM_ID,
    };
  }

  /**
   * Validates and converts a cloud-saved scan entry into a `RoomScanBundle`.
   * @param {string} scanId
   * @returns {import('../domain/roomScan.js').RoomScanBundle | null}
   */
  getValidatedCloudScanBundle(scanId) {
    const entry = this.state.cloudScans.find((s) => s.scanId === scanId);
    if (!entry) {
      return null;
    }
    try {
      return validateAndClampRoomScan(entry.bundle, this.store.getRoomConfig());
    } catch {
      return null;
    }
  }

  /**
   * @private
   * @param {CloudUserSession | null} user
   */
  async handleAuthUserChanged(user) {
    this.clearHouseSubscriptions();

    if (!user) {
      this.store.setReadOnlyMode(false, null);
      this.updateState({
        authStatus: AuthStatus.SIGNED_OUT,
        syncStatus: SyncStatus.LOCAL_ONLY,
        user: null,
        houses: [],
        activeHouse: null,
        pendingInvites: [],
        cloudScans: [],
        errorMessage: null,
      });
      return;
    }

    const urlHouseId = extractSharedHouseIdFromSearch(this.getLocationSearch());
    if (urlHouseId) {
      this.preferredHouseId = urlHouseId;
    }

    this.updateState({
      authStatus: AuthStatus.SIGNED_IN,
      syncStatus: SyncStatus.SYNCING,
      user,
      errorMessage: null,
    });

    try {
      const [claimedIds, profile] = await Promise.all([
        this.repo.claimPendingInvites({
          uid: user.uid,
          normalizedEmail: user.normalizedEmail,
          emailVerified: user.emailVerified,
          displayName: user.displayName,
          directHouseId: urlHouseId,
        }),
        this.repo.getUserProfile(user.uid).catch(() => null),
      ]);
      if (!this.preferredHouseId) {
        this.preferredHouseId = claimedIds[0] ?? profile?.defaultHouseId ?? null;
      }
    } catch {
      // Proceed to house subscription even if invite check is offline.
    }

    if (this.destroyed || this.state.user?.uid !== user.uid) {
      return;
    }

    this.housesUnsub = this.repo.subscribeUserHouses(
      user.uid,
      (houses) => {
        void this.handleHousesSnapshot(user, houses);
      },
      (msg) => {
        this.updateState({ syncStatus: SyncStatus.ERROR, errorMessage: msg });
      }
    );
  }

  /**
   * @private
   * @param {CloudUserSession} user
   * @param {import('../domain/householdModel.js').CloudHouseSummary[]} houses
   */
  async handleHousesSnapshot(user, houses) {
    if (houses.length === 0) {
      if (this.promotionInFlight) {
        return;
      }
      this.promotionInFlight = true;
      try {
        const createdId = await this.repo.createHouseWithInitialLayout({
          uid: user.uid,
          displayName: user.displayName,
          houseName: DEFAULT_HOUSE_NAME,
          roomConfig: this.store.getRoomConfig(),
          furnitureItems: this.store.getFurnitureItems(),
        });
        this.preferredHouseId = createdId;
      } catch {
        this.updateState({
          syncStatus: SyncStatus.ERROR,
          errorMessage: 'Unable to initialize your cloud house.',
        });
      } finally {
        this.promotionInFlight = false;
      }
      return;
    }

    const currentId = this.state.activeHouse?.houseId ?? null;
    const chosen =
      (this.preferredHouseId ? houses.find((h) => h.houseId === this.preferredHouseId) : null) ??
      (currentId ? houses.find((h) => h.houseId === currentId) : null) ??
      houses.find((h) => h.role === HouseRole.OWNER) ??
      houses[0];

    this.updateState({ houses });
    this.activateHouse(chosen);
  }

  /**
   * @private
   * @param {import('../domain/householdModel.js').CloudHouseSummary} house
   */
  activateHouse(house) {
    const isReadOnly = !canEditHouseDesign(house.role);
    const isOwner = canAdministerHouse(house.role);
    this.store.setReadOnlyMode(isReadOnly, house.role);

    if (isReadOnly && this.saveDebounceTimer !== null) {
      clearTimeout(this.saveDebounceTimer);
      this.saveDebounceTimer = null;
    }

    const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
    const nextSyncStatus = isReadOnly
      ? SyncStatus.READ_ONLY
      : isOffline || house.hasPendingWrites
        ? SyncStatus.OFFLINE_QUEUED
        : SyncStatus.SYNCED;

    const needsResubscribe =
      this.subscribedHouseId !== house.houseId || this.subscribedAsOwner !== isOwner;

    if (!needsResubscribe) {
      this.updateState({ activeHouse: house, syncStatus: nextSyncStatus });
      return;
    }

    this.bundleUnsub?.();
    this.subscribedHouseId = house.houseId;
    this.subscribedAsOwner = isOwner;

    this.updateState({
      activeHouse: house,
      pendingInvites: [],
      cloudScans: [],
      syncStatus: isReadOnly ? SyncStatus.READ_ONLY : SyncStatus.SYNCING,
    });

    this.bundleUnsub = this.repo.subscribeActiveHouseBundle(house.houseId, {
      isOwner,
      onRoomSnapshot: (roomSnap) => {
        const latestHouse = this.state.houses.find((h) => h.houseId === house.houseId) ?? house;
        const readOnlyNow = !canEditHouseDesign(latestHouse.role);
        if (roomSnap) {
          this.isApplyingRemoteSnapshot = true;
          try {
            this.store.applyRemoteCloudSnapshot({
              cfg: roomSnap.cfg,
              furniture: roomSnap.furniture,
            });
          } finally {
            this.isApplyingRemoteSnapshot = false;
          }
        }
        const offlineNow = typeof navigator !== 'undefined' && navigator.onLine === false;
        this.updateState({
          syncStatus: readOnlyNow
            ? SyncStatus.READ_ONLY
            : offlineNow || Boolean(roomSnap?.hasPendingWrites)
              ? SyncStatus.OFFLINE_QUEUED
              : SyncStatus.SYNCED,
        });
      },
      onScansSnapshot: (scans) => {
        this.updateState({ cloudScans: scans });
      },
      onInvitesSnapshot: (invites) => {
        this.updateState({ pendingInvites: invites });
      },
      onError: (msg) => {
        this.updateState({ syncStatus: SyncStatus.ERROR, errorMessage: msg });
      },
    });
  }

  /**
   * @private
   */
  scheduleOutboundRoomSync() {
    if (this.isApplyingRemoteSnapshot || this.destroyed) {
      return;
    }
    const user = this.state.user;
    const house = this.state.activeHouse;
    if (!user || !house || !canEditHouseDesign(house.role)) {
      return;
    }

    if (this.saveDebounceTimer !== null) {
      clearTimeout(this.saveDebounceTimer);
    }

    const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
    this.updateState({
      syncStatus: isOffline ? SyncStatus.OFFLINE_QUEUED : SyncStatus.SYNCING,
    });

    const targetHouseId = house.houseId;
    const targetUid = user.uid;
    this.saveDebounceTimer = setTimeout(() => {
      this.saveDebounceTimer = null;
      if (
        this.destroyed ||
        this.state.user?.uid !== targetUid ||
        this.state.activeHouse?.houseId !== targetHouseId ||
        !canEditHouseDesign(this.state.activeHouse?.role)
      ) {
        return;
      }
      void this.repo
        .saveRoomLayout({
          houseId: targetHouseId,
          uid: targetUid,
          roomConfig: this.store.getRoomConfig(),
          furnitureItems: this.store.getFurnitureItems(),
        })
        .then(() => {
          if (this.destroyed || this.state.activeHouse?.houseId !== targetHouseId) {
            return;
          }
          const offlineNow = typeof navigator !== 'undefined' && navigator.onLine === false;
          this.updateState({
            syncStatus: offlineNow ? SyncStatus.OFFLINE_QUEUED : SyncStatus.SYNCED,
          });
        })
        .catch(() => {
          if (!this.destroyed) {
            this.updateState({
              syncStatus: SyncStatus.ERROR,
              errorMessage: 'Failed to sync room changes to cloud.',
            });
          }
        });
    }, this.debounceMs);
  }

  /**
   * @private
   */
  refreshOnlineSyncStatus() {
    const house = this.state.activeHouse;
    if (!this.state.user || !house) {
      return;
    }
    if (!canEditHouseDesign(house.role)) {
      this.updateState({ syncStatus: SyncStatus.READ_ONLY });
      return;
    }
    const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
    this.updateState({
      syncStatus: isOffline ? SyncStatus.OFFLINE_QUEUED : SyncStatus.SYNCED,
    });
  }

  /**
   * @private
   */
  clearHouseSubscriptions() {
    if (this.saveDebounceTimer !== null) {
      clearTimeout(this.saveDebounceTimer);
      this.saveDebounceTimer = null;
    }
    this.bundleUnsub?.();
    this.bundleUnsub = null;
    this.housesUnsub?.();
    this.housesUnsub = null;
    this.subscribedHouseId = null;
    this.subscribedAsOwner = false;
  }

  destroy() {
    this.destroyed = true;
    this.clearHouseSubscriptions();
    this.authUnsub?.();
    this.authUnsub = null;
    for (const unsub of this.storeUnsubs) {
      unsub();
    }
    this.storeUnsubs = [];
    this.listeners.clear();
  }
}
