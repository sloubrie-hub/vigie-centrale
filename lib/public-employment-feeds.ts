import { XMLParser, XMLValidator } from "fast-xml-parser";
import { cspDepartmentFeeds, parseCspDepartmentRss } from "./choisir-service-public-rss.ts";
import { mairieByLabel } from "./public-employment-geography.ts";
import type { SourceDefinition, WatchItem } from "./watch-types.ts";

export type Dept = "33" | "47";
export type Provider = "csp" | "et";
export type PublicOffer = {
  ref: string; url: string; title: string; publishedAt: string; source: Provider; department: Dept;
  place: string | null; employer: string | null; category: string | null; closesOn: string | null;
  airKm: number | null;
};
export const labels = { csp: "Choisir le service public", et: "Emploi-Territorial" };
export const publicFeeds = (["csp", "et"] as const).flatMap(source => (["33", "47"] as const).map(department => ({
  source, department,
  url: source === "csp" ? cspDepartmentFeeds[department] : `https://www.emploi-territorial.fr/rss?search-dept=0${department}`,
  definition: { id: `emploi-${source}-${department}`, name: `${labels[source]} · ${department}`, theme: "Emploi", connectorType: "rss", active: true } satisfies SourceDefinition,
})));
type Feed = typeof publicFeeds[number];
const parser = new XMLParser({ parseTagValue: false, trimValues: true, processEntities: false, ignoreAttributes: false });
const maxBytes = 2_000_000;
const clean = (value: unknown) => typeof value === "string" ? value
  .replace(/<[^<>]*>/g, " ").replace(/&(amp|quot|apos|nbsp|lt|gt|#39);/g, (_, key) =>
    ({ amp: "&", quot: '"', apos: "'", nbsp: " ", lt: "<", gt: ">", "#39": "'" })[key as "amp"])
  .replace(/\s+/g, " ").trim().slice(0, 500) || null : null;

function dateLimit(value: string | null) {
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value ?? "");
  if (!match) return null;
  const iso = `${match[3]}-${match[2]}-${match[1]}`;
  const parsed = new Date(iso);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === iso ? iso : null;
}

function readEt(xml: string, feed: Feed) {
  if (xml.length > maxBytes || /<!\s*(?:DOCTYPE|ENTITY)\b/i.test(xml) || XMLValidator.validate(xml) !== true) throw new Error("RSS ET non valide");
  const channel = parser.parse(xml)?.rss?.channel;
  if (!channel || channel["atom:link"]?.["@_href"] !== feed.url) throw new Error("Périmètre du flux ET inattendu");
  const items = channel.item == null ? [] : Array.isArray(channel.item) ? channel.item : [channel.item];
  const offers: PublicOffer[] = [];
  for (const item of items) {
    const title = clean(item?.title);
    const date = Date.parse(item?.pubDate ?? "");
    const refMatch = /^https:\/\/www\.emploi-territorial\.fr\/:(O(033|047)\d{12})$/.exec(item?.guid?.["#text"] ?? "");
    if (!title || !Number.isFinite(date) || !refMatch || refMatch[2] !== "0"+feed.department) continue;
    const ref = refMatch[1];
    let url: URL;
    try { url = new URL(item?.link); } catch { continue; }
    if (url.origin !== "https://www.emploi-territorial.fr" || url.username || url.password ||
        !new RegExp(`^/offre/${ref.toLowerCase()}(?:-[a-zA-Z0-9_-]+)?/?$`).test(url.pathname)) continue;
    const description = typeof item.description === "string" ? item.description : "";
    const field = (name: string) => clean(new RegExp(`<div class="${name}">\\s*<strong>[^<]*</strong>([^<]*)</div>`, "i").exec(description)?.[1]);
    const place = field("lieutravail");
    offers.push({ ref, url: url.origin + url.pathname, title, source: feed.source, department: feed.department,
      publishedAt: new Date(date).toISOString(), place, employer: field("employeur"), category: field("typeemploi"),
      closesOn: dateLimit(field("datecand")), airKm: mairieByLabel(place, feed.department) });
  }
  return { offers, received: items.length, rejected: items.length - offers.length };
}

export function parsePublicFeed(xml: string, feed: Feed) {
  if (feed.source === "et") return readEt(xml, feed);
  const parsed = parseCspDepartmentRss(xml, feed.department);
  return {
    offers: parsed.offers.flatMap<PublicOffer>(offer => {
      const title = clean(offer.title);
      if (!title) return [];
      const place = clean(offer.locationLabel);
      return [{ ref: offer.id, url: offer.url, title, source: feed.source, department: feed.department,
        publishedAt: offer.publishedAt, place, employer: null, category: clean(offer.publicEmployment ?? offer.domainAndJob),
        closesOn: null, airKm: mairieByLabel(place, feed.department) }];
    }),
    received: parsed.count, rejected: parsed.rejected,
  };
}

export async function fetchPublicFeed(feed: Feed, live = false) {
  const res = await fetch(feed.url, {
    headers: { Accept: "application/rss+xml, application/xml, text/xml" },
    redirect: "error", signal: AbortSignal.timeout(11_000),
    ...(live ? { next: { revalidate: 1800 } } : { cache: "no-store" as const }),
  });
  if (!res.ok || !res.body) throw new Error(`Flux RSS ${feed.definition.name} : HTTP ${res.status}`);
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let bytes = 0, xml = "";
  while (true) {
    const chunk = await reader.read();
    if (chunk.done) break;
    bytes += chunk.value.length;
    if (bytes > maxBytes) { await reader.cancel(); throw new Error("Flux RSS trop volumineux"); }
    xml += decoder.decode(chunk.value, { stream: true });
  }
  const parsed = parsePublicFeed(xml + decoder.decode(), feed);
  if (parsed.received && !parsed.offers.length) throw new Error("Aucune annonce RSS exploitable");
  return parsed;
}

export function toArchiveItems(offers: PublicOffer[]): WatchItem[] {
  return [...new Map(offers.map(offer => [offer.ref, offer])).values()].map(offer => ({
    id: `emploi-rss-${offer.source}-${offer.department}-${offer.ref}`, date: offer.publishedAt, url: offer.url,
    title: offer.title, theme: "Emploi", kind: "live", source: labels[offer.source], priority: "Moyenne",
    summary: [offer.employer, offer.place, offer.category].filter(Boolean).join(" · "),
    tags: [offer.department, "RSS", ...(offer.closesOn ? [`Clôture : ${offer.closesOn}`] : [])],
  }));
}

export function groupPublicOffers(offers: PublicOffer[]) {
  const grouped = new Map<string, PublicOffer[]>();
  for (const offer of offers) {
    // Référence réglementaire commune, jamais un rapprochement approximatif par titre.
    const key = /^O0(?:33|47)\d{12}$/i.test(offer.ref) ? offer.ref.toUpperCase() : offer.source + ":" + offer.ref;
    const picks = grouped.get(key) ?? [];
    if (!picks.some(item => item.source === offer.source && item.department === offer.department)) picks.push(offer);
    grouped.set(key, picks);
  }
  return [...grouped].map(([key, entries]) => ({ key, entries: entries.sort((a,b) => Number(b.source === "et") - Number(a.source === "et")) }))
    .sort((a,b) => b.entries[0].publishedAt.localeCompare(a.entries[0].publishedAt) || a.key.localeCompare(b.key));
}
