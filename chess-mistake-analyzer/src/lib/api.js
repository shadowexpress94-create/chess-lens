// Saving analysed games to the signed-in user's own space in Firestore (users/{uid}/games/{id}).
// Sign-in lives in ./auth.js; the names are re-exported here so older imports keep working.
import { doc, setDoc } from "firebase/firestore";
import { auth, db } from "./firebase";
import { hash53 } from "./hash";

export { signup, login, logout, isLoggedIn } from "./auth";

/** Save one analysed game (one document per chess.com game, so saving it again just overwrites it). */
export async function saveGame(gameData) {
  const user = auth.currentUser;
  if (!user) throw new Error("Not signed in.");
  const id = hash53(String(gameData.chesscomGameId || gameData.pgn || Math.random()));
  await setDoc(doc(db, "users", user.uid, "games", id), { ...gameData, savedAt: Date.now() });
  return { id };
}
