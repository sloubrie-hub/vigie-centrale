import { compareEmploymentSkills } from "../../../lib/employment-skills.ts";
import { communeReference } from "../../../lib/employment-communes.ts";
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
  const stats = params.get("view") === "stats";
  const months = Number(params.get("months") ?? 6);
  if (stats && ![3, 6, 12].includes(months)) return error("Période statistique invalide", 400);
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
      ), bounds AS MATERIALIZED (
        SELECT run.*, (finished_at AT TIME ZONE 'Europe/Paris')::date AS end_day,
          timestamp '2026-12-01 17:21:00' AT TIME ZONE 'Europe/Paris' AS history_start,
          date_trunc('month', finished_at AT TIME ZONE 'Europe/Paris')::date AS end_month
        FROM run
      ), reference AS MATERIALIZED (
        SELECT ${communeReference}::jsonb AS book
      ), incoming AS (
        SELECT s.external_id, s.source_url, s.last_seen_at BETWEEN run.started_at AND run.finished_at AS in_lot, o.title_original, o.location_label_original, o.insee_code, o.postal_code,
          o.employer_name_original, o.contract_type_original, o.publication_date, o.salary_original, o.working_time_original,
          o.experience_original, o.rome_code_original, o.rome_title_original,
          s.raw_payload->>'typeContrat' AS contract_code, s.raw_payload->>'alternance' AS work_study,
          s.raw_payload->>'natureContrat' AS contract_nature, s.raw_payload->>'secteurActiviteLibelle' AS sector_label,
          s.raw_payload->>'experienceExige' AS experience_code,
          coalesce(substring(o.insee_code from '^[0-9]{2}'), substring(o.postal_code from '^[0-9]{2}'),
            substring(o.location_label_original from '^([0-9]{2})[[:space:]]*-'), 'unknown') AS department,
          regexp_replace(coalesce(o.location_label_original, ''), '^[[:space:]]*[0-9]{2}[[:space:]]*-[[:space:]]*', '') AS place_name,
          CASE WHEN o.latitude IS NOT NULL AND o.longitude IS NOT NULL AND (o.latitude <> 0 OR o.longitude <> 0)
               THEN o.latitude
               WHEN (s.raw_payload #>> '{lieuTravail,latitude}') ~ '^-?[0-9]{1,3}([.][0-9]{1,18})?$' THEN (s.raw_payload #>> '{lieuTravail,latitude}')::float8 END AS stored_lat,
          CASE WHEN o.latitude IS NOT NULL AND o.longitude IS NOT NULL AND (o.latitude <> 0 OR o.longitude <> 0)
               THEN o.longitude
               WHEN (s.raw_payload #>> '{lieuTravail,longitude}') ~ '^-?[0-9]{1,3}([.][0-9]{1,18})?$' THEN (s.raw_payload #>> '{lieuTravail,longitude}')::float8 END AS stored_lon
        FROM bounds run JOIN job_offer_sources s ON s.source_id = 'france-travail'
          AND s.last_seen_at >= CASE WHEN ${stats} THEN least(run.history_start, run.started_at) ELSE run.started_at END
          AND s.last_seen_at <= run.finished_at
        JOIN job_offers o ON o.id = s.job_offer_id
        WHERE NOT ${stats} OR s.last_seen_at >= run.started_at OR
          (o.publication_date >= ((run.history_start AT TIME ZONE 'Europe/Paris')::date::timestamp AT TIME ZONE 'Europe/Paris')
            AND o.publication_date >= ((run.end_month - make_interval(months => greatest(${months}, 3) - 1)) AT TIME ZONE 'Europe/Paris'))
      ), identified AS MATERIALIZED (
        SELECT i.*, (stored_lat BETWEEN -90 AND 90 AND stored_lon BETWEEN -180 AND 180
          AND (stored_lat <> 0 OR stored_lon <> 0)) AS has_point, book->'points'->coalesce(
          CASE WHEN (book->'points') ? i.insee_code THEN i.insee_code END,
          book->'aliases'->>(department || ':' || regexp_replace(translate(replace(lower(normalize(place_name, NFD)), 'œ', 'oe'), ${accents}, ''), '[^a-z0-9]', '', 'g')),
          CASE WHEN trim(place_name) = '' OR trim(place_name) = i.postal_code THEN book->'aliases'->>('cp:' || i.postal_code) END
        ) AS commune
        FROM incoming i CROSS JOIN reference
      ), positions AS (
        SELECT i.*, CASE WHEN has_point THEN stored_lat ELSE (commune->>'lat')::float8 END AS search_lat,
          CASE WHEN has_point THEN stored_lon ELSE (commune->>'lon')::float8 END AS search_lon,
          CASE WHEN has_point THEN 'ft' WHEN commune IS NOT NULL THEN 'mairie' END AS distance_basis
        FROM identified i
      ), observed AS MATERIALIZED (
        SELECT o.external_id, o.source_url, o.in_lot, o.title_original, o.location_label_original,
          coalesce(nullif(o.postal_code,''), o.commune->>'post') AS postal_code,
          o.employer_name_original, o.contract_type_original, o.publication_date, o.salary_original,
          o.working_time_original, o.experience_original, o.rome_code_original, o.rome_title_original,
          o.search_lat AS latitude, o.search_lon AS longitude, o.distance_basis,
          o.commune->>'name' AS reference_commune, o.department,
          coalesce(nullif(o.contract_code,''), nullif(o.contract_type_original,''), 'unknown') AS contract,
          (o.work_study = 'true' OR coalesce(o.contract_nature,'') ~* 'apprentissage|professionnalisation') AS alternance,
          coalesce(nullif(o.sector_label,''), '') AS sector,
          CASE WHEN o.working_time_original ~* 'partiel|non complet|incomplet' THEN 'part'
               WHEN o.working_time_original ~* 'plein|temps complet' THEN 'full' ELSE 'unknown' END AS hours,
          CASE WHEN o.experience_code IN ('D','E','S') THEN o.experience_code
               WHEN o.experience_original ~* 'débutant accepté' THEN 'D' ELSE 'unknown' END AS experience,
          coalesce(o.salary_original ~* '[0-9][0-9[:space:]\u202f\u00a0.,]*[[:space:]]*(eur|€)', false) AS salary_shown,
          CASE WHEN o.salary_original ~* '^horaire' THEN 'hour' WHEN o.salary_original ~* '^mensuel' THEN 'month'
               WHEN o.salary_original ~* '^annuel' THEN 'year' END AS salary_period,
          CASE WHEN ${minimum}::numeric IS NOT NULL OR ${stats} THEN regexp_match(o.salary_original, ${lowerAmount}, 'i') END AS amounts,
          CASE WHEN search_lat IS NOT NULL THEN 12742.0 * asin(sqrt(least(1.0, power(sin(radians(search_lat - ${origin.latitude}) / 2), 2)
                 + cos(radians(${origin.latitude})) * cos(radians(search_lat)) * power(sin(radians(search_lon - ${origin.longitude}) / 2), 2))))
               END AS air_km
        FROM positions o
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
          AND (cardinality(${f.contracts}::text[]) = 0 OR contract = ANY(${f.contracts}::text[]) OR ('alternance' = ANY(${f.contracts}::text[]) AND alternance))
          AND (${f.rome} = '' OR rome_code_original = ${f.rome})
          AND (${f.hours} = '' OR hours = ${f.hours}) AND (cardinality(${f.experiences}::text[]) = 0 OR experience = ANY(${f.experiences}::text[]))
          AND (${f.sector} = '' OR sector = ${f.sector} OR (${f.sector} = 'unknown' AND sector = ''))

          AND (${f.salary} = '' OR (${f.salary} = 'shown' AND salary_shown) OR (${f.salary} = 'unknown' AND NOT salary_shown)
            OR (salary_shown AND salary_period = ${f.salary}))
          AND (${minimum}::numeric IS NULL OR (salary_original !~* '(^|[^[:alpha:]])net([^[:alpha:]]|$)' AND replace(regexp_replace(amounts[1] || coalesce(amounts[2], ''), '[[:space:]\u202f\u00a0]', '', 'g'), ',', '.')::numeric >= ${minimum}::numeric))
          AND (${f.zone} <> 'unknown' OR air_km IS NULL) AND (${airLimit}::float8 IS NULL OR air_km <= ${airLimit}::float8)
          AND (NOT ${byRoad}::boolean OR (air_km IS NOT NULL AND (${f.zone} <> 'outside30') = EXISTS (
            SELECT FROM road_area r WHERE r.boundary @> point(longitude, latitude)
            AND NOT EXISTS (SELECT FROM unnest(r.holes) hole WHERE hole @> point(longitude, latitude)))))
      ), current_matches AS MATERIALIZED (
        SELECT * FROM matches WHERE in_lot
          AND (${f.days || null}::integer IS NULL OR publication_date BETWEEN now() - make_interval(hours => ${Number(f.days) * 24}) AND now())
      ), historical AS MATERIALIZED (
        SELECT m.*, (publication_date AT TIME ZONE 'Europe/Paris')::date AS published_day
        FROM matches m CROSS JOIN bounds b WHERE ${stats}
          AND (publication_date AT TIME ZONE 'Europe/Paris')::date BETWEEN
            (b.history_start AT TIME ZONE 'Europe/Paris')::date AND b.end_day - 1
      ), stock_roles AS (
        SELECT rome_code_original AS code, coalesce(max(nullif(rome_title_original,'')), rome_code_original) AS label, count(*)::int AS count
        FROM current_matches WHERE ${stats} AND nullif(rome_code_original,'') IS NOT NULL
        GROUP BY rome_code_original ORDER BY count DESC, code LIMIT 10
      ), coverage AS (
        SELECT count(DISTINCT (r.finished_at AT TIME ZONE 'Europe/Paris')::date)::int AS checked_days
        FROM bounds b JOIN source_runs r ON r.source_id = 'france-travail' AND r.status = 'completed'
          AND r.items_collected = r.items_published AND r.finished_at >= b.history_start
          AND (r.finished_at AT TIME ZONE 'Europe/Paris')::date BETWEEN b.end_day - 56 AND b.end_day - 1
        WHERE ${stats}
      ), movements AS (
        SELECT h.rome_code_original AS code, coalesce(max(nullif(h.rome_title_original,'')), h.rome_code_original) AS label,
          count(*) FILTER (WHERE h.published_day >= b.end_day - 28)::int AS recent,
          count(*) FILTER (WHERE h.published_day < b.end_day - 28)::int AS previous
        FROM historical h CROSS JOIN bounds b CROSS JOIN coverage c
        WHERE c.checked_days = 56 AND h.published_day >= b.end_day - 56 AND nullif(h.rome_code_original,'') IS NOT NULL
        GROUP BY h.rome_code_original
        HAVING count(*) >= 5
      ), calendar AS (
        SELECT to_char(day, 'YYYY-MM') AS month, CASE
          WHEN (day + interval '1 month')::date <= (b.history_start AT TIME ZONE 'Europe/Paris')::date THEN NULL
          WHEN NOT EXISTS (
            SELECT FROM source_runs r WHERE r.source_id = 'france-travail' AND r.status = 'completed'
              AND r.items_collected = r.items_published AND r.finished_at >= b.history_start
              AND (r.finished_at AT TIME ZONE 'Europe/Paris')::date >= day::date
              AND (r.finished_at AT TIME ZONE 'Europe/Paris')::date < (day + interval '1 month')::date
              AND r.finished_at <= b.finished_at) THEN NULL
          ELSE (SELECT count(*)::int FROM historical WHERE published_day >= day::date AND published_day < (day + interval '1 month')::date)
          END AS count,
          (SELECT count(DISTINCT (r.finished_at AT TIME ZONE 'Europe/Paris')::date)::int FROM source_runs r
            WHERE r.source_id = 'france-travail' AND r.status = 'completed' AND r.items_collected = r.items_published
              AND r.finished_at >= b.history_start AND r.finished_at <= b.finished_at
              AND (r.finished_at AT TIME ZONE 'Europe/Paris')::date >= day::date
              AND (r.finished_at AT TIME ZONE 'Europe/Paris')::date < (day + interval '1 month')::date) AS checked_days
        FROM bounds b CROSS JOIN LATERAL generate_series(b.end_month - make_interval(months => ${months} - 1), b.end_month::timestamp, interval '1 month') AS cal(day)
        WHERE ${stats}
      ), salary_samples AS (
        SELECT salary_period AS unit,
          replace(regexp_replace(amounts[1] || coalesce(amounts[2], ''), '[[:space:]  ]', '', 'g'), ',', '.')::numeric AS amount
        FROM current_matches WHERE ${stats} AND salary_period IS NOT NULL AND amounts IS NOT NULL AND salary_original !~* '(^|[^[:alpha:]])net([^[:alpha:]]|$)'
      ), salaries AS (
        SELECT unit, count(*)::int AS count, percentile_cont(0.5) WITHIN GROUP (ORDER BY amount)::float8 AS median,
          CASE WHEN count(*) >= 10 THEN percentile_cont(0.25) WITHIN GROUP (ORDER BY amount)::float8 END AS p25,
          CASE WHEN count(*) >= 10 THEN percentile_cont(0.75) WITHIN GROUP (ORDER BY amount)::float8 END AS p75
        FROM salary_samples WHERE amount > 0 GROUP BY unit
      ), page_rows AS (
        SELECT external_id, source_url, title_original, location_label_original, employer_name_original, contract_type_original,
          publication_date, salary_original, working_time_original, experience_original, sector, latitude, longitude, air_km, distance_basis, reference_commune,
          CASE WHEN ${f.sort} = 'near' THEN air_km END AS sort_distance
        FROM current_matches WHERE NOT ${stats} ORDER BY sort_distance NULLS LAST, publication_date DESC NULLS LAST, external_id LIMIT ${pageSize} OFFSET ${offset}
      )
      SELECT run.*, CASE WHEN ${stats} THEN jsonb_build_object(
        'top', coalesce((SELECT jsonb_agg(to_jsonb(t) ORDER BY count DESC, code) FROM stock_roles t), '[]'::jsonb),
        'rises', coalesce((SELECT jsonb_agg(to_jsonb(t) ORDER BY recent - previous DESC, code) FROM (SELECT * FROM movements WHERE recent > previous ORDER BY recent - previous DESC, code LIMIT 10) t), '[]'::jsonb),
        'falls', coalesce((SELECT jsonb_agg(to_jsonb(t) ORDER BY recent - previous, code) FROM (SELECT * FROM movements WHERE recent < previous ORDER BY recent - previous, code LIMIT 10) t), '[]'::jsonb),
        'checkedDays', (SELECT checked_days FROM coverage),
        'monthly', coalesce((SELECT jsonb_agg(to_jsonb(t) ORDER BY month) FROM calendar t), '[]'::jsonb),
        'salaries', coalesce((SELECT jsonb_agg(to_jsonb(t) ORDER BY unit) FROM salaries t), '[]'::jsonb),
        'contractBreakdown', coalesce((SELECT jsonb_agg(to_jsonb(t) ORDER BY count DESC, label) FROM (SELECT contract AS label, count(*)::int AS count FROM current_matches GROUP BY contract) t), '[]'::jsonb),
        'comparableSalaries', coalesce((SELECT sum(count)::int FROM salaries), 0),
        'unknownRole', (SELECT count(*)::int FROM current_matches WHERE nullif(rome_code_original,'') IS NULL)
      ) END AS stats,
        CASE WHEN ${stats && !!f.rome} THEN coalesce((
          SELECT jsonb_agg(jsonb_build_object('id', m.external_id, 'competences', s.raw_payload->'competences',
            'softSkills', s.raw_payload->'qualitesProfessionnelles') ORDER BY m.external_id)
          FROM current_matches m JOIN job_offer_sources s ON s.source_id = 'france-travail' AND s.external_id = m.external_id
          WHERE jsonb_typeof(s.raw_payload->'competences') = 'array'
             OR jsonb_typeof(s.raw_payload->'qualitesProfessionnelles') = 'array'
        ), '[]'::jsonb) END AS competency_rows,
        (SELECT count(*)::int FROM observed WHERE in_lot) AS stored, (SELECT count(*)::int FROM current_matches) AS matched,
        (SELECT count(air_km)::int FROM observed WHERE in_lot) AS located,
        (SELECT count(*)::int FROM observed WHERE in_lot AND distance_basis = 'ft') AS source_located,
        coalesce((SELECT jsonb_agg(to_jsonb(t) ORDER BY label, code) FROM
          (SELECT rome_code_original AS code, coalesce(max(nullif(rome_title_original,'')), rome_code_original) AS label
           FROM observed WHERE in_lot AND rome_code_original ~ '^[A-Z][0-9]{4}$' GROUP BY rome_code_original) t), '[]'::jsonb) AS roles,
        (SELECT array_agg(DISTINCT contract ORDER BY contract) FROM observed WHERE in_lot) AS contracts,
        (SELECT array_agg(DISTINCT department ORDER BY department) FROM observed WHERE in_lot) AS departments,
        (SELECT array_agg(DISTINCT sector ORDER BY sector) FROM observed WHERE in_lot AND sector <> '') AS sectors,
        (SELECT status FROM source_runs WHERE source_id = 'france-travail' ORDER BY finished_at DESC LIMIT 1) AS last_status,
        coalesce((SELECT jsonb_agg(to_jsonb(p) - 'sort_distance' ORDER BY sort_distance NULLS LAST, publication_date DESC NULLS LAST, external_id)
                  FROM page_rows p), '[]'::jsonb) AS offers FROM run`;
    if (!batch || Number(batch.stored) !== Number(batch.items_collected)) return error("Le dernier lot complet est temporairement indisponible.", 503);
    if (params.get("lot") && params.get("lot") !== batch.id) return error("Une nouvelle collecte est disponible.", 409);
    if (stats) {
      let skills = null;
      let skillsReadFailed = false;
      if (f.rome) {
        try {
          skills = compareEmploymentSkills(f.rome, batch.competency_rows ?? [], Number(batch.matched));
        } catch {
          skillsReadFailed = true;
          console.warn("vigie:employment-rome-reference-unavailable");
        }
      }
      return Response.json({ skills, skillsReadFailed, lot: batch.id, checkedAt: new Date(batch.finished_at).toISOString(),
      total: Number(batch.matched), territorial: Number(batch.items_collected) === Number(batch.items_published),
      lastAttemptFailed: batch.last_status !== "completed", ...batch.stats }, { headers });
    }
    return Response.json({ lot: batch.id, checkedAt: new Date(batch.finished_at).toISOString(),
      collected: Number(batch.stored), total: Number(batch.matched), page, pageSize, located: Number(batch.located), sourceLocated: Number(batch.source_located),
      facets: { roles: batch.roles ?? [], contracts: batch.contracts ?? [], departments: batch.departments ?? [], sectors: batch.sectors ?? [] },
      territorial: Number(batch.items_collected) === Number(batch.items_published),
      lastAttemptFailed: batch.last_status !== "completed", offers: batch.offers }, { headers });
  } catch (cause) {
    // Log only a closed set of codes, never a connection string, query, filter or raw database message.
    const code = cause && typeof cause === "object" && "code" in cause ? cause.code : undefined;
    const diagnostic = code === "42P01" || code === "42703" ? "schema"
      : code === "28P01" || code === "28000" || code === "42501" ? "database-access"
      : code === "57014" ? "timeout" : "database-read";
    console.warn("vigie:employment-read", { diagnostic, view: stats ? "observatory" : "list" });
    if (process.env.VERCEL_ENV === "preview") {
      return Response.json({ error: "La lecture des offres est temporairement indisponible.", diagnostic }, { status: 503, headers });
    }
    return error("La lecture des offres est temporairement indisponible.", 503);
  }
}
