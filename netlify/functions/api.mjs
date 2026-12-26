import { getStore } from "@netlify/blobs";
import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

export const config = { path: "/api/*" };

const PRICES = Object.fromEntries([
  ...[[115,79],[240,158],[355,235],[480,320],[610,395],[725,480],[1090,710],[1240,800],[1635,1000],[2090,1358],[2530,1600],[3090,2100],[5060,3240]].map(([n,p]) => [n + " Diamond", p]),
  ["Weekly Membership",150],["Monthly Membership",750],["Glory Bot (4টি)",170],["Glory Bot (8টি)",340]]);

const reply = (body, status = 200) => Response.json(body, { status });
const fail = (error, status = 400) => reply({ error }, status);
const hash = (p, salt) => scryptSync(p, salt, 32).toString("hex");

export default async (req) => {
  if (req.method !== "POST") return fail("ভুল অনুরোধ।", 405);
  let d;
  try { d = await req.json(); } catch { return fail("ভুল অনুরোধ।"); }
  const path = new URL(req.url).pathname.slice(5);
  const db = getStore({ name: "shop", consistency: "strong" });
  const g = (k) => String(d?.[k] ?? "").trim().slice(0, 40);

  if (path === "register" || path === "login") {
    const name = g("user").toLowerCase(), pass = String(d?.pass ?? "");
    if (!/^[a-z0-9_]{3,20}$/.test(name) || pass.length < 6 || pass.length > 100)
      return fail("ইউজার নেম ৩-২০ অক্ষর (ইংরেজি), পাসওয়ার্ড কমপক্ষে ৬ অক্ষর দিন।");
    if (path === "register") {
      const salt = randomBytes(16).toString("hex");
      const { modified } = await db.setJSON("user/" + name, { salt, hash: hash(pass, salt) }, { onlyIfNew: true });
      if (!modified) return fail("এই ইউজার নেম আগেই নেওয়া হয়েছে।");
    } else {
      const u = await db.get("user/" + name, { type: "json" });
      if (!u || !timingSafeEqual(Buffer.from(u.hash), Buffer.from(hash(pass, u.salt))))
        return fail("ইউজার নেম বা পাসওয়ার্ড ভুল।", 401);
    }
    const token = randomBytes(32).toString("hex");
    await db.setJSON("session/" + token, { name });
    return reply({ token, user: name });
  }

  if (path === "orders") {
    const key = process.env.ADMIN_KEY;
    if (!key || key.length < 12 || d?.key !== key) return fail("Admin পাসওয়ার্ড ভুল।", 401);
    const { blobs } = await db.list({ prefix: "order/" });
    const latest = blobs.map((b) => b.key).sort().reverse().slice(0, 100);
    return reply(await Promise.all(latest.map((k) => db.get(k, { type: "json" }))));
  }

  const token = req.headers.get("x-token") || "";
  const s = /^[a-f0-9]{64}$/.test(token) && await db.get("session/" + token, { type: "json" });
  if (!s) return fail("আবার লগইন করুন।", 401);
  if (path === "logout") { await db.delete("session/" + token); return reply({}); }
  if (path !== "order") return fail("পাওয়া যায়নি।", 404);

  const pkg = g("package"), trx = g("trxID").toUpperCase();
  if (!Object.hasOwn(PRICES, pkg) || !/^\d{6,15}$/.test(g("playerUID")) || !["Nagad","Rocket"].includes(g("payment")) || !g("sender") || !trx)
    return fail("তথ্যগুলো ঠিকভাবে পূরণ করুন।");
  const id = "order/" + Date.now() + "-" + randomBytes(4).toString("hex");
  const { modified } = await db.setJSON("trx/" + trx, { id }, { onlyIfNew: true });
  if (!modified) return fail("এই TrxID দিয়ে আগেই অর্ডার করা হয়েছে।");
  await db.setJSON(id, {
    time: new Date().toLocaleString("en-GB", { timeZone: "Asia/Dhaka", hour12: true }),
    user: s.name, package: pkg, price: PRICES[pkg], uid: g("playerUID"), guild: g("guildUID"),
    payment: g("payment"), sender: g("sender"), trx });
  return reply({});
};
