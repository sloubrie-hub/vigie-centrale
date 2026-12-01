import { neon } from "@neondatabase/serverless";
import { getRoadArea, type RoadPolygon } from "../../../lib/employment-geography.ts";
import { normalizedTerms, origin, parseEmploymentSearch } from "../../../lib/employment-search.ts";

export const dynamic = "force-dynamic";
const pageSize = 50;
const headers = { "Cache-Control": "no-store" };
const error = (message: string, status: number) => Response.json({ error: message }, { status, headers });
const accents = "\u0300\u0301\u0302\u0303\u0308\u030a\u0327";
// Structured France Travail amounts start with a period and the lower bound. Keep other wording visible as supplied.
const lowerAmount = "^(?:horaire|mensuel|annuel)[[:space:]]+(?:(?:brut|de|entre|à partir de)[[:space:]]+)*([0-9]{1,3}(?:[[:space:]\u202f\u00a0][0-9]{3})+|[0-9]+)([.,][0-9]{1,2})?[[:space:]]*(?:euros?|eur|€|à[[:space:]]|et[[:space:]]|-)";

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const page = Number(params.get("page") ?? 1);
  const offset = (page - 1) * pageSize;
  if (!Number.isSafeInteger(page) || page < 1 || !Number.isSafeInteger(offset)) return error("Numéro de page invalide", 400);
  const f = parseEmploymentSearch(params);
  if (!f) return error("Critère de recherche invalide", 400);
  if (!process.env.DATABASE_URL) return error("Base emploi indisponible", 503);

  const byRoad = f.zone.startsWith("road") || f.zone === "outside30";
  let area: RoadPolygon[] = [];
  if (byRoad) {
    try { area = await getRoadArea(f.zone === "outside30" ? 30 : Number(f.zone.slice(4))); }
    catch { return error("La zone routière IGN est temporairement indisponible. Réessaie ou choisis un autre critère de distance.", 503); }
  }
  const airLimit = f.zone.startsWith("air") ? Number(f.zone.slice(3)) : null;
  const minimum = f.minimum ? Number(f.minimum.replace(",", ".")) : null;
  try {
    const sql = neon(process.env.DATABASE_URL);
    const [batch] = await sql`
      WITH run AS (
        SELECT id, started_at, finished_at, items_collected, items_published
        FROM source_runs WHERE source_id = 'france-travail' AND status = 'completed'
        ORDER BY finished_at DESC LIMIT 1
      ), observed AS MATERIALIZED (
        SELECT s.external_id, s.source_url, o.title_original, o.location_label_original, o.postal_code,
          o.employer_name_original, o.contract_type_original, o.publication_date, o.salary_original,
          o.working_time_original, o.experience_original, o.rome_code_original, o.rome_title_original,
          o.latitude, o.longitude,
          coalesce(nullif(s.raw_payload->>'typeContrat',''), nullif(o.contract_type_original,''), 'unknown') AS contract,
          (s.raw_payload->>'alternance' = 'true' OR coalesce(s.raw_payload->>'natureContrat','') ~* 'apprentissage|professionnalisation') AS alternance,
          coalesce(nullif(s.raw_payload->>'secteurActiviteLibelle',''), '') AS sector,
          coalesce(substring(o.insee_code from '^[0-9]{2}'), substring(o.postal_code from '^[0-9]{2}'),
            substring(o.location_label_original from '^([0-9]{2})[[:space:]]*-'), 'unknown') AS department,
          CASE WHEN o.working_time_original ~* 'partiel|non complet|incomplet' THEN 'part'
               WHEN o.working_time_original ~* 'plein|temps complet' THEN 'full' ELSE 'unknown' END AS hours,
          CASE WHEN s.raw_payload->>'experienceExige' IN ('D','E','S') THEN s.raw_payload->>'experienceExige'
               WHEN o.experience_original ~* 'débutant accepté' THEN 'D' ELSE 'unknown' END AS experience,
          coalesce(o.salary_original ~* '[0-9][0-9[:space:]\u202f\u00a0.,]*[[:space:]]*(eur|€)', false) AS salary_shown,
          CASE WHEN o.salary_original ~* '^horaire' THEN 'hour' WHEN o.salary_original ~* '^mensuel' THEN 'month'
               WHEN o.salary_original ~* '^annuel' THEN 'year' END AS salary_period,
          CASE WHEN ${minimum}::numeric IS NOT NULL THEN regexp_match(o.salary_original, ${lowerAmount}, 'i') END AS amounts,
          CASE WHEN o.latitude IS NOT NULL AND o.longitude IS NOT NULL AND (o.latitude <> 0 OR o.longitude <> 0)
               THEN 12742.0 * asin(sqrt(least(1.0, power(sin(radians(o.latitude - ${origin.latitude}) / 2), 2)
                 + cos(radians(${origin.latitude})) * cos(radians(o.latitude)) * power(sin(radians(o.longitude - ${origin.longitude}) / 2), 2))))
               END AS air_km
        FROM run
        JOIN job_offer_sources s ON s.source_id = 'france-travail' AND s.last_seen_at BETWEEN run.started_at AND run.finished_at
        JOIN job_offers o ON o.id = s.job_offer_id
      ), road_area AS MATERIALIZED (
        SELECT (p->>'boundary')::polygon AS boundary,
          ARRAY(SELECT h::polygon FROM jsonb_array_elements_text(p->'holes') h) AS holes
        FROM jsonb_array_elements(${JSON.stringify(area)}::jsonb) p
      ), matches AS MATERIALIZED (
        SELECT o.* FROM observed o WHERE
          NOT EXISTS (SELECT FROM unnest(${normalizedTerms(f.q)}::text[]) word WHERE strpos(
            translate(replace(lower(normalize(concat_ws(' ', title_original, rome_title_original, rome_code_original,
              employer_name_original, location_label_original, postal_code, contract, contract_type_original, sector, external_id), NFD)), 'œ', 'oe'), ${accents}, ''), word) = 0)
          AND NOT EXISTS (SELECT FROM unnest(${normalizedTerms(f.place)}::text[]) word WHERE strpos(
            translate(replace(lower(normalize(concat_ws(' ', location_label_original, postal_code), NFD)), 'œ', 'oe'), ${accents}, ''), word) = 0)
          AND (${f.department} = '' OR department = ${f.department})
          AND (${f.contract} = '' OR contract = ${f.contract} OR (${f.contract} = 'alternance' AND alternance))
          AND (${f.hours} = '' OR hours = ${f.hours}) AND (${f.experience} = '' OR experience = ${f.experience})
          AND (${f.sector} = '' OR sector = ${f.sector} OR (${f.sector} = 'unknown' AND sector = ''))
          AND (${f.days || null}::integer IS NULL OR publication_date BETWEEN now() - make_interval(hours => ${Number(f.days) * 24}) AND now())
          AND (${f.salary} = '' OR (${f.salary} = 'shown' AND salary_shown) OR (${f.salary} = 'unknown' AND NOT salary_shown)
            OR (salary_shown AND salary_period = ${f.salary}))
          AND (${minimum}::numeric IS NULL OR replace(regexp_replace(amounts[1] || coalesce(amounts[2], ''), '[[:space:]\u202f\u00a0]', '', 'g'), ',', '.')::numeric >= ${minimum}::numeric)
          AND (${f.zone} <> 'unknown' OR air_km IS NULL) AND (${airLimit}::float8 IS NULL OR air_km <= ${airLimit}::float8)
          AND (NOT ${byRoad}::boolean OR (air_km IS NOT NULL AND (${f.zone} <> 'outside30') = EXISTS (
            SELECT FROM road_area r WHERE r.boundary @> point(longitude, latitude)
            AND NOT EXISTS (SELECT FROM unnest(r.holes) hole WHERE hole @> point(longitude, latitude)))))
      ), page_rows AS (
        SELECT external_id, source_url, title_original, location_label_original, employer_name_original, contract_type_original,
          publication_date, salary_original, working_time_original, experience_original, sector, latitude, longitude, air_km,
          CASE WHEN ${f.sort} = 'near' THEN air_km END AS sort_distance
        FROM matches ORDER BY sort_distance NULLS LAST, publication_date DESC NULLS LAST, external_id LIMIT ${pageSize} OFFSET ${offset}
      )
      SELECT run.*, (SELECT count(*)::int FROM observed) AS stored, (SELECT count(*)::int FROM matches) AS matched,
        (SELECT count(air_km)::int FROM observed) AS located,
        (SELECT array_agg(DISTINCT contract ORDER BY contract) FROM observed) AS contracts,
        (SELECT array_agg(DISTINCT department ORDER BY department) FROM observed) AS departments,
        (SELECT array_agg(DISTINCT sector ORDER BY sector) FROM observed WHERE sector <> '') AS sectors,
        (SELECT status FROM source_runs WHERE source_id = 'france-travail' ORDER BY finished_at DESC LIMIT 1) AS last_status,
        coalesce((SELECT jsonb_agg(to_jsonb(p) - 'sort_distance' ORDER BY sort_distance NULLS LAST, publication_date DESC NULLS LAST, external_id)
                  FROM page_rows p), '[]'::jsonb) AS offers FROM run`;
    if (!batch || Number(batch.stored) !== Number(batch.items_collected)) return error("Le dernier lot complet est temporairement indisponible.", 503);
    if (params.get("lot") && params.get("lot") !== batch.id) return error("Une nouvelle collecte est disponible.", 409);
    return Response.json({ lot: batch.id, checkedAt: new Date(batch.finished_at).toISOString(),
      collected: Number(batch.stored), total: Number(batch.matched), page, pageSize, located: Number(batch.located),
      facets: { contracts: batch.contracts ?? [], departments: batch.departments ?? [], sectors: batch.sectors ?? [] },
      territorial: Number(batch.items_collected) === Number(batch.items_published),
      lastAttemptFailed: batch.last_status !== "completed", offers: batch.offers }, { headers });
  } catch {
    return error("La lecture des offres est temporairement indisponible.", 503);
  }
}
