// Firebase connection. These values are public identifiers (they ship in every web app), not secrets:
// what protects the data is the rules in firestore.rules.
import { initializeApp } from "firebase/app";
import { getAuth } from "firebase/auth";
import { getFirestore } from "firebase/firestore";

const config = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || "AIzaSyAOH7VRiYBmRedDU4zYu499RxY49X4th8o",
  authDomain: "chess-lens-144a7.firebaseapp.com",
  projectId: "chess-lens-144a7",
  storageBucket: "chess-lens-144a7.firebasestorage.app",
  messagingSenderId: "288812427251",
  appId: "1:288812427251:web:200b1b04ba0f92daf45486",
};

export const app = initializeApp(config);
export const auth = getAuth(app);
export const db = getFirestore(app);
