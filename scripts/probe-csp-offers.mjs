/** Manual, read-only ingestion pilot: no database, cron or production changes. */
import { cspDepartmentFeeds, parseCspDepartmentRss, mergeCspDepartmentOffers } from "../lib/choisir-service-public-rss.ts";

try {
  const feeds = await Promise.all(Object.entries(cspDepartmentFeeds).map(async ([department, url]) => {
    const response = await fetch(url, { signal: AbortSignal.timeout(12000), redirect: "error" });
    if (!response.ok) throw new Error(`Flux CSP ${department} : HTTP ${response.status}`);
    const data = await response.text();
    return { department, ...parseCspDepartmentRss(data, department) };
  }));
  const offers = mergeCspDepartmentOffers(feeds.flatMap(feed => feed.offers));
  console.log(JSON.stringify({ source: "choisir-service-public-rss", checkedAt: new Date().toISOString(),
    coverage: "recent-feed-only-not-a-complete-snapshot",
    feeds: feeds.map(({ department, count, rejected }) => ({ department, count, rejected })),
    distinct: offers.length, offers }, null, 2));
} catch (error) {
  console.error(error instanceof Error ? error.message : "Échec de lecture du flux CSP");
  process.exitCode = 1;
}
