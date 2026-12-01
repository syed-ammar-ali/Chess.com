const { adminAuth } = require("../config/firebase-admin");

/**
 * Verifies Firebase ID token from Authorization: Bearer <token> header.
 */
async function requireAuth(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return req.path.startsWith("/api/")
      ? res.status(401).json({ error: "Unauthorized: Missing token" })
      : res.redirect("/");
  }

  const token = authHeader.slice("Bearer ".length).trim();
  try {
    req.user = await adminAuth.verifyIdToken(token);
    return next();
  } catch (err) {
    console.error("[Auth] Token verification failed:", err.message);
    return req.path.startsWith("/api/")
      ? res.status(401).json({ error: "Unauthorized: Invalid or expired token" })
      : res.redirect("/");
  }
}

module.exports = requireAuth;
