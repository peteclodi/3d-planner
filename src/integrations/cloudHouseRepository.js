/**
 * Cloud House Sync Repository (Firestore + deterministic in-memory test double)
 * and `CloudSyncController` wiring Google SSO, Guest-to-Cloud promotion, family invites,
 * `Owner`/`Editor`/`Viewer` RBAC, whole-house multi-floor/multi-room v2 sync, and
 * all-roles 3D spatial/threaded comment sync to `PlannerStore` and `HouseStore`.
 */

import {
  buildCommentAuthorUpdatePayload,
  buildCommentCreatePayload,
  buildCommentStatusTogglePayload,
  canCreateComment,
  canDeleteComment,
  canEditCommentText,
  canToggleCommentStatus,
  parseFirestoreCommentDoc,
} from '../domain/commentModel.js';
import { AuthStatus, HouseRole, RoomType, StoreEvent, SyncStatus } from '../domain/enums.js';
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
import {
  buildFirestoreFloorPayload,
  buildFirestoreRoomV2Payload,
  createFloorLevel,
  createRoomFromPreset,
  MAX_FLOORS_PER_HOUSE,
  parseFirestoreFloorDoc,
  parseFirestoreRoomV2Doc,
} from '../domain/houseModel.js';
import {
  buildFirestoreMaterialPayload,
  buildSwatchStoragePath,
  isValidSwatchStoragePath,
  isValidWebpMagicBytes,
  MAX_HOUSE_MATERIALS,
  parseFirestoreMaterialDoc,
} from '../domain/materialModel.js';
import { validateAndClampRoomScan } from '../domain/roomScan.js';
import { getFirebaseServices, getFirebaseStorage, purgeFirebaseSession } from './firebaseClient.js';

// TODO(security): Server-side malware/AV scanning on <= 64 KB 256x256 WebP swatches is mitigated by strict RIFF/WEBP magic-byte verification, < 65536 byte storage.rules cap, and browser image-decoder isolation onto an inert 2D <canvas>.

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
 * @property {(floors: import('../domain/houseModel.js').FloorLevel[], hasPendingWrites: boolean) => void} [onFloorsSnapshot]
 * @property {(rooms: import('../domain/houseModel.js').RoomModelV2[], hasPendingWrites: boolean) => void} [onRoomsV2Snapshot]
 * @property {(materials: import('../domain/materialModel.js').MaterialSpec[]) => void} [onMaterialsSnapshot]
 * @property {(comments: import('../domain/commentModel.js').CommentRecord[]) => void} [onCommentsSnapshot]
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
 * @property {(params: { uid: string, displayName: string, houseName: string, roomConfig: import('../domain/roomConfig.js').RoomConfig, furnitureItems: ReadonlyArray<import('../domain/furnitureCatalog.js').FurnitureItem>, houseModel?: import('../domain/houseModel.js').HouseModelV2, customMaterials?: ReadonlyArray<import('../domain/materialModel.js').MaterialSpec> }) => Promise<string>} createHouseWithInitialLayout
 * @property {(houseId: string, callbacks: ActiveHouseSubscriptionCallbacks) => (() => void)} subscribeActiveHouseBundle
 * @property {(params: { houseId: string, roomId?: string, uid: string, roomConfig: import('../domain/roomConfig.js').RoomConfig, furnitureItems: ReadonlyArray<import('../domain/furnitureCatalog.js').FurnitureItem> }) => Promise<void>} saveRoomLayout
 * @property {(params: { houseId: string, uid: string, floor: import('../domain/houseModel.js').FloorLevel, floorOrder?: string[], activeDefaultFloorId?: string }) => Promise<void>} [upsertFloor]
 * @property {(params: { houseId: string, uid: string, floorId: string, removedRoomIds: string[], floorOrder: string[], activeDefaultFloorId: string }) => Promise<void>} [deleteFloor]
 * @property {(params: { houseId: string, uid: string, room: import('../domain/houseModel.js').RoomModelV2 }) => Promise<void>} [upsertRoomV2]
 * @property {(params: { houseId: string, uid: string, roomId: string }) => Promise<void>} [deleteRoom]
 * @property {(params: { houseId: string, uid: string, material: import('../domain/materialModel.js').MaterialSpec }) => Promise<void>} [upsertMaterial]
 * @property {(params: { houseId: string, uid: string, materialId: string }) => Promise<void>} [deleteMaterial]
 * @property {(params: { houseId: string, uid: string, materialId: string, webpBytes: Uint8Array }) => Promise<string>} [uploadMaterialSwatch]
 * @property {(params: { houseId: string, uid: string, storagePath: string }) => Promise<Uint8Array | null>} [downloadMaterialSwatch]
 * @property {(params: { houseId: string, uid: string, authorName: string, input: import('../state/houseStore.js').CreateCommentInput }) => Promise<import('../domain/commentModel.js').CommentRecord>} [createComment]
 * @property {(params: { houseId: string, uid: string, authorName: string, commentId: string, text: string }) => Promise<void>} [editCommentText]
 * @property {(params: { houseId: string, uid: string, commentId: string, status: import('../domain/enums.js').CommentStatusValue }) => Promise<void>} [toggleCommentStatus]
 * @property {(params: { houseId: string, uid: string, commentId: string }) => Promise<void>} [deleteComment]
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
 * Extracts optional inbound `floorId` and `roomId` deep-link parameters from `window.location.search`.
 * @param {string} search
 * @returns {{ floorId: string | null, roomId: string | null }}
 */
function extractDeepLinkFloorAndRoom(search) {
  if (typeof search !== 'string' || search.length === 0) {
    return { floorId: null, roomId: null };
  }
  const params = new URLSearchParams(search);
  return {
    floorId: sanitizeSharedHouseId(params.get('floorId')),
    roomId: sanitizeSharedHouseId(params.get('roomId')),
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
   * @param {{ uid: string, displayName: string, houseName: string, roomConfig: import('../domain/roomConfig.js').RoomConfig, furnitureItems: ReadonlyArray<import('../domain/furnitureCatalog.js').FurnitureItem>, houseModel?: import('../domain/houseModel.js').HouseModelV2, customMaterials?: ReadonlyArray<import('../domain/materialModel.js').MaterialSpec> }} params
   * @returns {Promise<string>}
   */
  async createHouseWithInitialLayout({
    uid,
    displayName,
    houseName,
    roomConfig,
    furnitureItems,
    houseModel,
    customMaterials = [],
  }) {
    const { db, firestoreMod } = await getFirebaseServices();
    const houseRef = firestoreMod.doc(firestoreMod.collection(db, 'houses'));
    const houseId = houseRef.id;
    const serverTs = firestoreMod.serverTimestamp();
    const joinedAt = firestoreMod.Timestamp.now();

    const batch = firestoreMod.writeBatch(db);
    if (houseModel) {
      const { houseDoc } = buildInitialHouseBatchPayloads({
        uid,
        displayName,
        houseName,
        roomConfig,
        furnitureItems,
        joinedAtTimestamp: joinedAt,
        serverTimestampValue: serverTs,
      });
      const floorOrder = houseModel.floorOrder.slice(0, MAX_FLOORS_PER_HOUSE);
      batch.set(houseRef, {
        ...houseDoc,
        floorOrder: floorOrder.length > 0 ? floorOrder : [DEFAULT_FLOOR_ID],
        activeDefaultFloorId: houseModel.activeDefaultFloorId || DEFAULT_FLOOR_ID,
      });
      for (const floor of Object.values(houseModel.floors)) {
        const fRef = firestoreMod.doc(db, 'houses', houseId, 'floors', floor.id);
        batch.set(fRef, buildFirestoreFloorPayload(floor, serverTs, true));
      }
      for (const room of Object.values(houseModel.rooms)) {
        const rRef = firestoreMod.doc(db, 'houses', houseId, 'rooms', room.id);
        batch.set(rRef, buildFirestoreRoomV2Payload(room, uid, serverTs, true));
      }
      for (const mat of customMaterials.slice(0, MAX_HOUSE_MATERIALS)) {
        const mRef = firestoreMod.doc(db, 'houses', houseId, 'materials', mat.id);
        batch.set(mRef, buildFirestoreMaterialPayload(mat, houseId, uid, serverTs, true));
      }
    } else {
      const floorRef = firestoreMod.doc(db, 'houses', houseId, 'floors', DEFAULT_FLOOR_ID);
      const roomRef = firestoreMod.doc(db, 'houses', houseId, 'rooms', DEFAULT_ROOM_ID);
      const { houseDoc, floorDoc, roomDoc } = buildInitialHouseBatchPayloads({
        uid,
        displayName,
        houseName,
        roomConfig,
        furnitureItems,
        joinedAtTimestamp: joinedAt,
        serverTimestampValue: serverTs,
      });
      batch.set(houseRef, houseDoc);
      batch.set(floorRef, floorDoc);
      batch.set(roomRef, roomDoc);
    }
    await batch.commit();

    try {
      await this.upsertUserProfile(uid, { displayName, defaultHouseId: houseId });
    } catch {
      // Non-fatal if profile preference update is offline-queued.
    }

    return houseId;
  }

  /**
   * @param {import('firebase/firestore').Firestore} db
   * @param {typeof import('firebase/firestore')} firestoreMod
   * @param {string} houseId
   * @param {ActiveHouseSubscriptionCallbacks} callbacks
   * @param {() => boolean} isCancelled
   * @returns {Array<() => void>}
   */
  #attachHouseSubcollectionListeners(db, firestoreMod, houseId, callbacks, isCancelled) {
    /** @type {Array<() => void>} */
    const unsubs = [];

    const floorsCol = firestoreMod.collection(db, 'houses', houseId, 'floors');
    unsubs.push(
      firestoreMod.onSnapshot(
        floorsCol,
        { includeMetadataChanges: true },
        (querySnap) => {
          if (isCancelled() || !callbacks.onFloorsSnapshot) {
            return;
          }
          /** @type {import('../domain/houseModel.js').FloorLevel[]} */
          const floors = [];
          for (const docSnap of querySnap.docs) {
            const parsed = parseFirestoreFloorDoc(docSnap.id, docSnap.data());
            if (parsed) {
              floors.push(parsed);
            }
          }
          callbacks.onFloorsSnapshot(floors, querySnap.metadata.hasPendingWrites);
        },
        () => {}
      )
    );

    const roomsCol = firestoreMod.collection(db, 'houses', houseId, 'rooms');
    unsubs.push(
      firestoreMod.onSnapshot(
        roomsCol,
        { includeMetadataChanges: true },
        (querySnap) => {
          if (isCancelled()) {
            return;
          }
          /** @type {import('../domain/houseModel.js').RoomModelV2[]} */
          const roomsV2 = [];
          /** @type {import('firebase/firestore').QueryDocumentSnapshot | null} */
          let legacyPrimaryDoc = null;
          for (const docSnap of querySnap.docs) {
            if (docSnap.id === DEFAULT_ROOM_ID || !legacyPrimaryDoc) {
              legacyPrimaryDoc = docSnap;
            }
            const parsedV2 = parseFirestoreRoomV2Doc(docSnap.id, docSnap.data());
            if (parsedV2) {
              roomsV2.push(parsedV2);
            }
          }
          callbacks.onRoomsV2Snapshot?.(roomsV2, querySnap.metadata.hasPendingWrites);
          if (!legacyPrimaryDoc) {
            callbacks.onRoomSnapshot(null);
            return;
          }
          const parsedLegacy = deserializeCloudRoomLayout(legacyPrimaryDoc.data());
          callbacks.onRoomSnapshot(
            parsedLegacy
              ? { ...parsedLegacy, hasPendingWrites: legacyPrimaryDoc.metadata.hasPendingWrites }
              : null
          );
        },
        () => {
          if (!isCancelled()) {
            callbacks.onError?.('Live room sync interrupted.');
          }
        }
      )
    );

    const materialsCol = firestoreMod.collection(db, 'houses', houseId, 'materials');
    unsubs.push(
      firestoreMod.onSnapshot(
        materialsCol,
        (querySnap) => {
          if (isCancelled() || !callbacks.onMaterialsSnapshot) {
            return;
          }
          /** @type {import('../domain/materialModel.js').MaterialSpec[]} */
          const materials = [];
          for (const docSnap of querySnap.docs) {
            const parsed = parseFirestoreMaterialDoc(docSnap.id, docSnap.data(), houseId);
            if (parsed) {
              materials.push(parsed);
            }
          }
          callbacks.onMaterialsSnapshot(materials);
        },
        () => {}
      )
    );

    const commentsCol = firestoreMod.collection(db, 'houses', houseId, 'comments');
    unsubs.push(
      firestoreMod.onSnapshot(
        commentsCol,
        (querySnap) => {
          if (isCancelled() || !callbacks.onCommentsSnapshot) {
            return;
          }
          /** @type {import('../domain/commentModel.js').CommentRecord[]} */
          const comments = [];
          for (const docSnap of querySnap.docs) {
            const parsed = parseFirestoreCommentDoc(docSnap.id, docSnap.data());
            if (parsed) {
              comments.push(parsed);
            }
          }
          callbacks.onCommentsSnapshot(comments);
        },
        () => {}
      )
    );

    return unsubs;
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
        unsubs.push(
          ...this.#attachHouseSubcollectionListeners(
            db,
            firestoreMod,
            houseId,
            callbacks,
            () => cancelled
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
            () => {}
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
              () => {}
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
   * @param {{ houseId: string, uid: string, floor: import('../domain/houseModel.js').FloorLevel, floorOrder?: string[], activeDefaultFloorId?: string }} params
   * @returns {Promise<void>}
   */
  async upsertFloor({ houseId, floor, floorOrder, activeDefaultFloorId }) {
    const { db, firestoreMod } = await getFirebaseServices();
    const serverTs = firestoreMod.serverTimestamp();
    const floorRef = firestoreMod.doc(db, 'houses', houseId, 'floors', floor.id);
    try {
      await firestoreMod.updateDoc(floorRef, buildFirestoreFloorPayload(floor, serverTs, false));
    } catch {
      await firestoreMod.setDoc(floorRef, buildFirestoreFloorPayload(floor, serverTs, true));
    }
    if (Array.isArray(floorOrder) && floorOrder.length > 0) {
      const houseRef = firestoreMod.doc(db, 'houses', houseId);
      await firestoreMod.updateDoc(houseRef, {
        floorOrder: floorOrder.slice(0, MAX_FLOORS_PER_HOUSE),
        activeDefaultFloorId: activeDefaultFloorId || floorOrder[0],
        updatedAt: serverTs,
      });
    }
  }

  /**
   * @param {{ houseId: string, uid: string, floorId: string, removedRoomIds: string[], floorOrder: string[], activeDefaultFloorId: string }} params
   * @returns {Promise<void>}
   */
  async deleteFloor({ houseId, floorId, removedRoomIds, floorOrder, activeDefaultFloorId }) {
    const { db, firestoreMod } = await getFirebaseServices();
    const batch = firestoreMod.writeBatch(db);
    for (const roomId of removedRoomIds) {
      batch.delete(firestoreMod.doc(db, 'houses', houseId, 'rooms', roomId));
    }
    batch.delete(firestoreMod.doc(db, 'houses', houseId, 'floors', floorId));
    batch.update(firestoreMod.doc(db, 'houses', houseId), {
      floorOrder: floorOrder.slice(0, MAX_FLOORS_PER_HOUSE),
      activeDefaultFloorId,
      updatedAt: firestoreMod.serverTimestamp(),
    });
    await batch.commit();
  }

  /**
   * @param {{ houseId: string, uid: string, room: import('../domain/houseModel.js').RoomModelV2 }} params
   * @returns {Promise<void>}
   */
  async upsertRoomV2({ houseId, uid, room }) {
    const { db, firestoreMod } = await getFirebaseServices();
    const serverTs = firestoreMod.serverTimestamp();
    const roomRef = firestoreMod.doc(db, 'houses', houseId, 'rooms', room.id);
    try {
      await firestoreMod.updateDoc(
        roomRef,
        buildFirestoreRoomV2Payload(room, uid, serverTs, false)
      );
    } catch {
      await firestoreMod.setDoc(roomRef, buildFirestoreRoomV2Payload(room, uid, serverTs, true));
    }
  }

  /**
   * @param {{ houseId: string, uid: string, roomId: string }} params
   * @returns {Promise<void>}
   */
  async deleteRoom({ houseId, roomId }) {
    const { db, firestoreMod } = await getFirebaseServices();
    await firestoreMod.deleteDoc(firestoreMod.doc(db, 'houses', houseId, 'rooms', roomId));
  }

  /**
   * @param {{ houseId: string, uid: string, material: import('../domain/materialModel.js').MaterialSpec }} params
   * @returns {Promise<void>}
   */
  async upsertMaterial({ houseId, uid, material }) {
    const { db, firestoreMod } = await getFirebaseServices();
    const serverTs = firestoreMod.serverTimestamp();
    const matRef = firestoreMod.doc(db, 'houses', houseId, 'materials', material.id);
    try {
      await firestoreMod.updateDoc(
        matRef,
        buildFirestoreMaterialPayload(material, houseId, uid, serverTs, false)
      );
    } catch {
      await firestoreMod.setDoc(
        matRef,
        buildFirestoreMaterialPayload(material, houseId, uid, serverTs, true)
      );
    }
  }

  /**
   * @param {{ houseId: string, uid: string, materialId: string }} params
   * @returns {Promise<void>}
   */
  async deleteMaterial({ houseId, materialId }) {
    const { db, firestoreMod } = await getFirebaseServices();
    await firestoreMod.deleteDoc(firestoreMod.doc(db, 'houses', houseId, 'materials', materialId));
  }

  /**
   * Uploads a validated `< 64 KB` `256x256` WebP surface swatch to Firebase Cloud Storage
   * (`houses/{houseId}/swatches/{materialId}.webp`).
   * @param {{ houseId: string, uid: string, materialId: string, webpBytes: Uint8Array }} params
   * @returns {Promise<string>}
   */
  async uploadMaterialSwatch({ houseId, materialId, webpBytes }) {
    if (!isValidWebpMagicBytes(webpBytes)) {
      throw new Error('Swatch upload rejected: must be a valid RIFF/WEBP buffer under 64 KB.');
    }
    const storagePath = buildSwatchStoragePath(houseId, materialId);
    if (!isValidSwatchStoragePath(storagePath, houseId)) {
      throw new Error('Invalid swatch storage path.');
    }
    const { storage, storageMod } = await getFirebaseStorage();
    const objRef = storageMod.ref(storage, storagePath);
    await storageMod.uploadBytes(objRef, webpBytes, { contentType: 'image/webp' });
    return storagePath;
  }

  /**
   * Downloads and verifies a `< 64 KB` WebP surface swatch from Firebase Cloud Storage.
   * Permitted for `Owner`, `Editor`, and `Viewer` roles.
   * @param {{ houseId: string, uid: string, storagePath: string }} params
   * @returns {Promise<Uint8Array | null>}
   */
  async downloadMaterialSwatch({ houseId, storagePath }) {
    if (!isValidSwatchStoragePath(storagePath, houseId)) {
      return null;
    }
    const { storage, storageMod } = await getFirebaseStorage();
    const blob = await storageMod.getBlob(storageMod.ref(storage, storagePath));
    const bytes = new Uint8Array(await blob.arrayBuffer());
    return isValidWebpMagicBytes(bytes) ? bytes : null;
  }

  /**
   * @param {{ houseId: string, uid: string, authorName: string, input: import('../state/houseStore.js').CreateCommentInput }} params
   * @returns {Promise<import('../domain/commentModel.js').CommentRecord>}
   */
  async createComment({ houseId, uid, authorName, input }) {
    const { db, firestoreMod } = await getFirebaseServices();
    const commentRef = firestoreMod.doc(firestoreMod.collection(db, 'houses', houseId, 'comments'));
    const serverTs = firestoreMod.serverTimestamp();
    const payload = buildCommentCreatePayload({
      floorId: input.floorId ?? DEFAULT_FLOOR_ID,
      roomId: input.roomId ?? DEFAULT_ROOM_ID,
      targetKind: input.targetKind ?? 'room',
      targetId: input.targetId ?? null,
      anchorPosIn: input.anchorPosIn ?? null,
      cameraBookmark: input.cameraBookmark ?? null,
      parentCommentId: input.parentCommentId ?? null,
      authorUid: uid,
      authorName,
      text: input.text,
      serverTimestampValue: serverTs,
    });
    await firestoreMod.setDoc(commentRef, payload);
    const nowMs = Date.now();
    return /** @type {import('../domain/commentModel.js').CommentRecord} */ (
      parseFirestoreCommentDoc(commentRef.id, {
        ...payload,
        createdAt: nowMs,
        updatedAt: nowMs,
      })
    );
  }

  /**
   * @param {{ houseId: string, uid: string, authorName: string, commentId: string, text: string }} params
   * @returns {Promise<void>}
   */
  async editCommentText({ houseId, authorName, commentId, text }) {
    const { db, firestoreMod } = await getFirebaseServices();
    const commentRef = firestoreMod.doc(db, 'houses', houseId, 'comments', commentId);
    const payload = buildCommentAuthorUpdatePayload({
      text,
      authorName,
      serverTimestampValue: firestoreMod.serverTimestamp(),
    });
    await firestoreMod.updateDoc(commentRef, payload);
  }

  /**
   * @param {{ houseId: string, uid: string, commentId: string, status: import('../domain/enums.js').CommentStatusValue }} params
   * @returns {Promise<void>}
   */
  async toggleCommentStatus({ houseId, commentId, status }) {
    const { db, firestoreMod } = await getFirebaseServices();
    const commentRef = firestoreMod.doc(db, 'houses', houseId, 'comments', commentId);
    const payload = buildCommentStatusTogglePayload(status, firestoreMod.serverTimestamp());
    await firestoreMod.updateDoc(commentRef, payload);
  }

  /**
   * @param {{ houseId: string, uid: string, commentId: string }} params
   * @returns {Promise<void>}
   */
  async deleteComment({ houseId, commentId }) {
    const { db, firestoreMod } = await getFirebaseServices();
    await firestoreMod.deleteDoc(firestoreMod.doc(db, 'houses', houseId, 'comments', commentId));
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
 *   floors?: Array<Partial<import('../domain/houseModel.js').FloorLevel>>,
 *   rooms?: Array<Record<string, unknown>>,
 *   materials?: Array<Record<string, unknown>>,
 *   swatches?: Record<string, Uint8Array>,
 *   comments?: Array<Record<string, unknown>>,
 *   invites?: Array<{ email: string, role: 'editor' | 'viewer', invitedByUid?: string }>,
 *   scans?: CloudSavedScanEntry[],
 * }>} [houses]
 */

/**
 * @typedef {Object} MemoryHouseRecord
 * @property {Record<string, unknown>} houseDoc
 * @property {Record<string, unknown> | null} roomDoc
 * @property {Map<string, Record<string, unknown>>} floors
 * @property {Map<string, Record<string, unknown>>} rooms
 * @property {Map<string, Record<string, unknown>>} materials
 * @property {Map<string, Record<string, unknown>>} comments
 * @property {Map<string, import('../domain/householdModel.js').HouseInviteSummary>} invites
 * @property {CloudSavedScanEntry[]} scans
 */

/**
 * @param {NonNullable<InMemoryCloudRepoSeed['houses']>[number]} item
 * @returns {{ floors: Map<string, Record<string, unknown>>, rooms: Map<string, Record<string, unknown>>, floorOrder: string[], initialRoomDoc: Record<string, unknown> | null }}
 */
function buildSeededFloorsAndRooms(item) {
  /** @type {Map<string, Record<string, unknown>>} */
  const floors = new Map();
  if (Array.isArray(item.floors) && item.floors.length > 0) {
    for (const rawF of item.floors) {
      const f = createFloorLevel(rawF);
      floors.set(f.id, buildFirestoreFloorPayload(f, Date.now(), true));
    }
  } else {
    const mainF = createFloorLevel({ id: DEFAULT_FLOOR_ID, name: 'Main Floor', levelIndex: 1 });
    floors.set(mainF.id, buildFirestoreFloorPayload(mainF, Date.now(), true));
  }

  /** @type {Map<string, Record<string, unknown>>} */
  const rooms = new Map();
  if (Array.isArray(item.rooms) && item.rooms.length > 0) {
    for (const rawR of item.rooms) {
      const rId = typeof rawR.id === 'string' ? rawR.id : `room-${rooms.size + 1}`;
      const parsed = parseFirestoreRoomV2Doc(rId, rawR);
      if (parsed) {
        rooms.set(rId, buildFirestoreRoomV2Payload(parsed, item.ownerUid, Date.now(), true));
      }
    }
  }

  const hasInitialRoom = Boolean(item.roomConfig || item.furniture);
  const initialRoomDoc = hasInitialRoom
    ? {
        floorId: DEFAULT_FLOOR_ID,
        name: 'Main Room',
        roomType: 'bedroom',
        legacyRoomConfig: item.roomConfig ?? null,
        furniture: item.furniture ?? [],
        updatedByUid: item.ownerUid,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      }
    : null;

  if (initialRoomDoc && !rooms.has(DEFAULT_ROOM_ID)) {
    rooms.set(DEFAULT_ROOM_ID, initialRoomDoc);
  }

  return {
    floors,
    rooms,
    floorOrder: Array.from(floors.keys()),
    initialRoomDoc,
  };
}

/**
 * @param {NonNullable<InMemoryCloudRepoSeed['houses']>[number]} item
 * @param {Map<string, Uint8Array>} swatchBlobsMap
 * @returns {Map<string, Record<string, unknown>>}
 */
function seedMemoryMaterialsAndSwatches(item, swatchBlobsMap) {
  /** @type {Map<string, Record<string, unknown>>} */
  const materials = new Map();
  for (const rawM of item.materials ?? []) {
    const mId = typeof rawM.id === 'string' ? rawM.id : `mat-seed-${materials.size + 1}`;
    const parsedM = parseFirestoreMaterialDoc(mId, rawM, item.houseId);
    if (parsedM) {
      materials.set(
        mId,
        buildFirestoreMaterialPayload(parsedM, item.houseId, item.ownerUid, Date.now(), true)
      );
    }
  }
  for (const [sPath, sBytes] of Object.entries(item.swatches ?? {})) {
    if (isValidSwatchStoragePath(sPath, item.houseId) && isValidWebpMagicBytes(sBytes)) {
      swatchBlobsMap.set(sPath, new Uint8Array(sBytes));
    }
  }
  return materials;
}

/**
 * @param {NonNullable<InMemoryCloudRepoSeed['houses']>[number]} item
 * @returns {Map<string, import('../domain/householdModel.js').HouseInviteSummary>}
 */
function seedMemoryInvites(item) {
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
  return invites;
}

/**
 * @param {InMemoryCloudRepoSeed['houses']} seedHouses
 * @param {Map<string, Uint8Array>} swatchBlobsMap
 * @returns {Map<string, MemoryHouseRecord>}
 */
function buildSeededMemoryHouses(seedHouses, swatchBlobsMap) {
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
    const invites = seedMemoryInvites(item);
    const materials = seedMemoryMaterialsAndSwatches(item, swatchBlobsMap);
    /** @type {Map<string, Record<string, unknown>>} */
    const comments = new Map();
    for (const rawC of item.comments ?? []) {
      const cId = typeof rawC.id === 'string' ? rawC.id : `comment-seed-${comments.size + 1}`;
      comments.set(cId, { ...rawC });
    }

    const { floors, rooms, floorOrder, initialRoomDoc } = buildSeededFloorsAndRooms(item);
    housesMap.set(item.houseId, {
      houseDoc: {
        ownerUid: item.ownerUid,
        name: sanitizeHouseName(item.name),
        schemaVersion: 2,
        memberUids,
        members,
        floorOrder,
        activeDefaultFloorId: floorOrder[0] ?? DEFAULT_FLOOR_ID,
      },
      roomDoc: initialRoomDoc,
      floors,
      rooms,
      materials,
      comments,
      invites,
      scans: [...(item.scans ?? [])],
    });
  }
  return housesMap;
}

/**
 * Emits a memory-house bundle snapshot to `ActiveHouseSubscriptionCallbacks`.
 * @param {string} houseId
 * @param {MemoryHouseRecord | undefined} record
 * @param {ActiveHouseSubscriptionCallbacks} callbacks
 */
function emitInMemoryHouseBundle(houseId, record, callbacks) {
  if (!record) {
    callbacks.onRoomSnapshot(null);
    callbacks.onFloorsSnapshot?.([], false);
    callbacks.onRoomsV2Snapshot?.([], false);
    callbacks.onMaterialsSnapshot?.([]);
    callbacks.onCommentsSnapshot?.([]);
    callbacks.onScansSnapshot([]);
    callbacks.onInvitesSnapshot([]);
    return;
  }
  const parsedFloors = Array.from(record.floors.entries())
    .map(([id, data]) => parseFirestoreFloorDoc(id, data))
    .filter((f) => f !== null);
  const parsedRooms = Array.from(record.rooms.entries())
    .map(([id, data]) => parseFirestoreRoomV2Doc(id, data))
    .filter((r) => r !== null);
  const parsedMaterials = Array.from(record.materials.entries())
    .map(([id, data]) => parseFirestoreMaterialDoc(id, data, houseId))
    .filter((m) => m !== null);
  const parsedComments = Array.from(record.comments.entries())
    .map(([id, data]) => parseFirestoreCommentDoc(id, data))
    .filter((c) => c !== null);

  callbacks.onFloorsSnapshot?.(parsedFloors, false);
  callbacks.onRoomsV2Snapshot?.(parsedRooms, false);
  callbacks.onMaterialsSnapshot?.(parsedMaterials);
  callbacks.onCommentsSnapshot?.(parsedComments);

  const primaryRoomDoc = record.rooms.get(DEFAULT_ROOM_ID) ?? record.roomDoc;
  const parsedRoom = primaryRoomDoc ? deserializeCloudRoomLayout(primaryRoomDoc) : null;
  callbacks.onRoomSnapshot(parsedRoom ? { ...parsedRoom, hasPendingWrites: false } : null);
  callbacks.onScansSnapshot([...record.scans]);
  callbacks.onInvitesSnapshot(callbacks.isOwner ? Array.from(record.invites.values()) : []);
}

/**
 * Deterministic, RBAC-enforcing in-memory `CloudHouseRepository` for Vitest and Playwright E2E.
 * Never writes anything to `localStorage` or `sessionStorage`.
 * @param {InMemoryCloudRepoSeed} [seed={}]
 * @returns {CloudHouseRepository & {
 *   uploadMaterialSwatch: NonNullable<CloudHouseRepository['uploadMaterialSwatch']>,
 *   downloadMaterialSwatch: NonNullable<CloudHouseRepository['downloadMaterialSwatch']>,
 *   upsertMaterial: NonNullable<CloudHouseRepository['upsertMaterial']>,
 *   deleteMaterial: NonNullable<CloudHouseRepository['deleteMaterial']>,
 *   pushRemoteRoomUpdate: (houseId: string, roomConfig: import('../domain/roomConfig.js').RoomConfig, furnitureItems: ReadonlyArray<import('../domain/furnitureCatalog.js').FurnitureItem>, authorUid?: string) => void,
 *   inspectHouses: () => Map<string, MemoryHouseRecord>,
 *   inspectSwatches: () => Map<string, Uint8Array>,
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
  let commentCounter = 1;

  /** @type {Map<string, Uint8Array>} */
  const swatchBlobsMap = new Map();
  const housesMap = buildSeededMemoryHouses(seed.houses, swatchBlobsMap);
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

  /**
   * @param {string} houseId
   * @param {string} uid
   * @returns {{ record: MemoryHouseRecord, role: import('../domain/enums.js').HouseRoleValue }}
   */
  const requireMemberRole = (houseId, uid) => {
    const record = housesMap.get(houseId);
    if (!record) {
      throw new Error('House not found.');
    }
    const summary = parseHouseSummary(houseId, record.houseDoc, uid);
    if (!summary) {
      throw new Error('Permission denied: not a member of this house.');
    }
    return { record, role: summary.role };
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
      houseModel,
      customMaterials = [],
    }) {
      const houseId = `house-mem-${houseCounter}`;
      houseCounter += 1;
      const now = Date.now();
      const { houseDoc, floorDoc, roomDoc } = buildInitialHouseBatchPayloads({
        uid,
        displayName,
        houseName,
        roomConfig,
        furnitureItems,
        joinedAtTimestamp: now,
        serverTimestampValue: now,
      });

      /** @type {Map<string, Record<string, unknown>>} */
      const floors = new Map();
      /** @type {Map<string, Record<string, unknown>>} */
      const rooms = new Map();
      /** @type {Map<string, Record<string, unknown>>} */
      const materials = new Map();

      if (houseModel) {
        houseDoc.floorOrder = houseModel.floorOrder.slice(0, MAX_FLOORS_PER_HOUSE);
        houseDoc.activeDefaultFloorId = houseModel.activeDefaultFloorId || DEFAULT_FLOOR_ID;
        for (const floor of Object.values(houseModel.floors)) {
          floors.set(floor.id, buildFirestoreFloorPayload(floor, now, true));
        }
        for (const room of Object.values(houseModel.rooms)) {
          rooms.set(room.id, buildFirestoreRoomV2Payload(room, uid, now, true));
        }
        for (const mat of customMaterials.slice(0, MAX_HOUSE_MATERIALS)) {
          materials.set(mat.id, buildFirestoreMaterialPayload(mat, houseId, uid, now, true));
        }
      } else {
        floors.set(DEFAULT_FLOOR_ID, floorDoc);
        rooms.set(DEFAULT_ROOM_ID, roomDoc);
      }

      housesMap.set(houseId, {
        houseDoc,
        roomDoc: rooms.get(DEFAULT_ROOM_ID) ?? roomDoc,
        floors,
        rooms,
        materials,
        comments: new Map(),
        invites: new Map(),
        scans: [],
      });
      profilesMap.set(uid, { defaultHouseId: houseId });
      notifyAllHouses();
      return houseId;
    },

    subscribeActiveHouseBundle(houseId, callbacks) {
      const emit = () => emitInMemoryHouseBundle(houseId, housesMap.get(houseId), callbacks);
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

    async saveRoomLayout({ houseId, roomId = DEFAULT_ROOM_ID, uid, roomConfig, furnitureItems }) {
      const { record, role } = requireMemberRole(houseId, uid);
      if (!canEditHouseDesign(role)) {
        throw new Error('Permission denied: Viewer role is read-only.');
      }
      const { legacyRoomConfig, furniture } = serializeRoomForCloud(roomConfig, furnitureItems);
      const existing = record.rooms.get(roomId);
      const updatedDoc = {
        floorId: DEFAULT_FLOOR_ID,
        name: 'Main Room',
        roomType: 'bedroom',
        ...(existing ?? {}),
        furniture,
        legacyRoomConfig,
        updatedByUid: uid,
        createdAt: existing?.createdAt ?? Date.now(),
        updatedAt: Date.now(),
      };
      record.rooms.set(roomId, updatedDoc);
      if (roomId === DEFAULT_ROOM_ID) {
        record.roomDoc = updatedDoc;
      }
      notifyHouseBundle(houseId);
    },

    async upsertFloor({ houseId, uid, floor, floorOrder, activeDefaultFloorId }) {
      const { record, role } = requireMemberRole(houseId, uid);
      if (!canEditHouseDesign(role)) {
        throw new Error('Permission denied: Viewer role cannot modify floors.');
      }
      const existing = record.floors.get(floor.id);
      const now = Date.now();
      const payload = buildFirestoreFloorPayload(floor, now, !existing);
      record.floors.set(floor.id, existing ? { ...existing, ...payload } : payload);
      if (Array.isArray(floorOrder) && floorOrder.length > 0) {
        record.houseDoc.floorOrder = floorOrder.slice(0, MAX_FLOORS_PER_HOUSE);
        record.houseDoc.activeDefaultFloorId = activeDefaultFloorId || floorOrder[0];
        notifyAllHouses();
      }
      notifyHouseBundle(houseId);
    },

    async deleteFloor({ houseId, uid, floorId, removedRoomIds, floorOrder, activeDefaultFloorId }) {
      const { record, role } = requireMemberRole(houseId, uid);
      if (!canEditHouseDesign(role)) {
        throw new Error('Permission denied: Viewer role cannot delete floors.');
      }
      for (const rId of removedRoomIds) {
        record.rooms.delete(rId);
      }
      record.floors.delete(floorId);
      record.houseDoc.floorOrder = floorOrder.slice(0, MAX_FLOORS_PER_HOUSE);
      record.houseDoc.activeDefaultFloorId = activeDefaultFloorId;
      notifyAllHouses();
      notifyHouseBundle(houseId);
    },

    async upsertRoomV2({ houseId, uid, room }) {
      const { record, role } = requireMemberRole(houseId, uid);
      if (!canEditHouseDesign(role)) {
        throw new Error('Permission denied: Viewer role cannot modify rooms.');
      }
      const existing = record.rooms.get(room.id);
      const now = Date.now();
      const payload = buildFirestoreRoomV2Payload(room, uid, now, !existing);
      const merged = existing ? { ...existing, ...payload } : payload;
      record.rooms.set(room.id, merged);
      if (room.id === DEFAULT_ROOM_ID) {
        record.roomDoc = merged;
      }
      notifyHouseBundle(houseId);
    },

    async deleteRoom({ houseId, uid, roomId }) {
      const { record, role } = requireMemberRole(houseId, uid);
      if (!canEditHouseDesign(role)) {
        throw new Error('Permission denied: Viewer role cannot delete rooms.');
      }
      record.rooms.delete(roomId);
      notifyHouseBundle(houseId);
    },

    async upsertMaterial({ houseId, uid, material }) {
      const { record, role } = requireMemberRole(houseId, uid);
      if (!canEditHouseDesign(role)) {
        throw new Error('Permission denied: Viewer role cannot modify materials.');
      }
      const existing = record.materials.get(material.id);
      const now = Date.now();
      const payload = buildFirestoreMaterialPayload(material, houseId, uid, now, !existing);
      const merged = existing ? { ...existing, ...payload } : payload;
      record.materials.set(material.id, merged);
      notifyHouseBundle(houseId);
    },

    async deleteMaterial({ houseId, uid, materialId }) {
      const { record, role } = requireMemberRole(houseId, uid);
      if (!canEditHouseDesign(role)) {
        throw new Error('Permission denied: Viewer role cannot delete materials.');
      }
      record.materials.delete(materialId);
      const storagePath = buildSwatchStoragePath(houseId, materialId);
      swatchBlobsMap.delete(storagePath);
      notifyHouseBundle(houseId);
    },

    async uploadMaterialSwatch({ houseId, uid, materialId, webpBytes }) {
      const { role } = requireMemberRole(houseId, uid);
      if (!canEditHouseDesign(role)) {
        throw new Error('Permission denied: Viewer role cannot upload material swatches.');
      }
      if (!isValidWebpMagicBytes(webpBytes)) {
        throw new Error('Swatch upload rejected: must be a valid RIFF/WEBP buffer under 64 KB.');
      }
      const storagePath = buildSwatchStoragePath(houseId, materialId);
      if (!isValidSwatchStoragePath(storagePath, houseId)) {
        throw new Error('Invalid swatch storage path.');
      }
      swatchBlobsMap.set(storagePath, new Uint8Array(webpBytes));
      return storagePath;
    },

    async downloadMaterialSwatch({ houseId, uid, storagePath }) {
      requireMemberRole(houseId, uid);
      if (!isValidSwatchStoragePath(storagePath, houseId)) {
        return null;
      }
      const stored = swatchBlobsMap.get(storagePath);
      return stored && isValidWebpMagicBytes(stored) ? new Uint8Array(stored) : null;
    },

    async createComment({ houseId, uid, authorName, input }) {
      const { record, role } = requireMemberRole(houseId, uid);
      if (!canCreateComment(role)) {
        throw new Error('Permission denied: cannot post comment.');
      }
      const now = Date.now();
      const commentId = `comment-mem-${commentCounter++}`;
      const payload = buildCommentCreatePayload({
        floorId: input.floorId ?? DEFAULT_FLOOR_ID,
        roomId: input.roomId ?? DEFAULT_ROOM_ID,
        targetKind: input.targetKind ?? 'room',
        targetId: input.targetId ?? null,
        anchorPosIn: input.anchorPosIn ?? null,
        cameraBookmark: input.cameraBookmark ?? null,
        parentCommentId: input.parentCommentId ?? null,
        authorUid: uid,
        authorName,
        text: input.text,
        serverTimestampValue: now,
      });
      record.comments.set(commentId, payload);
      notifyHouseBundle(houseId);
      return /** @type {import('../domain/commentModel.js').CommentRecord} */ (
        parseFirestoreCommentDoc(commentId, payload)
      );
    },

    async editCommentText({ houseId, uid, authorName, commentId, text }) {
      const { record } = requireMemberRole(houseId, uid);
      const rawExisting = record.comments.get(commentId);
      const parsed = rawExisting ? parseFirestoreCommentDoc(commentId, rawExisting) : null;
      if (!parsed || !canEditCommentText(parsed, uid)) {
        throw new Error('Permission denied: only the author can edit comment text.');
      }
      const patch = buildCommentAuthorUpdatePayload({
        text,
        authorName,
        serverTimestampValue: Date.now(),
      });
      record.comments.set(commentId, { ...rawExisting, ...patch });
      notifyHouseBundle(houseId);
    },

    async toggleCommentStatus({ houseId, uid, commentId, status }) {
      const { record, role } = requireMemberRole(houseId, uid);
      const rawExisting = record.comments.get(commentId);
      const parsed = rawExisting ? parseFirestoreCommentDoc(commentId, rawExisting) : null;
      if (!parsed || !canToggleCommentStatus(parsed, uid, role)) {
        throw new Error('Permission denied: cannot toggle comment status.');
      }
      const patch = buildCommentStatusTogglePayload(status, Date.now());
      record.comments.set(commentId, { ...rawExisting, ...patch });
      notifyHouseBundle(houseId);
    },

    async deleteComment({ houseId, uid, commentId }) {
      const { record, role } = requireMemberRole(houseId, uid);
      const rawExisting = record.comments.get(commentId);
      const parsed = rawExisting ? parseFirestoreCommentDoc(commentId, rawExisting) : null;
      if (!parsed || !canDeleteComment(parsed, uid, role)) {
        throw new Error('Permission denied: cannot delete comment.');
      }
      record.comments.delete(commentId);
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
      const updatedDoc = {
        floorId: DEFAULT_FLOOR_ID,
        name: 'Main Room',
        roomType: 'bedroom',
        furniture,
        legacyRoomConfig,
        updatedByUid: authorUid,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      record.roomDoc = updatedDoc;
      record.rooms.set(DEFAULT_ROOM_ID, updatedDoc);
      notifyHouseBundle(houseId);
    },

    inspectHouses() {
      return housesMap;
    },

    inspectSwatches() {
      return swatchBlobsMap;
    },
  };
}

/**
 * Resolves the active `CloudHouseRepository`, honoring an explicit `options.cloudRepository`
 * or `globalThis.__3D_PLANNER_TEST_CLOUD_REPO__`.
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
 * family invite administration, whole-house v2 sync, and all-roles 3D comment sync.
 */
export class CloudSyncController {
  /**
   * @param {Object} options
   * @param {import('../state/plannerStore.js').PlannerStore} options.store
   * @param {import('../state/houseStore.js').HouseStore} [options.houseStore]
   * @param {CloudHouseRepository} [options.cloudRepository]
   * @param {number} [options.debounceMs=LIVE_SYNC_DEBOUNCE_MS]
   * @param {() => string} [options.getLocationSearch]
   * @param {(() => void) | null} [options.onAfterSignOut]
   */
  constructor({
    store,
    houseStore,
    cloudRepository,
    debounceMs = LIVE_SYNC_DEBOUNCE_MS,
    getLocationSearch,
    onAfterSignOut = null,
  }) {
    this.store = store;
    this.houseStore = houseStore ?? null;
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
    /** @type {import('../domain/houseModel.js').FloorLevel[]} */
    this.latestCloudFloors = [];
    /** @type {import('../domain/houseModel.js').RoomModelV2[]} */
    this.latestCloudRooms = [];
    /** @type {boolean} */
    this.destroyed = false;

    if (this.houseStore) {
      this.#wireHouseStoreAdapters(this.houseStore);
    }
  }

  /**
   * @param {import('../state/houseStore.js').HouseStore} houseStore
   */
  #wireHouseStoreAdapters(houseStore) {
    houseStore.setCloudCommentAdapter({
      getActorContext: () => ({
        isCloudActive: Boolean(this.state.user && this.state.activeHouse),
        uid: this.state.user?.uid ?? null,
        displayName: this.state.user?.displayName ?? DEFAULT_DISPLAY_NAME,
        role: this.state.activeHouse?.role ?? null,
      }),
      createComment: async (input) => {
        const user = this.state.user;
        const house = this.state.activeHouse;
        if (!user || !house || !this.repo.createComment) {
          throw new Error('Not connected to a cloud house.');
        }
        return this.repo.createComment({
          houseId: house.houseId,
          uid: user.uid,
          authorName: user.displayName,
          input,
        });
      },
      editCommentText: async (commentId, text) => {
        const user = this.state.user;
        const house = this.state.activeHouse;
        if (!user || !house || !this.repo.editCommentText) {
          throw new Error('Not connected to a cloud house.');
        }
        await this.repo.editCommentText({
          houseId: house.houseId,
          uid: user.uid,
          authorName: user.displayName,
          commentId,
          text,
        });
      },
      toggleCommentStatus: async (commentId, nextStatus) => {
        const user = this.state.user;
        const house = this.state.activeHouse;
        if (!user || !house || !this.repo.toggleCommentStatus) {
          throw new Error('Not connected to a cloud house.');
        }
        await this.repo.toggleCommentStatus({
          houseId: house.houseId,
          uid: user.uid,
          commentId,
          status: nextStatus,
        });
      },
      deleteComment: async (commentId) => {
        const user = this.state.user;
        const house = this.state.activeHouse;
        if (!user || !house || !this.repo.deleteComment) {
          throw new Error('Not connected to a cloud house.');
        }
        await this.repo.deleteComment({
          houseId: house.houseId,
          uid: user.uid,
          commentId,
        });
      },
    });

    houseStore.setStructureSyncListener((mutation) => {
      this.#handleHouseStructureMutation(houseStore, mutation);
    });
  }

  /**
   * @param {import('../state/houseStore.js').HouseStore} houseStore
   * @param {import('../state/houseStore.js').HouseStructureMutation} mutation
   */
  #handleHouseStructureMutation(houseStore, mutation) {
    if (this.isApplyingRemoteSnapshot || this.destroyed) {
      return;
    }
    const user = this.state.user;
    const house = this.state.activeHouse;
    if (!user || !house || !canEditHouseDesign(house.role)) {
      return;
    }

    if (mutation.kind === 'room_upsert') {
      this.scheduleOutboundRoomSync(mutation.roomId);
      return;
    }

    void this.#flushStructuralMutation(house.houseId, user.uid, houseStore, mutation);
  }

  /**
   * @param {string} houseId
   * @param {string} uid
   * @param {import('../state/houseStore.js').HouseStore} houseStore
   * @param {string} materialId
   */
  async #syncSingleMaterialToRepo(houseId, uid, houseStore, materialId) {
    let mat = houseStore.getMaterialById(materialId);
    if (!mat) {
      return;
    }
    const localBytes = houseStore.getLocalSwatchBytes(materialId);
    if (
      localBytes &&
      isValidWebpMagicBytes(localBytes) &&
      this.repo.uploadMaterialSwatch &&
      !isValidSwatchStoragePath(mat.swatchStoragePath, houseId)
    ) {
      const uploadedPath = await this.repo.uploadMaterialSwatch({
        houseId,
        uid,
        materialId: mat.id,
        webpBytes: localBytes,
      });
      houseStore.attachUploadedSwatchStoragePath(mat.id, uploadedPath);
      mat = houseStore.getMaterialById(materialId) ?? { ...mat, swatchStoragePath: uploadedPath };
    }
    await this.repo.upsertMaterial?.({ houseId, uid, material: mat });
  }

  /**
   * @param {string} houseId
   * @param {string} uid
   * @param {import('../domain/houseModel.js').HouseModelV2} model
   */
  async #replaceAllFloorsAndRooms(houseId, uid, model) {
    for (const floor of Object.values(model.floors)) {
      await this.repo.upsertFloor?.({
        houseId,
        uid,
        floor,
        floorOrder: model.floorOrder,
        activeDefaultFloorId: model.activeDefaultFloorId,
      });
    }
    for (const room of Object.values(model.rooms)) {
      await this.repo.upsertRoomV2?.({ houseId, uid, room });
    }
    if (this.houseStore) {
      for (const mat of this.houseStore.getCustomMaterials()) {
        await this.#syncSingleMaterialToRepo(houseId, uid, this.houseStore, mat.id);
      }
    }
  }

  /**
   * @param {string} houseId
   * @param {string} uid
   * @param {import('../state/houseStore.js').HouseStore} houseStore
   * @param {import('../state/houseStore.js').HouseStructureMutation} mutation
   */
  async #applyStructureMutationToRepo(houseId, uid, houseStore, mutation) {
    const model = houseStore.toHouseModelV2();
    if (mutation.kind === 'material_upsert') {
      await this.#syncSingleMaterialToRepo(houseId, uid, houseStore, mutation.materialId);
      return;
    }
    if (mutation.kind === 'material_delete') {
      await this.repo.deleteMaterial?.({ houseId, uid, materialId: mutation.materialId });
      return;
    }
    if (mutation.kind === 'floor_upsert') {
      const floor = houseStore.getFloorById(mutation.floorId);
      if (floor) {
        await this.repo.upsertFloor?.({
          houseId,
          uid,
          floor,
          floorOrder: model.floorOrder,
          activeDefaultFloorId: model.activeDefaultFloorId,
        });
      }
      const room = mutation.roomId ? houseStore.getRoomById(mutation.roomId) : null;
      if (room) {
        await this.repo.upsertRoomV2?.({ houseId, uid, room });
      }
      return;
    }
    if (mutation.kind === 'floor_delete') {
      await this.repo.deleteFloor?.({
        houseId,
        uid,
        floorId: mutation.floorId,
        removedRoomIds: mutation.removedRoomIds,
        floorOrder: model.floorOrder,
        activeDefaultFloorId: model.activeDefaultFloorId,
      });
      return;
    }
    if (mutation.kind === 'room_delete') {
      await this.repo.deleteRoom?.({ houseId, uid, roomId: mutation.roomId });
      return;
    }
    if (mutation.kind === 'house_replace') {
      await this.#replaceAllFloorsAndRooms(houseId, uid, model);
    }
  }

  /**
   * @param {string} houseId
   * @param {string} uid
   * @param {import('../state/houseStore.js').HouseStore} houseStore
   * @param {import('../state/houseStore.js').HouseStructureMutation} mutation
   */
  async #flushStructuralMutation(houseId, uid, houseStore, mutation) {
    try {
      await this.#applyStructureMutationToRepo(houseId, uid, houseStore, mutation);
      this.refreshOnlineSyncStatus();
    } catch {
      if (!this.destroyed) {
        this.updateState({
          syncStatus: SyncStatus.ERROR,
          errorMessage: 'Failed to sync house structure to cloud.',
        });
      }
    }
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

    const search = this.getLocationSearch();
    const deepTarget = extractDeepLinkFloorAndRoom(search);
    if (this.houseStore && (deepTarget.floorId || deepTarget.roomId)) {
      this.houseStore.setPreferredNavigationTarget(deepTarget);
    }

    if (!this.houseStore) {
      const onLocalDesignMutated = () => {
        this.scheduleOutboundRoomSync();
      };
      this.storeUnsubs.push(
        this.store.subscribe(StoreEvent.ROOM_CHANGED, onLocalDesignMutated),
        this.store.subscribe(StoreEvent.FURNITURE_CHANGED, onLocalDesignMutated)
      );
    }

    const onOnlineStatusChanged = () => {
      this.refreshOnlineSyncStatus();
    };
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
    this.houseStore?.resetToLocalGuestHouse();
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
        ...(this.houseStore
          ? {
              houseModel: this.houseStore.toHouseModelV2(),
              customMaterials: this.houseStore.getCustomMaterials(),
            }
          : {}),
      });
      if (this.houseStore && !this.store.isReadOnly()) {
        for (const mat of this.houseStore.getCustomMaterials()) {
          await this.#syncSingleMaterialToRepo(newHouseId, user.uid, this.houseStore, mat.id).catch(
            () => {}
          );
        }
      }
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
    if (this.houseStore) {
      return {
        houseId: house ? house.houseId : null,
        floorId: this.houseStore.getActiveFloorId() || (house ? DEFAULT_FLOOR_ID : null),
        roomId: this.houseStore.getActiveRoomId() || (house ? DEFAULT_ROOM_ID : 'default-room'),
      };
    }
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
   * Downloads validated `< 64 KB` WebP swatch bytes from Cloud Storage for the active house.
   * Permitted for `Owner`, `Editor`, and `Viewer` roles.
   * @param {string} storagePath
   * @returns {Promise<Uint8Array | null>}
   */
  async downloadSwatchBytes(storagePath) {
    const user = this.state.user;
    const house = this.state.activeHouse;
    if (!user || !house || !this.repo.downloadMaterialSwatch) {
      return null;
    }
    try {
      return await this.repo.downloadMaterialSwatch({
        houseId: house.houseId,
        uid: user.uid,
        storagePath,
      });
    } catch {
      return null;
    }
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

    const search = this.getLocationSearch();
    const urlHouseId = extractSharedHouseIdFromSearch(search);
    if (urlHouseId) {
      this.preferredHouseId = urlHouseId;
    }
    const deepTarget = extractDeepLinkFloorAndRoom(search);
    if (this.houseStore && (deepTarget.floorId || deepTarget.roomId)) {
      this.houseStore.setPreferredNavigationTarget(deepTarget);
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
          ...(this.houseStore
            ? {
                houseModel: this.houseStore.toHouseModelV2(),
                customMaterials: this.houseStore.getCustomMaterials(),
              }
            : {}),
        });
        if (this.houseStore && !this.store.isReadOnly()) {
          for (const mat of this.houseStore.getCustomMaterials()) {
            await this.#syncSingleMaterialToRepo(
              createdId,
              user.uid,
              this.houseStore,
              mat.id
            ).catch(() => {});
          }
        }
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
   * Rebuilds and applies the composite `HouseModelV2` into `HouseStore` whenever cloud
   * floors or rooms arrive.
   * @param {import('../domain/householdModel.js').CloudHouseSummary} house
   */
  #syncRemoteHouseModelToHouseStore(house) {
    if (!this.houseStore || this.latestCloudRooms.length === 0) {
      return;
    }
    /** @type {Record<string, import('../domain/houseModel.js').FloorLevel>} */
    const floorsRec = {};
    for (const f of this.latestCloudFloors) {
      floorsRec[f.id] = f;
    }
    if (Object.keys(floorsRec).length === 0) {
      floorsRec[DEFAULT_FLOOR_ID] = createFloorLevel({ id: DEFAULT_FLOOR_ID, name: 'Main Floor' });
    }
    /** @type {Record<string, import('../domain/houseModel.js').RoomModelV2>} */
    const roomsRec = {};
    for (const r of this.latestCloudRooms) {
      const targetFloor = floorsRec[r.floorId] ? r.floorId : Object.keys(floorsRec)[0];
      roomsRec[r.id] = { ...r, floorId: targetFloor };
    }
    if (Object.keys(roomsRec).length === 0) {
      const fallbackFloorId = Object.keys(floorsRec)[0];
      const fallbackRoom = createRoomFromPreset(RoomType.BEDROOM, {
        id: DEFAULT_ROOM_ID,
        floorId: fallbackFloorId,
        name: 'Main Room',
      });
      roomsRec[fallbackRoom.id] = fallbackRoom;
    }

    const floorOrder = [
      ...house.floorOrder.filter((id) => Boolean(floorsRec[id])),
      ...Object.keys(floorsRec).filter((id) => !house.floorOrder.includes(id)),
    ];
    const activeDefaultFloorId =
      house.activeDefaultFloorId && floorsRec[house.activeDefaultFloorId]
        ? house.activeDefaultFloorId
        : (floorOrder[0] ?? DEFAULT_FLOOR_ID);

    this.isApplyingRemoteSnapshot = true;
    try {
      this.houseStore.replaceWithHouseModel(
        {
          id: house.houseId,
          name: house.name,
          schemaVersion: 2,
          floorOrder,
          activeDefaultFloorId,
          floors: floorsRec,
          rooms: roomsRec,
          savedColors: this.store.getRoomColorPresets(),
        },
        { isRemote: true }
      );
    } finally {
      this.isApplyingRemoteSnapshot = false;
    }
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
      this.#syncRemoteHouseModelToHouseStore(house);
      return;
    }

    this.bundleUnsub?.();
    this.subscribedHouseId = house.houseId;
    this.subscribedAsOwner = isOwner;
    this.latestCloudFloors = [];
    this.latestCloudRooms = [];

    this.updateState({
      activeHouse: house,
      pendingInvites: [],
      cloudScans: [],
      syncStatus: isReadOnly ? SyncStatus.READ_ONLY : SyncStatus.SYNCING,
    });

    this.bundleUnsub = this.repo.subscribeActiveHouseBundle(house.houseId, {
      isOwner,
      onFloorsSnapshot: (floors) => {
        this.latestCloudFloors = floors;
        const latestHouse = this.state.houses.find((h) => h.houseId === house.houseId) ?? house;
        this.#syncRemoteHouseModelToHouseStore(latestHouse);
      },
      onRoomsV2Snapshot: (rooms, hasPendingWrites) => {
        this.latestCloudRooms = rooms;
        const latestHouse = this.state.houses.find((h) => h.houseId === house.houseId) ?? house;
        const readOnlyNow = !canEditHouseDesign(latestHouse.role);
        this.#syncRemoteHouseModelToHouseStore(latestHouse);
        const offlineNow = typeof navigator !== 'undefined' && navigator.onLine === false;
        this.updateState({
          syncStatus: readOnlyNow
            ? SyncStatus.READ_ONLY
            : offlineNow || hasPendingWrites
              ? SyncStatus.OFFLINE_QUEUED
              : SyncStatus.SYNCED,
        });
      },
      onCommentsSnapshot: (comments) => {
        this.houseStore?.setCloudCommentsSnapshot(comments);
      },
      onMaterialsSnapshot: (materials) => {
        this.houseStore?.setCloudMaterialsSnapshot(materials);
      },
      onRoomSnapshot: (roomSnap) => {
        const latestHouse = this.state.houses.find((h) => h.houseId === house.houseId) ?? house;
        const readOnlyNow = !canEditHouseDesign(latestHouse.role);
        if (!this.houseStore && roomSnap) {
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
   * @param {string} [explicitRoomId]
   */
  scheduleOutboundRoomSync(explicitRoomId) {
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
    const targetRoomId = explicitRoomId ?? this.houseStore?.getActiveRoomId() ?? DEFAULT_ROOM_ID;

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
      const roomV2 = this.houseStore?.getRoomById(targetRoomId);
      const savePromise =
        roomV2 && this.repo.upsertRoomV2
          ? this.repo.upsertRoomV2({
              houseId: targetHouseId,
              uid: targetUid,
              room: roomV2,
            })
          : this.repo.saveRoomLayout({
              houseId: targetHouseId,
              roomId: targetRoomId,
              uid: targetUid,
              roomConfig: this.store.getRoomConfig(),
              furnitureItems: this.store.getFurnitureItems(),
            });

      void savePromise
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
    this.latestCloudFloors = [];
    this.latestCloudRooms = [];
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
