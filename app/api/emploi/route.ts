import { neon } from "@neondatabase/serverless";

export const dynamic = "force-dynamic";
const pageSize = 50;
const headers = { "Cache-Control": "no-store" };

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const page = Number(params.get("page") ?? 1);
  const offset = (page - 1) * pageSize;
  const query = (params.get("q") || "").trim();
  if (!Number.isSafeInteger(page) || page < 1 || !Number.isSafeInteger(offset)) {
    return Response.json({ error: "Numéro de page invalide" }, { status: 400, headers });
  }
  if (!process.env.DATABASE_URL) return Response.json({ error: "Base emploi indisponible" }, { status: 503, headers });

  try {
    const sql = neon(process.env.DATABASE_URL);
    const [batch] = await sql`
      WITH run AS (
        SELECT id, started_at, finished_at, items_collected, items_published
        FROM source_runs WHERE source_id = 'france-travail' AND status = 'completed'
        ORDER BY finished_at DESC LIMIT 1
      ), observed AS MATERIALIZED (
        SELECT s.external_id, s.source_url, o.title_original, o.location_label_original,
          o.employer_name_original, o.contract_type_original, o.publication_date, o.salary_original
        FROM run
        JOIN job_offer_sources s ON s.source_id = 'france-travail'
          AND s.last_seen_at BETWEEN run.started_at AND run.finished_at
        JOIN job_offers o ON o.id = s.job_offer_id
      ), matches AS (
        SELECT * FROM observed WHERE ${query}::text = '' OR
          strpos(lower(concat_ws(' ', title_original, location_label_original,
            employer_name_original, contract_type_original, external_id)), lower(${query}::text)) > 0
      ), page_rows AS (
        SELECT * FROM matches ORDER BY publication_date DESC NULLS LAST, external_id
        LIMIT ${pageSize} OFFSET ${offset}
      )
      SELECT run.*, (SELECT count(*)::int FROM observed) AS stored,
        (SELECT count(*)::int FROM matches) AS matched,
        (SELECT status FROM source_runs WHERE source_id = 'france-travail' ORDER BY finished_at DESC LIMIT 1) AS last_status,
        COALESCE((SELECT jsonb_agg(to_jsonb(p) ORDER BY publication_date DESC NULLS LAST, external_id)
                  FROM page_rows p), '[]'::jsonb) AS offers
      FROM run`;
    if (!batch || Number(batch.stored) !== Number(batch.items_collected)) {
      return Response.json({ error: "Le dernier lot complet est temporairement indisponible." }, { status: 503, headers });
    }
    if (params.get("lot") && params.get("lot") !== batch.id) {
      return Response.json({ error: "Une nouvelle collecte est disponible." }, { status: 409, headers });
    }
    return Response.json({
      lot: batch.id, checkedAt: new Date(batch.finished_at).toISOString(),
      collected: Number(batch.stored), total: Number(batch.matched), page, pageSize,
      territorial: Number(batch.items_collected) === Number(batch.items_published),
      lastAttemptFailed: batch.last_status !== "completed", offers: batch.offers,
    }, { headers });
  } catch {
    return Response.json({ error: "La lecture des offres est temporairement indisponible." }, { status: 503, headers });
  }
}
