// Sign-in with Firebase Auth (email + password). `useAuth()` gives { user, ready } to any component.
import { useSyncExternalStore } from "react";
import { createUserWithEmailAndPassword, onAuthStateChanged, signInWithEmailAndPassword, signOut, updateProfile } from "firebase/auth";
import { doc, setDoc } from "firebase/firestore";
import { auth, db } from "./firebase";

let snapshot = { user: auth.currentUser, ready: false };
const listeners = new Set();
onAuthStateChanged(auth, (user) => {
  snapshot = { user, ready: true };
  listeners.forEach((l) => l());
});

const subscribe = (fn) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

export const useAuth = () => useSyncExternalStore(subscribe, () => snapshot);
export const isLoggedIn = () => Boolean(auth.currentUser);

const MESSAGES = {
  "auth/invalid-credential": "Wrong email or password.",
  "auth/invalid-email": "That email address doesn't look right.",
  "auth/user-not-found": "No account with that email. Create one instead.",
  "auth/wrong-password": "Wrong email or password.",
  "auth/email-already-in-use": "That email already has an account. Sign in instead.",
  "auth/weak-password": "Use a password of at least 8 characters.",
  "auth/too-many-requests": "Too many tries. Wait a minute and try again.",
  "auth/network-request-failed": "No connection. Check your internet and try again.",
  "auth/operation-not-allowed": "Email sign-in isn't switched on in Firebase yet.",
};
const friendly = (err) => new Error(MESSAGES[err?.code] || "Something went wrong. Try again.");

export async function signup(email, password, chesscomUsername) {
  try {
    const { user } = await createUserWithEmailAndPassword(auth, email, password);
    if (chesscomUsername) await updateProfile(user, { displayName: chesscomUsername }).catch(() => {});
    await setDoc(doc(db, "users", user.uid), { email, chesscomUsername: chesscomUsername || "", createdAt: Date.now() }, { merge: true }).catch(() => {});
    return user;
  } catch (err) {
    throw friendly(err);
  }
}

export async function login(email, password) {
  try {
    const { user } = await signInWithEmailAndPassword(auth, email, password);
    return user;
  } catch (err) {
    throw friendly(err);
  }
}

export const logout = () => signOut(auth);

/** A fresh ID token for calls to our own server (it can verify who is asking). */
export async function getIdToken(forceRefresh = false) {
  try {
    return auth.currentUser ? await auth.currentUser.getIdToken(forceRefresh) : null;
  } catch {
    return null;
  }
}
