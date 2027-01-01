/**
 * Agrega a .env.local las claves de las notificaciones que falten.
 * No muestra los valores. Después hay que copiarlas a Vercel.
 *   node scripts/push-keys.mjs
 */
import { randomBytes } from "node:crypto";
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { generateVAPIDKeys } from "web-push";

const FILE = ".env.local";
const current = existsSync(FILE) ? readFileSync(FILE, "utf8") : "";
const has = (name) => new RegExp(`^${name}=.+`, "m").test(current);

const lines = [];
if (has("VAPID_PUBLIC_KEY") !== has("VAPID_PRIVATE_KEY")) {
  console.error("Está una sola de las dos claves VAPID en .env.local: van de a pares. Borrala y volvé a correr esto.");
  process.exit(1);
}
if (!has("VAPID_PUBLIC_KEY")) {
  const keys = generateVAPIDKeys();
  lines.push(`VAPID_PUBLIC_KEY=${keys.publicKey}`, `VAPID_PRIVATE_KEY=${keys.privateKey}`);
}
if (!has("CRON_SECRET")) lines.push(`CRON_SECRET=${randomBytes(32).toString("hex")}`);

if (lines.length > 0) {
  appendFileSync(FILE, `${current && !current.endsWith("\n") ? "\n" : ""}\n# Notificaciones (scripts/push-keys.mjs)\n${lines.join("\n")}\n`);
}
console.log(lines.length ? `Agregadas: ${lines.map((l) => l.split("=")[0]).join(", ")}` : "Ya estaban todas.");
