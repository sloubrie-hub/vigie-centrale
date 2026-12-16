import assert from "node:assert/strict";
import test from "node:test";
import { emptySearch, normalizedTerms, parseEmploymentSearch } from "../lib/employment-search.ts";
import { roadPolygons } from "../lib/employment-geography.ts";

test("la recherche Emploi s’ouvre sans aucun critère", () => {
  assert.deepEqual(parseEmploymentSearch(new URLSearchParams()), { ...emptySearch, contracts: [], experiences: [] });
  assert.deepEqual(normalizedTerms(" La Réole – Main-d’œuvre "), ["la", "reole", "main", "d", "oeuvre"]);
});
test("les distances routières et aériennes sont distinctes et un seuil de salaire exige une unité", () => {
  const parse = s => parseEmploymentSearch(new URLSearchParams(s));
  for (const zone of ["road30", "air30", "outside30", "unknown"]) assert.equal(parse(`zone=${zone}`).zone, zone);
  assert.equal(parse("zone=30"), null);
  assert.equal(parse("minimum=15"), null);
  assert.equal(parse("salary=hour&minimum=12,50").minimum, "12,50");
  assert.equal(parse("salary=hour&minimum=-1"), null);
});
test("le contour routier garde les enclaves et les îlots et rejette une géométrie invalide", () => {
  const ring = [[0,0],[4,0],[0,4],[0,0]], hole = [[1,1],[2,1],[1,2],[1,1]];
  const [first, second] = roadPolygons({ type: "MultiPolygon", coordinates: [[ring, hole], [ring]] });
  assert.equal(first.holes.length, 1);
  assert.deepEqual(second, { boundary: first.boundary, holes: [] });
  assert.throws(() => roadPolygons({ type: "Polygon", coordinates: [[...ring.slice(0,3),[2,2]]] }));
  assert.throws(() => roadPolygons({ type: "LineString", coordinates: ring }));
});

test("la localisation par commune distingue code INSEE, homonymes et codes postaux partagés", async () => {
  const { communeReference } = await import("../lib/employment-communes.ts");
  const { points, aliases } = JSON.parse(communeReference);
  assert.equal(aliases["33:langon"], "33227");
  assert.equal(aliases["47:reunion"], aliases["47:lareunion"]);
  assert.equal(aliases["47:stsauveurdemeilhan"], "47277");
  assert.equal(aliases["cp:47180"], null);
  assert.equal(points["47157"].name, "Marmande");
  assert.deepEqual(points["47157"].post, ["47200"]);
});

test("filtre Rome exact et sélections multiples, avec compatibilité historique", () => {
  const criteria = parseEmploymentSearch(new URLSearchParams("rome=K1801&contracts=CDI,CDD,CDI&experiences=D,unknown"));
  assert.equal(criteria.rome, "K1801");
  assert.deepEqual(criteria.contracts, ["CDI","CDD"]);
  assert.deepEqual(criteria.experiences, ["D","unknown"]);
  assert.deepEqual(parseEmploymentSearch(new URLSearchParams("contract=CDI")).contracts, ["CDI"]);
  assert.equal(parseEmploymentSearch(new URLSearchParams("rome=K18")), null);
  assert.equal(parseEmploymentSearch(new URLSearchParams("experiences=E,Z")), null);
});
