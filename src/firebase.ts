import { getApp, getApps, initializeApp } from "firebase/app";
import {
  GoogleAuthProvider, getAuth, onAuthStateChanged, signInWithPopup, signOut,
  type User,
} from "firebase/auth";
import { collection, doc, getDocs, getFirestore, setDoc, type DocumentData } from "firebase/firestore";

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
};

export const firebaseConfigured = Object.values(firebaseConfig).every(Boolean);
const app = firebaseConfigured
  ? (getApps().length ? getApp() : initializeApp(firebaseConfig))
  : null;
export const auth = app ? getAuth(app) : null;
export const db = app ? getFirestore(app) : null;
export type CloudUser = User;
export const currentCloudUser = () => auth?.currentUser ?? null;
export const watchCloudUser = (callback: (user: User | null) => void) =>
  auth ? onAuthStateChanged(auth, callback) : () => {};

export async function signInWithGoogle() {
  if (!auth) throw new Error("Cloud sign-in is not configured yet.");
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });
  return (await signInWithPopup(auth, provider)).user;
}

export async function signOutGoogle() {
  if (!auth) return;
  await signOut(auth);
}

function recordsCollection(user: User, appId: string) {
  if (!db) throw new Error("Firebase is not configured.");
  return collection(db, "users", user.uid, "apps", appId, "records");
}

function revision(record: DocumentData) {
  const value = record.updatedAt ?? record.addedAt ?? record.createdAt ?? 0;
  return typeof value === "string" ? Date.parse(value) || 0 : Number(value);
}
function firestoreData(record: object) {
  return Object.fromEntries(Object.entries(record).filter(([, value]) => value !== undefined));
}

export async function syncRecords<T extends { id: string }>(
  user: User,
  appId: string,
  localRecords: T[],
  applyLocal: (records: T[]) => Promise<void>,
): Promise<T[]> {
  const records = recordsCollection(user, appId);
  const remote = await getDocs(records);
  const remoteById = new Map(remote.docs.map((snapshot) => [snapshot.id, snapshot.data()]));
  const merged = new Map<string, T>();
  for (const snapshot of remote.docs) if (snapshot.data().deleted !== true) {
    merged.set(snapshot.id, { ...snapshot.data(), id: snapshot.id } as T);
  }
  for (const local of localRecords) {
    const cloudRecord = remoteById.get(local.id);
    if (cloudRecord?.deleted === true && revision(cloudRecord) >= revision(local as DocumentData)) continue;
    if (!cloudRecord || revision(local as DocumentData) >= revision(cloudRecord)) {
      merged.set(local.id, local);
    }
  }
  const result = [...merged.values()];
  await Promise.all(result.map((record) =>
    setDoc(doc(records, record.id), { ...firestoreData(record), deleted: false }),
  ));
  await applyLocal(result);
  return result;
}

export async function saveCloudRecord(user: User | null, appId: string, id: string, data: object) {
  if (!user || !db) return;
  await setDoc(doc(db, "users", user.uid, "apps", appId, "records", id), firestoreData({ ...data, id, deleted: false }));
}

export async function deleteCloudRecord(user: User | null, appId: string, id: string) {
  if (!user || !db) return;
  await setDoc(doc(db, "users", user.uid, "apps", appId, "records", id), {
    id, deleted: true, updatedAt: Date.now(),
  });
}

