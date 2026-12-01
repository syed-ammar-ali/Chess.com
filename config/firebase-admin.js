const { initializeApp, getApps, cert } = require("firebase-admin/app");
const { getAuth } = require("firebase-admin/auth");
const { getFirestore, Timestamp, FieldValue } = require("firebase-admin/firestore");
const fs = require("fs");
const path = require("path");
require("dotenv").config();

const projectRoot = path.resolve(__dirname, "..");

function resolveServiceAccountPath() {
  const configured = process.env.FIREBASE_SERVICE_ACCOUNT_PATH;
  if (configured) {
    const abs = path.isAbsolute(configured)
      ? configured
      : path.resolve(projectRoot, configured);
    if (fs.existsSync(abs)) return abs;
  }

  // Fallback: auto-detect any Firebase Admin SDK JSON dropped in project root
  const match = fs
    .readdirSync(projectRoot)
    .find((f) => f.includes("firebase-adminsdk") && f.endsWith(".json"));
  return match ? path.join(projectRoot, match) : null;
}

function loadServiceAccountFromEnv() {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!raw) return null;
  try {
    const trimmed = raw.trim();
    const jsonStr = trimmed.startsWith("{")
      ? trimmed
      : Buffer.from(trimmed, "base64").toString("utf8");
    return JSON.parse(jsonStr);
  } catch (err) {
    console.warn("[Firebase Admin] Failed to parse FIREBASE_SERVICE_ACCOUNT_JSON:", err.message);
    return null;
  }
}

let hasServiceAccount = false;

if (!getApps().length) {
  const envAccount = loadServiceAccountFromEnv();
  const keyPath = envAccount ? null : resolveServiceAccountPath();
  if (envAccount) {
    initializeApp({
      credential: cert(envAccount),
      projectId: process.env.FIREBASE_PROJECT_ID || envAccount.project_id,
    });
    hasServiceAccount = true;
    console.log("[Firebase Admin] Initialized from FIREBASE_SERVICE_ACCOUNT_JSON env var.");
  } else if (keyPath) {
    const serviceAccount = require(keyPath);
    initializeApp({
      credential: cert(serviceAccount),
      projectId: process.env.FIREBASE_PROJECT_ID || serviceAccount.project_id,
    });
    hasServiceAccount = true;
    console.log(`[Firebase Admin] Initialized with service account: ${path.basename(keyPath)}`);
  } else {
    initializeApp({
      projectId: process.env.FIREBASE_PROJECT_ID,
    });
    console.warn(
      "[Firebase Admin] Service account JSON not found. Token verification works, but server-side Firestore writes require firebase-service-account.json."
    );
  }
}

module.exports = {
  adminAuth: getAuth(),
  db: getFirestore(),
  Timestamp,
  FieldValue,
  hasServiceAccount,
};
