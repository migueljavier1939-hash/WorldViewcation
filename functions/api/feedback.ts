interface Env {
  DB: D1Database;
}

export const onRequestGet: PagesFunction<Env> = async ({ env }) => {
  // Only published feedback is ever returned, and only the fields the page shows
  const { results } = await env.DB
    .prepare(
      `SELECT id, guest, rating, comment, screenshot_url, helpful_count, date(created_at, '+8 hours') AS date
       FROM feedback
       WHERE approved = 1
       ORDER BY id DESC`
    )
    .all();

  return Response.json(results, {
    headers: { "Cache-Control": "public, max-age=30" },
  });
};