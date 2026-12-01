"use client";

import { useEffect, useState } from "react";

type Offer = {
  external_id: string;
  source_url: string | null;
  title_original: string;
  location_label_original: string | null;
  employer_name_original: string | null;
  contract_type_original: string | null;
  publication_date: string | null;
  salary_original: string | null;
};
type EmploymentPage = {
  lot: string; checkedAt: string; collected: number; total: number; page: number; pageSize: number;
  territorial: boolean; lastAttemptFailed: boolean; offers: Offer[];
};
const number = new Intl.NumberFormat("fr-FR");
const day = new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeZone: "Europe/Paris" });
const moment = new Intl.DateTimeFormat("fr-FR", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Paris" });

function offerUrl(offer: Offer) {
  if (offer.source_url && /^https?:\/\//i.test(offer.source_url)) return offer.source_url;
  return "https://candidat.francetravail.fr/offres/recherche/detail/" + encodeURIComponent(offer.external_id);
}

export default function EmploymentFeed({ query, saved, toggleSave }: {
  query: string; saved: (number | string)[]; toggleSave: (id: string) => void;
}) {
  const [navigation, setNavigation] = useState({ page: 1, lot: "", refresh: 0 });
  const [result, setResult] = useState<EmploymentPage | null>(null);
  const [problem, setProblem] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const controller = new AbortController();
    async function read() {
      setLoading(true);
      setProblem("");
      try {
        const params = new URLSearchParams({ q: query.trim(), page: String(navigation.page) });
        if (navigation.lot) params.set("lot", navigation.lot);
        const response = await fetch("/api/emploi?" + params, { cache: "no-store", signal: controller.signal });
        if (response.status === 409 && navigation.lot) {
          setNavigation({ page: 1, lot: "", refresh: navigation.refresh + 1 });
          return;
        }
        if (!response.ok) throw new Error();
        const data = await response.json() as EmploymentPage;
        if (!controller.signal.aborted) setResult(data);
      } catch {
        if (!controller.signal.aborted) setProblem("La lecture des offres France Travail est indisponible. Tu peux réessayer.");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    const timer = window.setTimeout(() => { void read(); }, query.trim() ? 200 : 0);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [query, navigation]);

  const pages = result ? Math.max(1, Math.ceil(result.total / result.pageSize)) : 1;
  function go(page: number) {
    if (result) setNavigation({ page, lot: result.lot, refresh: navigation.refresh });
  }
  const pager = result && pages > 1 ? <nav className="filters" aria-label="Pages des offres">
    <button className="chip" onClick={() => go(1)} disabled={loading || result.page === 1}>Première</button>
    <button className="chip" onClick={() => go(result.page - 1)} disabled={loading || result.page === 1}>Précédente</button>
    <span>Page {number.format(result.page)} sur {number.format(pages)}</span>
    <button className="chip" onClick={() => go(result.page + 1)} disabled={loading || result.page === pages}>Suivante</button>
    <button className="chip" onClick={() => go(pages)} disabled={loading || result.page === pages}>Dernière</button>
  </nav> : null;

  return <div className="content">
    <section className="hero compact">
      <div><h1>Offres d’emploi</h1><p>Tous les métiers du Lot-et-Garonne et du rayon France Travail de 30 km autour de Saint-Sauveur-de-Meilhan, y compris côté Gironde.</p></div>
      {result && <div className="hero-metric"><span>Dernière collecte</span><strong>{number.format(result.collected)}</strong><small>offres distinctes</small></div>}
    </section>
    <div className="filters">
      <button className="refresh" disabled={loading} onClick={() => setNavigation({ page: 1, lot: "", refresh: navigation.refresh + 1 })}>Actualiser</button>
      {result && <span>France Travail · collecte du {moment.format(new Date(result.checkedAt))}</span>}
    </div>
    {problem && <p role="alert">{problem}</p>}
    {loading && <p role="status">Chargement des offres…</p>}
    {result && <>
      {result.lastAttemptFailed && <p role="status">La dernière tentative de collecte a échoué. Les offres affichées proviennent du dernier passage réussi.</p>}
      {!result.territorial && <p>Cette collecte précède l’activation de la pagination territoriale. Sa couverture est partielle.</p>}
      <p aria-live="polite">{number.format(result.total)} {result.total > 1 ? "offres" : "offre"}{query.trim() ? " pour cette recherche" : " dans le lot"}</p>
      {pager}
      <section className="feed">{result.offers.map(offer => {
        const id = "ft-" + offer.external_id;
        return <article className="watch-card live" key={id}>
          <div className="card-rail"><span className="source-state live">France Travail</span>
            <button className="save" onClick={() => toggleSave(id)} aria-label="Enregistrer l’offre" aria-pressed={saved.includes(id)}>{saved.includes(id) ? "★" : "☆"}</button></div>
          <div className="card-meta">{offer.publication_date && <time dateTime={offer.publication_date}>{day.format(new Date(offer.publication_date))}</time>}<span>{offer.location_label_original}</span></div>
          <h2>{offer.title_original}</h2><p>{[offer.employer_name_original, offer.contract_type_original, offer.salary_original].filter(Boolean).join(" · ")}</p>
          <div className="card-footer"><span>Réf. {offer.external_id}</span><a href={offerUrl(offer)} target="_blank" rel="noreferrer">Consulter l’offre</a></div>
        </article>;
      })}</section>
      {pager}
    </>}
  </div>;
}
