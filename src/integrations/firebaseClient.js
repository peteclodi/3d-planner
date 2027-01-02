/**
 * Lazy-loaded Firebase Auth + Cloud Firestore initialization for `three-d-planner-c9d93`.
 *
 * Security invariants:
 * - Dynamic `import()` keeps Firebase SDK chunks out of the critical Three.js boot path.
 * - Firebase Auth uses `indexedDBLocalPersistence` + `browserPopupRedirectResolver` ONLY
 *   (zero `localStorage` or `sessionStorage` token persistence).
 * - Cloud Firestore uses `persistentLocalCache` + `persistentMultipleTabManager` with graceful
 *   `memoryLocalCache` fallback when IndexedDB is unavailable.
 * - Never logs user objects, emails, or tokens to `console.*`.
 */

// TODO(security): Optional MFA enrollment/enforcement is deferred to upstream Google Account 2SV/Passkeys for consumer v1.

export const FIREBASE_WEB_CONFIG = Object.freeze({
  projectId: 'three-d-planner-c9d93',
  appId: '1:1066749991133:web:369ce624f08d8810252334',
  storageBucket: 'three-d-planner-c9d93.firebasestorage.app',
  apiKey: 'AIzaSyBP5FEGA4-sCWh7RKG7ZEmt2DV9CX5gdGk',
  authDomain: 'three-d-planner-c9d93.firebaseapp.com',
  messagingSenderId: '1066749991133',
});

const FIREBASE_APP_NAME = 'three-d-planner-cloud';

/**
 * @typedef {Object} FirebaseServicesBundle
 * @property {import('firebase/app').FirebaseApp} app
 * @property {import('firebase/auth').Auth} auth
 * @property {import('firebase/firestore').Firestore} db
 * @property {typeof import('firebase/auth')} authMod
 * @property {typeof import('firebase/firestore')} firestoreMod
 * @property {typeof import('firebase/app')} appMod
 */

/**
 * @typedef {Object} FirebaseStorageBundle
 * @property {import('firebase/storage').FirebaseStorage} storage
 * @property {typeof import('firebase/storage')} storageMod
 */

/** @type {Promise<FirebaseServicesBundle> | null} */
let servicesPromise = null;

/** @type {Promise<FirebaseStorageBundle> | null} */
let storagePromise = null;

/**
 * Lazily imports and initializes Firebase App, IndexedDB-only Auth, and Offline-Persistent Firestore.
 * @returns {Promise<FirebaseServicesBundle>}
 */
export function getFirebaseServices() {
  if (servicesPromise) {
    return servicesPromise;
  }

  servicesPromise = (async () => {
    const [appMod, authMod, firestoreMod] = await Promise.all([
      import('firebase/app'),
      import('firebase/auth'),
      import('firebase/firestore'),
    ]);

    const existing = appMod.getApps().find((candidate) => candidate.name === FIREBASE_APP_NAME);
    const app = existing ?? appMod.initializeApp(FIREBASE_WEB_CONFIG, FIREBASE_APP_NAME);

    /** @type {import('firebase/auth').Auth} */
    let auth;
    try {
      auth = authMod.initializeAuth(app, {
        persistence: authMod.indexedDBLocalPersistence,
        popupRedirectResolver: authMod.browserPopupRedirectResolver,
      });
    } catch {
      auth = authMod.getAuth(app);
      await authMod.setPersistence(auth, authMod.indexedDBLocalPersistence);
    }

    /** @type {import('firebase/firestore').Firestore} */
    let db;
    try {
      db = firestoreMod.initializeFirestore(app, {
        localCache: firestoreMod.persistentLocalCache({
          tabManager: firestoreMod.persistentMultipleTabManager(),
        }),
      });
    } catch {
      try {
        db = firestoreMod.initializeFirestore(app, {
          localCache: firestoreMod.memoryLocalCache(),
        });
      } catch {
        db = firestoreMod.getFirestore(app);
      }
    }

    return { app, auth, db, authMod, firestoreMod, appMod };
  })().catch((err) => {
    servicesPromise = null;
    throw err;
  });

  return servicesPromise;
}

/**
 * Lazily imports and initializes Firebase Cloud Storage on top of `getFirebaseServices()`.
 * Used strictly for `<= 64 KB` `256x256` WebP surface swatches (`houses/{houseId}/swatches/{id}.webp`).
 * @returns {Promise<FirebaseStorageBundle>}
 */
export function getFirebaseStorage() {
  if (storagePromise) {
    return storagePromise;
  }

  storagePromise = (async () => {
    const [{ app }, storageMod] = await Promise.all([
      getFirebaseServices(),
      import('firebase/storage'),
    ]);
    const storage = storageMod.getStorage(app);
    return { storage, storageMod };
  })().catch((err) => {
    storagePromise = null;
    throw err;
  });

  return storagePromise;
}

/**
 * Signs out of Firebase Auth, terminates Firestore, clears local IndexedDB cache,
 * and disposes the named Firebase app instance.
 * @returns {Promise<void>}
 */
export async function purgeFirebaseSession() {
  const activePromise = servicesPromise;
  servicesPromise = null;
  storagePromise = null;
  if (!activePromise) {
    return;
  }

  try {
    const { app, auth, db, authMod, firestoreMod, appMod } = await activePromise;
    try {
      await authMod.signOut(auth);
    } catch {
      // Ignore sign-out network errors during session teardown.
    }
    try {
      await firestoreMod.terminate(db);
      await firestoreMod.clearIndexedDbPersistence(db);
    } catch {
      // Best-effort IndexedDB cache purge (may throw if another tab holds an active lease).
    }
    try {
      await appMod.deleteApp(app);
    } catch {
      // Ignore duplicate app deletion errors.
    }
  } catch {
    // Ignore teardown failures if initialization itself never completed.
  }
}
