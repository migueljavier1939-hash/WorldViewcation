interface Env {
  DB: D1Database;
  APPS_SCRIPT_SECRET: string; // reused here as the salt for hashing voters
}

const MAX_VOTES_PER_HOUR = 30;

async function voterId(request: Request, salt: string) {
  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown";
  const ua = request.headers.get("User-Agent") ?? "";
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${ip}|${ua}|${salt}`));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function currentCount(env: Env, id: number) {
  const row = await env.DB
    .prepare("SELECT helpful_count FROM feedback WHERE id = ?1")
    .bind(id)
    .first<{ helpful_count: number }>();
  return row?.helpful_count ?? 0;
}

async function published(env: Env, id: number) {
  const row = await env.DB
    .prepare("SELECT id FROM feedback WHERE id = ?1 AND approved = 1")
    .bind(id)
    .first();
  return !!row;
}

export const onRequestPost: PagesFunction<Env> = async ({ request, env, params }) => {
  const id = Number(String(params.id));
  if (!Number.isInteger(id)) return Response.json({ error: "Bad id." }, { status: 400 });
  if (!(await published(env, id))) return Response.json({ error: "Not found." }, { status: 404 });

  const voter = await voterId(request, env.APPS_SCRIPT_SECRET);

  const recent = await env.DB
    .prepare("SELECT COUNT(*) AS n FROM feedback_votes WHERE voter = ?1 AND created_at >= datetime('now', '-1 hour')")
    .bind(voter)
    .first<{ n: number }>();
  if ((recent?.n ?? 0) >= MAX_VOTES_PER_HOUR) {
    return Response.json({ error: "Too many requests. Please try again later." }, { status: 429 });
  }

  const ins = await env.DB
    .prepare("INSERT OR IGNORE INTO feedback_votes (feedback_id, voter) VALUES (?1, ?2)")
    .bind(id, voter)
    .run();
  if (ins.meta.changes > 0) {
    await env.DB.prepare("UPDATE feedback SET helpful_count = helpful_count + 1 WHERE id = ?1").bind(id).run();
  }
  return Response.json({ count: await currentCount(env, id) });
};

export const onRequestDelete: PagesFunction<Env> = async ({ request, env, params }) => {
  const id = Number(String(params.id));
  if (!Number.isInteger(id)) return Response.json({ error: "Bad id." }, { status: 400 });
  if (!(await published(env, id))) return Response.json({ error: "Not found." }, { status: 404 });

  const voter = await voterId(request, env.APPS_SCRIPT_SECRET);
  const del = await env.DB
    .prepare("DELETE FROM feedback_votes WHERE feedback_id = ?1 AND voter = ?2")
    .bind(id, voter)
    .run();
  if (del.meta.changes > 0) {
    await env.DB
      .prepare("UPDATE feedback SET helpful_count = MAX(helpful_count - 1, 0) WHERE id = ?1")
      .bind(id)
      .run();
  }
  return Response.json({ count: await currentCount(env, id) });
};