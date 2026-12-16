import assert from "node:assert/strict";
import test from "node:test";
import { parseCspDepartmentRss, mergeCspDepartmentOffers } from "../lib/choisir-service-public-rss.ts";

const item = '<item><link>https://choisirleservicepublic.gouv.fr/offre-emploi/O047261215001574/?tracking=1</link><title>Test</title><category>Secours</category><category>Titulaires</category><category>Foulayronnes</category><pubDate>Tue, 15 Dec 2026 21:45:35 Z</pubDate></item>';
const rss = (dept, payload) => `<rss><channel><title>Export RSS / Département : Nouvelle Aquitaine (${dept})</title>${payload}</channel></rss>`;

test("CSP : lien canonique, refus de faux hôtes/périmètres, date et déduplication", () => {
  const a = parseCspDepartmentRss(rss("47", item), "47");
  const b = parseCspDepartmentRss(rss("33", item + item.replace("choisirleservicepublic.gouv.fr", "example.org")), "33");
  assert.deepEqual([a.count, b.count, b.rejected], [1, 2, 1]);
  assert.equal(a.offers[0].url, "https://choisirleservicepublic.gouv.fr/offre-emploi/O047261215001574/");
  assert.equal(a.offers[0].publishedAt, "2026-12-15T21:45:35.000Z");
  assert.deepEqual(mergeCspDepartmentOffers([...a.offers, ...b.offers])[0].departments, ["33", "47"]);
  assert.throws(() => parseCspDepartmentRss(rss("47", item), "33"), /Périmètre/);
  assert.throws(() => parseCspDepartmentRss(rss("47", "<item>"), "47"), /non valide/);
});
