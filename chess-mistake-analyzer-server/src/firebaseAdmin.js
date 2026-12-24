// Firebase Admin: lets the server check who is calling. Needs FIREBASE_SERVICE_ACCOUNT in the environment
// (the whole service-account JSON, pasted as one value).
import "dotenv/config";
import { cert, getApps, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";

let auth = null;
try {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT?.trim();
  if (raw) {
    const account = JSON.parse(raw);
    if (account.private_key) account.private_key = account.private_key.replace(/\\n/g, "\n");
    if (!getApps().length) initializeApp({ credential: cert(account) });
    auth = getAuth();
  } else {
    console.warn("FIREBASE_SERVICE_ACCOUNT is not set: signed-in checks will fail until it is.");
  }
} catch (err) {
  console.error("Could not start Firebase Admin:", err.message);
}

export const adminAuth = auth;
