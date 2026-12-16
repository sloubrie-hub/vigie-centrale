import { fetchPublicFeed, groupPublicOffers, publicFeeds } from "../../../../lib/public-employment-feeds.ts";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function GET() {
  const sources = await Promise.all(publicFeeds.map(async feed => {
    const { source, department } = feed;
    try {
      return { source, department, ok: true as const, ...(await fetchPublicFeed(feed, true)) };
    } catch (error) {
      console.warn("Flux d’emploi complémentaire indisponible", feed.definition.id, error instanceof Error ? error.message : "inconnu");
      return { source, department, ok: false as const, offers: [], received: null, rejected: null };
    }
  }));
  return Response.json({
    coverage: "recent-rss-not-active-stock",
    sources: sources.map(({ offers, ...status }) => ({ ...status, usable: offers.length })),
    listings: groupPublicOffers(sources.flatMap(feed => feed.offers)),
  }, { status: sources.some(source => source.ok) ? 200 : 503, headers: { "Cache-Control": "no-store" } });
}
