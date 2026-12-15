export interface LazyFirestoreSdk {
  db: import('firebase/firestore').Firestore;
  auth: import('firebase/auth').Auth;
  collection: typeof import('firebase/firestore').collection;
  doc: typeof import('firebase/firestore').doc;
  getDoc: typeof import('firebase/firestore').getDoc;
  getDocFromServer: typeof import('firebase/firestore').getDocFromServer;
  getDocs: typeof import('firebase/firestore').getDocs;
  getDocsFromServer: typeof import('firebase/firestore').getDocsFromServer;
  getCountFromServer: typeof import('firebase/firestore').getCountFromServer;
  query: typeof import('firebase/firestore').query;
  where: typeof import('firebase/firestore').where;
  orderBy: typeof import('firebase/firestore').orderBy;
  startAfter: typeof import('firebase/firestore').startAfter;
  limit: typeof import('firebase/firestore').limit;
  documentId: typeof import('firebase/firestore').documentId;
  setDoc: typeof import('firebase/firestore').setDoc;
  updateDoc: typeof import('firebase/firestore').updateDoc;
  deleteDoc: typeof import('firebase/firestore').deleteDoc;
  writeBatch: typeof import('firebase/firestore').writeBatch;
  runTransaction: typeof import('firebase/firestore').runTransaction;
  deleteField: typeof import('firebase/firestore').deleteField;
  serverTimestamp: typeof import('firebase/firestore').serverTimestamp;
  Timestamp?: typeof import('firebase/firestore').Timestamp;
}

let sdkPromise: Promise<LazyFirestoreSdk> | null = null;
let injectedTestSdk: LazyFirestoreSdk | null = null;

/**
 * Test-only hook allowing automated tests to run the REAL StoreService methods
 * against an emulated Firestore SDK without touching live Firebase.
 */
export function setFirestoreSdkForTesting(mockSdk: LazyFirestoreSdk | null): void {
  injectedTestSdk = mockSdk;
  if (!mockSdk) {
    sdkPromise = null;
  }
}

/**
 * Lazily loads Firebase Firestore + Firebase app configuration on first actual need
 * (admin panel actions, authenticated sync, or local dev fallback).
 * Keeps the Firebase SDK completely out of the initial storefront bundle.
 */
export function getFirestoreSdk(): Promise<LazyFirestoreSdk> {
  if (injectedTestSdk) {
    return Promise.resolve(injectedTestSdk);
  }
  if (!sdkPromise) {
    sdkPromise = Promise.all([
      import('../lib/firebase'),
      import('firebase/firestore'),
    ]).then(([firebaseLib, fs]) => ({
      db: firebaseLib.db,
      auth: firebaseLib.auth,
      collection: fs.collection,
      doc: fs.doc,
      getDoc: fs.getDoc,
      getDocFromServer: fs.getDocFromServer,
      getDocs: fs.getDocs,
      getDocsFromServer: fs.getDocsFromServer,
      getCountFromServer: fs.getCountFromServer,
      query: fs.query,
      where: fs.where,
      orderBy: fs.orderBy,
      startAfter: fs.startAfter,
      limit: fs.limit,
      documentId: fs.documentId,
      setDoc: fs.setDoc,
      updateDoc: fs.updateDoc,
      deleteDoc: fs.deleteDoc,
      writeBatch: fs.writeBatch,
      runTransaction: fs.runTransaction,
      deleteField: fs.deleteField,
      serverTimestamp: fs.serverTimestamp,
      Timestamp: fs.Timestamp,
    }));
  }
  return sdkPromise;
}
