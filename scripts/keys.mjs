// Makes the secrets a real server needs. Run once:  node scripts/keys.mjs you@example.com > .env      git ignores .env. Changing the keys later cancels every saved warning.
import { generateKeyPairSync } from "node:crypto";
const who = process.argv[2]; if (!who?.includes("@")) { console.error("usage: node scripts/keys.mjs CONTACT_EMAIL > .env"); process.exit(1); }
const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" }), k = publicKey.export({ format: "jwk" });
const pub = Buffer.concat([Buffer.from([4]), Buffer.from(k.x, "base64url"), Buffer.from(k.y, "base64url")]).toString("base64url");
console.log(`VAPID_PUBLIC=${pub}\nVAPID_CONTACT=mailto:${who}\nVAPID_KEY="${privateKey.export({ type: "pkcs8", format: "pem" }).trim().replaceAll("\n", "\\n")}"`);
