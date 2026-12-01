import { adminAuth } from "../firebaseAdmin.js";

// Checks the Firebase sign-in token the website sends as "Authorization: Bearer <token>".
// On success, req.userId is the user's Firebase uid.
export async function requireAuth(req, res, next) {
  const header = req.headers.authorization;
  if (!header?.startsWith("Bearer ")) {
    return res.status(401).json({ error: "Please sign in to use this." });
  }
  if (!adminAuth) {
    return res.status(503).json({ error: "The server can't check logins yet. Add FIREBASE_SERVICE_ACCOUNT on Render." });
  }
  try {
    const decoded = await adminAuth.verifyIdToken(header.slice("Bearer ".length));
    req.userId = decoded.uid;
    next();
  } catch {
    return res.status(401).json({ error: "Your sign-in expired. Sign in again." });
  }
}
