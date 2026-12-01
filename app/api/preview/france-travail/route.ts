import { readFranceTravailOffers } from "@/lib/collector";
import { safeDiagnostic } from "@/lib/http-client";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

export async function GET(request: Request) {
  if (process.env.VERCEL_ENV !== "preview" || process.env.VERCEL_GIT_COMMIT_REF !== "feat/lot5c-emploi-territorial-sans-filtre-metier") {
    return new Response(null, { status: 404 });
  }
  if (new URL(request.url).searchParams.get("probe") !== "1") {
    return new Response(`<!doctype html><html lang="fr"><meta charset="utf-8"><title>Contrôle France Travail</title>
      <main><h1>Vérifier la collecte territoriale</h1><button id="run">Vérifier les deux territoires</button>
      <pre id="result" aria-live="polite"></pre></main><script>
      const button = document.querySelector("#run"), result = document.querySelector("#result");
      button.onclick = async () => {
        button.disabled = true; result.textContent = "Lecture en cours";
        try {
          const response = await fetch("?probe=1", {cache:"no-store"});
          result.textContent = JSON.stringify(await response.json(), null, 2);
        } catch { result.textContent = "Lecture indisponible"; }
        finally { button.disabled = false; }
      };</script></html>`, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
  }
  const pages: { territory: string; range: string; contentRange: string | null; status: number; rows: number }[] = [];
  const headers = { "Cache-Control": "no-store" };
  try {
    const offers = await readFranceTravailOffers(page => pages.push(page));
    return Response.json({ state: "complete", uniqueCount: offers.length, pages }, { headers });
  } catch (error) {
    return Response.json({ state: "blocked", error: safeDiagnostic(error), pages }, { status: 502, headers });
  }
}
