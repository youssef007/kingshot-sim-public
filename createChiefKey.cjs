/**
 * createChiefKey.js
 *
 * Usage:
 *   # Using GOOGLE_APPLICATION_CREDENTIALS env var (recommended)
 *   node createChiefKey.js --allianceId=CHIEF_UID
 *
 *   # Or provide path to service account JSON
 *   node createChiefKey.js --serviceAccount=./serviceAccount.json --allianceId=CHIEF_UID --ttlDays=30
 *
 * Options:
 *   --allianceId    REQUIRED: the alliance owner id (the UID to attach this chief key to)
 *   --role          optional, default "chief" (could be "chief" or "leader" etc.)
 *   --length        optional key length (default 12)
 *   --ttlDays       optional expiration in days (default none)
 *
 * Output: prints generated key and saved doc id.
 */

const admin = require("firebase-admin");
const crypto = require("crypto");
const { argv } = require("process");

function parseArgs() {
  const args = {};
  for (const arg of argv.slice(2)) {
    const [k, v] = arg.split("=");
    const key = k.replace(/^--/, "");
    args[key] = v === undefined ? true : v;
  }
  return args;
}

function genKey(len = 12) {
  // generate URL-safe alphanumeric key
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789"; // avoid ambiguous chars
  const bytes = crypto.randomBytes(len * 2);
  let out = "";
  for (let i = 0; out.length < len && i < bytes.length; i++) {
    const idx = bytes[i] % alphabet.length;
    out += alphabet[idx];
  }
  if (out.length < len) return genKey(len); // fallback (very unlikely)
  return out;
}

async function main() {
  const args = parseArgs();
  const allianceId = args.allianceId;
  if (!allianceId) {
    console.error("ERROR: --allianceId is required. Example: --allianceId=CHIEF_UID");
    process.exit(1);
  }

  // init admin
  if (args.serviceAccount) {
    try {
      const svc = require(require("path").resolve(args.serviceAccount));
      admin.initializeApp({ credential: admin.credential.cert(svc) });
    } catch (e) {
      console.error("Failed to load serviceAccount file:", e.message);
      process.exit(1);
    }
  } else {
    // expects GOOGLE_APPLICATION_CREDENTIALS env var to be set when running
    try {
      admin.initializeApp();
    } catch (e) {
      console.error("Failed to initialize firebase-admin. If you haven't set GOOGLE_APPLICATION_CREDENTIALS, pass --serviceAccount=path or set env var.");
      console.error(e.message);
      process.exit(1);
    }
  }

  const db = admin.firestore();

  const length = parseInt(args.length || "12", 10);
  const key = genKey(length);
  const role = args.role || "chief";
  const ttlDays = args.ttlDays ? parseInt(args.ttlDays, 10) : null;

  const now = admin.firestore.FieldValue.serverTimestamp
    ? admin.firestore.FieldValue.serverTimestamp()
    : new Date();

  let expiresAt = null;
  if (ttlDays && !isNaN(ttlDays) && ttlDays > 0) {
    const expDate = new Date();
    expDate.setUTCDate(expDate.getUTCDate() + ttlDays);
    // Firestore server timestamp can't be used to compute expiry here client-side,
    // so store a JS Date (Firestore will accept it).
    expiresAt = expDate;
  }

  // Document id = key (so later queries by id are easy), but you could also push a random id
  const docRef = db.collection("chiefKeys").doc(key);

  const payload = {
    key, // duplicate for convenience
    allianceId,
    role,
    used: false,
    usedBy: null,
    createdAt: admin.firestore.FieldValue.serverTimestamp ? admin.firestore.FieldValue.serverTimestamp() : now,
  };
  if (expiresAt) payload.expiresAt = expiresAt;

  try {
    await docRef.set(payload);
    console.log("✅ Chief key created!");
    console.log("Key (share this to the chief):", key);
    console.log("Doc path: chiefKeys/" + key);
    if (expiresAt) console.log("Expires at (client-side Date):", expiresAt.toISOString());
    process.exit(0);
  } catch (err) {
    console.error("Failed to write chief key:", err);
    process.exit(1);
  }
}

main();
