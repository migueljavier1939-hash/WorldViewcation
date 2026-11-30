interface Env {
  DB: D1Database;
  APPS_SCRIPT_URL: string;
  APPS_SCRIPT_SECRET: string;
}

const MAX_PER_HOUR = 5;
const RESERVED = new Set(["name", "email", "phone", "destination", "travelDate", "website"]);

const clean = (v: unknown, max: number) =>
  typeof v === "string"
    ? v.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").trim().slice(0, max)
    : "";

async function hashIp(ip: string, salt: string) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(ip + salt));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function notify(env: Env, id: number, payload: Record<string, unknown>) {
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 20000);
    const res = await fetch(env.APPS_SCRIPT_URL, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ secret: env.APPS_SCRIPT_SECRET, ...payload }),
      redirect: "follow",
      signal: ctrl.signal,
    });
    clearTimeout(timer);
    const data = (await res.json()) as { ok?: boolean };
    if (data.ok) {
      await env.DB.prepare("UPDATE bookings SET notified = 1 WHERE id = ?1").bind(id).run();
    }
  } catch {
    // The booking is already saved; notified stays 0 so it can be spotted and followed up
  }
}

export const onRequestPost: PagesFunction<Env> = async ({ request, env, waitUntil }) => {
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid request." }, { status: 400 });
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return Response.json({ error: "Invalid request." }, { status: 400 });
  }

  // Hidden "website" field: real visitors leave it empty, bots fill it in
  if (clean(body.website, 200)) return Response.json({ ok: true }, { status: 201 });

  const name = clean(body.name, 100);
  const email = clean(body.email, 254).toLowerCase();
  const phone = clean(body.phone, 40);
  const destination = clean(body.destination, 120);
  const travelDate = clean(body.travelDate, 40);

  if (name.length < 2) return Response.json({ error: "Please enter your name." }, { status: 400 });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return Response.json({ error: "Please enter a valid email address." }, { status: 400 });
  }

  // Every other field from the form is kept as-is
  const details: Record<string, string> = {};
  let count = 0;
  for (const [k, v] of Object.entries(body)) {
    if (RESERVED.has(k) || count >= 20 || !/^[\w \-]{1,40}$/.test(k)) continue;
    const val =
      typeof v === "string" ? clean(v, 2000) : typeof v === "number" || typeof v === "boolean" ? String(v) : "";
    if (val) {
      details[k] = val;
      count++;
    }
  }

  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown";
  const ipHash = await hashIp(ip, env.APPS_SCRIPT_SECRET);

  const recent = await env.DB
    .prepare("SELECT COUNT(*) AS n FROM bookings WHERE ip_hash = ?1 AND created_at >= datetime('now', '-1 hour')")
    .bind(ipHash)
    .first<{ n: number }>();
  if ((recent?.n ?? 0) >= MAX_PER_HOUR) {
    return Response.json({ error: "Too many requests. Please try again later." }, { status: 429 });
  }

  const row = await env.DB
    .prepare(
      `INSERT INTO bookings (name, email, phone, destination, travel_date, details, ip_hash)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7) RETURNING id`
    )
    .bind(name, email, phone, destination, travelDate, JSON.stringify(details), ipHash)
    .first<{ id: number }>();

  waitUntil(notify(env, row!.id, { id: row!.id, name, email, phone, destination, travelDate, details }));
  return Response.json({ ok: true }, { status: 201 });
};