import { XMLParser, XMLValidator } from "fast-xml-parser";

export const cspDepartmentFeeds = {
  "33": "https://place-ep-recrute.talent-soft.com/handlers/offerRss.ashx?LCID=1036&Rss_JobDepartment=239",
  "47": "https://place-ep-recrute.talent-soft.com/handlers/offerRss.ashx?LCID=1036&Rss_JobDepartment=241",
} as const;
type Dept = keyof typeof cspDepartmentFeeds;
type CspOffer = { id: string; url: string; title: string; publishedAt: string; departments: Dept[]; domainAndJob: string | null;
  publicEmployment: string | null; locationLabel: string | null };
const parser = new XMLParser({ parseTagValue: false, trimValues: true, processEntities: false });
const text = (value: unknown) => typeof value === "string" && value.trim() ? value.trim() : null;

export function parseCspDepartmentRss(xml: string, dept: Dept): { offers: CspOffer[]; count: number; rejected: number } {
  if (xml.length > 2_000_000 || /<!\s*(?:DOCTYPE|ENTITY)\b/i.test(xml) || XMLValidator.validate(xml) !== true) throw new Error("RSS CSP non valide");
  const channel = parser.parse(xml)?.rss?.channel;
  if (!channel || typeof channel !== "object" || !text(channel.title)) throw new Error("Canal RSS CSP absent");
  // A technically valid response from a different feed is not proof of coverage.
  if (!new RegExp(`Département\\s*:.*\\(${dept}\\)`, "i").test(channel.title)) throw new Error("Périmètre du flux CSP inattendu");
  const items = channel.item == null ? [] : Array.isArray(channel.item) ? channel.item : [channel.item];
  const offers: CspOffer[] = [];
  for (const item of items) {
    const title = text(item?.title);
    const publication = Date.parse(text(item?.pubDate) ?? "");
    const link = text(item?.link);
    if (!title || !Number.isFinite(publication) || !link) continue;
    let url: URL;
    try { url = new URL(link); } catch { continue; }
    const match = /^\/offre-emploi\/([0-9A-Za-z_-]+)\/?$/.exec(url.pathname);
    if (url.origin !== "https://choisirleservicepublic.gouv.fr" || url.username || url.password || !match) continue;
    const refs = Array.isArray(item.category) ? item.category : [];
    offers.push({ id: match[1], url: `${url.origin}/offre-emploi/${match[1]}/`, title,
      publishedAt: new Date(publication).toISOString(), departments: [dept],
      domainAndJob: text(refs[0]), publicEmployment: text(refs[1]), locationLabel: text(refs[2]) });
  }
  return { offers, count: items.length, rejected: items.length - offers.length };
}

export function mergeCspDepartmentOffers(offers: CspOffer[]) {
  const unique = new Map<string, CspOffer>();
  for (const offer of offers) {
    const previous = unique.get(offer.id);
    if (!previous) unique.set(offer.id, offer);
    else unique.set(offer.id, { ...(offer.publishedAt > previous.publishedAt ? offer : previous),
      departments: [...new Set([...previous.departments, ...offer.departments])].sort() });
  }
  return [...unique.values()].sort((a,b) => b.publishedAt.localeCompare(a.publishedAt) || a.id.localeCompare(b.id));
}
