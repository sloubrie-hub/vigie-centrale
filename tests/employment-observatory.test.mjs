import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

const modulePath = process.env.VIGIE_PGLITE_MODULE;

test("observatoire : requête réelle PostgreSQL, filtres, mois non couverts et variations", { skip: !modulePath }, async () => {
  const { PGlite } = await import(modulePath);
  const db = new PGlite();
  const oldDatabaseUrl = process.env.DATABASE_URL;
  process.env.DATABASE_URL = "fixture";
  const hooks = registerHooks({
    resolve(specifier, context, next) {
      if (specifier === "@neondatabase/serverless" && context.parentURL?.endsWith("/app/api/emploi/route.ts"))
        return { url: "data:text/javascript,export const neon = () => globalThis.vigieObservatoryTestSql", shortCircuit: true };
      return next(specifier, context);
    },
  });
  globalThis.vigieObservatoryTestSql = async (strings, ...values) => {
    const sql = strings.reduce((out, part, index) => out + (index ? "$" + index : "") + part, "");
    try { return (await db.query(sql, values)).rows; } catch (error) { console.error(error.message); throw error; }
  };
  try {
    await db.exec(`
      CREATE TABLE source_runs (id text, source_id text, status text, started_at timestamptz, finished_at timestamptz, items_collected int, items_published int);
      CREATE TABLE job_offers (id int PRIMARY KEY, title_original text, location_label_original text,
        insee_code text, postal_code text, employer_name_original text, contract_type_original text,
        publication_date timestamptz, salary_original text, working_time_original text,
        experience_original text, rome_code_original text, rome_title_original text, latitude float8, longitude float8);
      CREATE TABLE job_offer_sources (job_offer_id int, source_id text, external_id text, source_url text, raw_payload jsonb, last_seen_at timestamptz,
        UNIQUE (source_id, external_id));
      INSERT INTO source_runs VALUES ('lot','france-travail','completed','2027-02-20 09:00Z','2027-02-20 09:10Z',5,5);
      INSERT INTO job_offers (id,title_original,location_label_original,insee_code, publication_date, salary_original,rome_code_original,rome_title_original)
      VALUES (1,'Conseiller en insertion professionnelle','47 - MARMANDE','47157','2027-02-09 12:00Z','Mensuel de 2100 euros','K1801','Insertion'),
             (2,'Conseiller en insertion professionnelle','33 - LANGON','33227','2027-02-01 12:00Z','Mensuel de 2500 euros','K1801','Insertion'),
             (3,'Vendangeur','33 - LANGON','33227','2027-01-30 12:00Z','Horaire de 12,5 euros','A1401','Maraîchage'),
             (4,'Vendangeur','33 - LANGON','33227','2027-02-20 08:00Z','Horaire de 12 euros net','A1401','Maraîchage'),
             (5,'Offre non classée','47 - MARMANDE','47157','2027-02-12 08:00Z',NULL,NULL,NULL);
      INSERT INTO job_offer_sources SELECT id,'france-travail','ext-'||id,NULL,'{}','2027-02-20 09:05Z' FROM job_offers;
      INSERT INTO job_offers (id,title_original,location_label_original,insee_code,publication_date,rome_code_original,rome_title_original)
        SELECT n,'Conseiller en insertion professionnelle','47 - MARMANDE','47157',
          CASE WHEN n > 12 THEN '2027-02-09'::timestamptz ELSE '2027-01-12'::timestamptz END,'K1801','Insertion'
          FROM generate_series(11,16) n;
      INSERT INTO job_offer_sources SELECT id,'france-travail','ext-'||id,NULL,'{}',
        CASE WHEN id > 12 THEN '2027-02-10 09:05Z'::timestamptz ELSE '2027-01-22 09:05Z'::timestamptz END FROM job_offers WHERE id > 10;
    `);
    const { GET } = await import("../app/api/emploi/route.ts");
    const read = async search => {
      const response = await GET(new Request("http://localhost/api/emploi?" + search));
      assert.equal(response.status, 200);
      return response.json();
    };
    const recent = await read("");
    assert.equal(recent.total, 5);
    assert.equal(recent.offers.length, 5);
    await db.exec(`UPDATE job_offer_sources SET raw_payload = CASE job_offer_id
      WHEN 1 THEN '{"typeContrat":"CDI","experienceExige":"D","competences":[{"libelle":"Contrats de travail","exigence":"E"}],"qualitesProfessionnelles":[{"libelle":"Avoir le sens du service"}]}'::jsonb
      WHEN 2 THEN '{"typeContrat":"CDD","experienceExige":"E"}'::jsonb ELSE raw_payload END`);
    const exact = "rome=K1801&contracts=CDI,CDD&experiences=D,E&lot=lot";
    const list = await read(exact);
    const statistics = await read(exact + "&view=stats");
    assert.equal(list.total, 2);
    assert.equal(statistics.total, list.total);
    assert.equal(statistics.lot, list.lot);
    assert.deepEqual([statistics.skills.code, statistics.skills.covered, statistics.skills.total], ["K1801", 1, 2]);
    assert.equal(statistics.skills.categories[1].reference.find(x => x.label === "Contrats de travail").required, 1);
    assert.equal(statistics.skills.categories[2].reference.find(x => x.label === "Avoir le sens du service").offers, 1);
    assert.deepEqual(statistics.contractBreakdown, [{label:"CDD",count:1},{label:"CDI",count:1}]);
    assert.deepEqual(list.facets.roles.map(r => r.code), ["K1801","A1401"]);
    assert.equal((await read(exact + "&view=stats&salary=month&minimum=2500")).total, 1);
    assert.equal((await read("view=stats&salary=hour&minimum=12")).total, 1);
    assert.equal((await GET(new Request("http://localhost/api/emploi?lot=old&view=stats"))).status, 409);
    const all = await read("view=stats&months=3");
    assert.equal(all.total, 5);
    assert.equal(all.unknownRole, 1);
    assert.equal(all.skills, null);
    assert.equal(all.top.length, 2);
    assert.equal(all.comparableSalaries, 3);
    assert.deepEqual(all.salaries, [{ unit: "hour", count: 1, median: 12.5, p25: null, p75: null }, { unit: "month", count: 2, median: 2300, p25: null, p75: null }]);
    assert.deepEqual(all.monthly.map(x => x.count), [null, null, 7]);
    assert.deepEqual(all.rises, []);
    const cip = await read("view=stats&months=3&q=conseiller+insertion&department=47");
    assert.equal(cip.total, 1);
    assert.equal(cip.top[0].code, "K1801");
    assert.equal(cip.monthly.at(-1).count, 5);
    await db.exec(`
      INSERT INTO source_runs SELECT 'hist-' || n,'france-travail','completed',
        '2027-02-20 09:00Z'::timestamptz - n * interval '1 day',
        '2027-02-20 09:10Z'::timestamptz - n * interval '1 day',1,1
        FROM generate_series(1,56) n;
    `);
    const history = await read("view=stats&months=3&q=K1801");
    assert.equal(history.checkedDays, 56);
    assert.deepEqual(history.rises, [{ code: "K1801", label: "Insertion", recent: 6, previous: 2 }]);
    assert.deepEqual(history.monthly.map(x => x.count), [0, 2, 6]);
  } finally {
    hooks.deregister();
    delete globalThis.vigieObservatoryTestSql;
    if (oldDatabaseUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = oldDatabaseUrl;
    await db.close();
  }
});
