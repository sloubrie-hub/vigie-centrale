import test from "node:test";
import assert from "node:assert/strict";
import { groupPublicOffers, parsePublicFeed, publicFeeds, toArchiveItems } from "../lib/public-employment-feeds.ts";
import { mairieByLabel } from "../lib/public-employment-geography.ts";
import { GET } from "../app/api/emploi/sources/route.ts";

const ref = "O047261215001574";
const et = publicFeeds.find(feed => feed.department === "47" && feed.source === "et");
const csp = publicFeeds.find(feed => feed.department === "47" && feed.source === "csp");
const xmlET = (post = "https://www.emploi-territorial.fr/offre/o047261215001574-test?mtm_campaign=rss") => `<?xml version="1.0" encoding="UTF-8"?>
<rss xmlns:atom="http://www.w3.org/2005/Atom"><channel>
<atom:link href="${et.url}" rel="self" /><title>Emploi-Territorial</title>
<item><guid isPermaLink="false">https://www.emploi-territorial.fr/:${ref}</guid><title><![CDATA[Agent(e) de service]]></title>
<link><![CDATA[${post}]]></link><pubDate>Tue, 15 Dec 2026 00:00:00 +0000</pubDate>
<description><![CDATA[<div class="employeur"><strong>Employeur : </strong> Ville</div>
<div class="datecand"><strong>Date limite de candidature : </strong> 15/01/2027</div>
<div class="lieutravail"><strong>Lieu de travail : </strong> Marmande</div>
<div class="typeemploi"><strong>Type d'emploi : </strong> Emploi permanent</div>]]></description>
<author>ne-pas-conserver@example.invalid</author></item></channel></rss>`;
const xmlCSP = `<rss><channel><title>Département : Lot-et-Garonne (47)</title>
<item><title>Agent de service</title><link>https://choisirleservicepublic.gouv.fr/offre-emploi/${ref}/</link>
<pubDate>Tue, 15 Dec 2026 00:00:00 +0000</pubDate>
<category>Maintenance</category><category>Titulaires</category><category>47200 Marmande</category></item></channel></rss>`;

test("ET : provenance, référence, commune, date limite ; pas de courriel, HTML ou suivi", () => {
  const { offers, received, rejected } = parsePublicFeed(xmlET(), et);
  assert.equal(received, 1);
  assert.equal(rejected, 0);
  assert.equal(offers[0].ref, ref);
  assert.equal(offers[0].url, "https://www.emploi-territorial.fr/offre/o047261215001574-test");
  assert.equal(offers[0].closesOn, "2027-01-15");
  assert.equal(offers[0].category, "Emploi permanent");
  assert.ok(offers[0].airKm > 0 && offers[0].airKm < 30);
  assert.doesNotMatch(JSON.stringify(offers), /@|<div/);
  assert.equal(parsePublicFeed(xmlET().replace("15/01/2027", "31/02/2027"), et).offers[0].closesOn, null);
});
test("ET : coupe flux étranger, document avec entités et URL non canonique", () => {
  assert.throws(() => parsePublicFeed(xmlET().replace(et.url,"https://www.emploi-territorial.fr/rss?search-dept=033"), et), /Périmètre/);
  assert.throws(() => parsePublicFeed('<!DOCTYPE rss SYSTEM "uri">'+xmlET(), et), /non valide/);
  assert.equal(parsePublicFeed(xmlET("https://example.invalid/offre/o047261215001574-test"), et).rejected, 1);
});
test("Référence administrative commune fusionnée à l’affichage, sources séparées à l'archive", () => {
  const a = parsePublicFeed(xmlET(), et).offers[0];
  const b = parsePublicFeed(xmlCSP, csp).offers[0];
  const items = [b, a, a, { ...b, ref: "AUTRE-REF" }];
  const groups = groupPublicOffers(items);
  assert.equal(groups.length, 2);
  assert.deepEqual(groups.find(g => g.key === ref).entries.map(o => o.source), ["et", "csp"]);
  assert.deepEqual(toArchiveItems([a,a]).map(item=>item.id), ["emploi-rss-et-47-"+ref]);
  assert.deepEqual(toArchiveItems([b]).map(item=>item.id), ["emploi-rss-csp-47-"+ref]);
  assert.equal(groupPublicOffers([{...a, ref:"SAME"}, {...b,ref:"SAME"}]).length, 2);
});
test("L’adresse est estimée sans reconnaitre une commune au milieu d’un texte libre", () => {
  assert.ok(mairieByLabel("7 rue Exemple - 33190 La Réole", "33") < 30);
  assert.ok(mairieByLabel("Bordeaux", "33") > 30);
  assert.equal(mairieByLabel("gironde", "33"), null);
  assert.equal(mairieByLabel("Direction de La Réole à Bordeaux", "33"), null);
});
test("Une panne partielle n’efface pas le résultat des autres flux", async t => {
  t.mock.method(globalThis, "fetch", async url => new Response(url === et.url ? xmlET() : "Erreur", {status: url === et.url ? 200 : 503}));
  const res = await GET();
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.sources.filter(s=>s.ok).length, 1);
  assert.equal(data.listings[0].key, ref);
});
test("Une panne totale ne ressemble pas à une collecte à zéro", async t => {
  t.mock.method(globalThis, "fetch", async () => new Response("Erreur", {status:503}));
  const res = await GET();
  assert.equal(res.status, 503);
  assert.deepEqual((await res.json()).sources.map(s=>s.received), [null,null,null,null]);
});
