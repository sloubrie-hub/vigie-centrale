"use client";

import { useEffect, useState, type ReactNode } from "react";
import { emptySearch, roadRadii, salaryUnits, type EmploymentFilters } from "../lib/employment-search";
import EmploymentDistance from "./employment-distance";
import EmploymentObservatory from "./employment-observatory";
import styles from "./employment-filters.module.css";

type Offer = {
  external_id: string; source_url: string | null; title_original: string; location_label_original: string | null;
  employer_name_original: string | null; contract_type_original: string | null; publication_date: string | null;
  salary_original: string | null; working_time_original: string | null; experience_original: string | null;
  latitude: number | null; longitude: number | null; air_km: number | null; distance_basis: "ft" | "mairie" | null; reference_commune: string | null;
};
type EmploymentPage = {
  lot: string; checkedAt: string; collected: number; total: number; located: number; sourceLocated: number; page: number; pageSize: number;
  territorial: boolean; lastAttemptFailed: boolean; offers: Offer[];
  facets: { contracts: string[]; departments: string[]; sectors: string[]; roles?: { code: string; label: string }[] };
};
const number = new Intl.NumberFormat("fr-FR");
const day = new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeZone: "Europe/Paris" });
const moment = new Intl.DateTimeFormat("fr-FR", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Paris" });
const units: Record<string, string> = { hour: "heure", month: "mois", year: "an" };
const contractLabels: Record<string, string> = { MIS: "Intérim", SAI: "Contrat saisonnier", LIB: "Profession libérale", FRA: "Franchise", CCE: "Engagement éducatif", DDI: "CDD d’insertion", DIN: "CDI intérimaire", REP: "Reprise d’entreprise", unknown: "Non renseigné" };
const departmentLabels: Record<string, string> = { "33": "Gironde (33)", "47": "Lot-et-Garonne (47)", unknown: "Non renseigné" };

function offerUrl(offer: Offer) {
  if (offer.source_url && /^https?:\/\//i.test(offer.source_url)) return offer.source_url;
  return "https://candidat.francetravail.fr/offres/recherche/detail/" + encodeURIComponent(offer.external_id);
}
function choice(value: string, label: string) { return <option key={value} value={value}>{label}</option>; }

export default function EmploymentFeed({ query, clearQuery, saved, toggleSave }: {
  query: string; clearQuery: () => void; saved: (number | string)[]; toggleSave: (id: string) => void;
}) {
  const [filters, setFilters] = useState<EmploymentFilters>(emptySearch);
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries({ ...filters, q: query.trim() })) if (value) search.set(key, value);
  const criteria = search.toString();
  const [navigation, setNavigation] = useState({ criteria, page: 1, lot: "", refresh: 0 });
  if (navigation.criteria !== criteria) setNavigation({ criteria, page: 1, lot: "", refresh: 0 });
  const { page, lot, refresh } = navigation;
  const requestKey = JSON.stringify([criteria, page, lot, refresh]);
  const [last, setLast] = useState<{ key: string; data: EmploymentPage } | null>(null);
  const [failure, setFailure] = useState<{ key: string; message: string } | null>(null);
  const data = last?.data;
  const result = last?.key === requestKey ? last.data : null;
  const problem = failure?.key === requestKey ? failure.message : "";
  const loading = !result && !problem;

  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams(criteria);
    params.set("page", String(page));
    if (lot) params.set("lot", lot);
    async function read() {
      try {
        const response = await fetch("/api/emploi?" + params, { cache: "no-store", signal: controller.signal });
        if (controller.signal.aborted) return;
        if (response.status === 409 && lot) {
          setNavigation({ criteria, page: 1, lot: "", refresh: refresh + 1 });
          return;
        }
        if (!response.ok) {
          const detail = await response.json().catch(() => null);
          throw new Error(typeof detail?.error === "string" ? detail.error : "Lecture des offres indisponible.");
        }
        const responseData = await response.json() as EmploymentPage;
        if (!controller.signal.aborted) { setFailure(null); setLast({ key: requestKey, data: responseData }); }
      } catch (e) {
        if (!controller.signal.aborted) setFailure({ key: requestKey, message: e instanceof Error ? e.message : "Lecture des offres indisponible." });
      }
    }
    const timer = window.setTimeout(() => { void read(); }, criteria ? 200 : 0);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [criteria, page, lot, refresh, requestKey]);

  function update(key: keyof EmploymentFilters, value: string) {
    setFilters(current => ({ ...current, [key]: value, ...(key === "salary" ? { minimum: "" } : {}) }));
  }
  function reset() { setFilters(emptySearch); clearQuery(); }
  function select(key: keyof EmploymentFilters, label: string, all: string, options: ReactNode) {
    return <label className={styles.field}>{label}<select value={filters[key]} onChange={event => update(key, event.target.value)}>
      {choice("", all)}{options}</select></label>;
  }
  function multi(key: "contracts" | "experiences", label: string, values: { value: string; label: string }[]) {
    const current = filters[key].split(",").filter(Boolean);
    return <details className={styles.advanced}><summary>{label}{current.length ? ` (${current.length})` : " · Tous"}</summary>
      <fieldset><legend>{label}</legend>{values.map(option => <label key={option.value} style={{display:"block"}}>
        <input type="checkbox" checked={current.includes(option.value)} onChange={event => update(key,
          (event.target.checked ? [...current, option.value] : current.filter(value => value !== option.value)).join(","))} /> {option.label}
      </label>)}</fieldset></details>;
  }
  const pages = result ? Math.max(1, Math.ceil(result.total / result.pageSize)) : 1;
  function go(next: number) {
    if (result) setNavigation({ criteria, page: next, lot: result.lot, refresh });
    document.getElementById("emploi-resultats")?.scrollIntoView({ block: "start" });
  }
  const pager = result && pages > 1 ? <nav className={styles.pager} aria-label="Pages des offres">
    <button className="chip" onClick={() => go(1)} disabled={result.page === 1}>Première</button>
    <button className="chip" onClick={() => go(result.page - 1)} disabled={result.page === 1}>Précédente</button>
    <span>Page {number.format(page)} sur {number.format(pages)}</span>
    <button className="chip" onClick={() => go(page + 1)} disabled={page === pages}>Suivante</button>
    <button className="chip" onClick={() => go(pages)} disabled={page === pages}>Dernière</button>
  </nav> : null;
  const facets = data?.facets;
  return <div className="content">
    <section className="hero compact"><div><h1>Offres d’emploi</h1><p>Tous les métiers du Lot-et-Garonne et du rayon France Travail de 30 km autour de Saint-Sauveur-de-Meilhan, y compris côté Gironde.</p></div>
      {data && <div className="hero-metric"><span>Dernière collecte</span><strong>{number.format(data.collected)}</strong><small>offres distinctes</small></div>}
    </section>
    <section className={styles.panel} aria-labelledby="emploi-recherche">
      <div className={styles.heading}><h2 id="emploi-recherche">Filtres de recherche</h2><button className={styles.reset} onClick={reset} disabled={!criteria}>Réinitialiser</button></div>
      <div className={styles.grid}>
        <label className={styles.field}>Commune ou code postal<input type="search" value={filters.place} onChange={event => update("place", event.target.value)} placeholder="Marmande, Langon, 47200…" /></label>
        {select("zone", "Distance depuis Saint-Sauveur-de-Meilhan", "Toutes les distances", <>
          <optgroup label="En voiture · zone estimée par l’IGN">{roadRadii.map(n => choice(`road${n}`, `Jusqu’à ${n} km en voiture`))}{choice("outside30", "Au-delà de 30 km en voiture")}</optgroup>
          <optgroup label="À vol d’oiseau">{roadRadii.map(n => choice(`air${n}`, `Jusqu’à ${n} km à vol d’oiseau`))}</optgroup>
          {choice("unknown", "Distance inconnue")}</>)}
        {multi("contracts", "Types de contrat", [...new Set([...(facets?.contracts ?? ["CDD", "CDI", "MIS"]), "alternance"])].map(value => ({ value, label: value === "alternance" ? "Alternance" : contractLabels[value] ?? value })))}
        {select("rome", "Métier ROME exact", "Tous les métiers", (facets?.roles ?? []).map(role => choice(role.code, `${role.label} (${role.code})`)))}
        {select("days", "Date de publication", "Toutes les dates", <>{choice("1", "Dernières 24 heures")}{[3,7,14,30].map(n => choice(String(n), `${n} derniers jours`))}</>)}
      </div>
      <details className={styles.advanced}><summary>Plus de critères</summary><div className={styles.grid}>
        {select("department", "Département", "Tous les départements", (facets?.departments ?? ["33", "47"]).map(d => choice(d, departmentLabels[d] ?? d)))}
        {select("sector", "Secteur d’activité", "Tous les secteurs", <>{(facets?.sectors ?? []).map(s => choice(s, s))}{choice("unknown", "Non renseigné")}</>)}
        {select("hours", "Temps de travail", "Tous les horaires", <>{choice("full", "Temps plein")}{choice("part", "Temps partiel")}{choice("unknown", "Non renseigné")}</>)}
        {multi("experiences", "Expérience", [{value:"D",label:"Débutant accepté"},{value:"S",label:"Expérience souhaitée"},{value:"E",label:"Expérience exigée"},{value:"unknown",label:"Non renseignée"}])}
        {select("salary", "Rémunération", "Toutes les rémunérations", <>{choice("shown", "Montant indiqué")}{choice("hour", "Salaire horaire")}{choice("month", "Salaire mensuel")}{choice("year", "Salaire annuel")}{choice("unknown", "Sans montant indiqué")}</>)}
        {salaryUnits.includes(filters.salary) && <label className={styles.field}>Minimum annoncé (€ / {units[filters.salary]})<input type="number" min="0" max="999999999" step="0.01" value={filters.minimum} placeholder="Sans minimum" onChange={e => { if (!e.target.value || e.target.validity.valid) update("minimum", e.target.value); }} /><small>Seuil appliqué au bas de la fourchette, dans l’unité choisie.</small></label>}
      </div></details>
      <details className={styles.info}><summary>Comment les distances sont-elles calculées ?</summary>
        <p>Les distances partent de la mairie de Saint-Sauveur-de-Meilhan. Vigie utilise le point fourni par France Travail quand il est renseigné. À défaut, elle prend la mairie de la commune identifiée dans l’offre comme point de repère. L’adresse de travail peut différer.</p>
        <p>La zone en voiture est estimée par l’IGN. Sur chaque fiche localisée, « Calculer le trajet routier » donne le kilométrage du trajet le plus court en voiture vers le point indiqué.</p>
        {data && <p>{number.format(data.sourceLocated)} offres avec un point France Travail · {number.format(data.located - data.sourceLocated)} situées par la mairie · {number.format(data.collected - data.located)} sans localisation suffisante.</p>}
      </details>
    </section>
    {result && <EmploymentObservatory criteria={criteria} refresh={refresh} lot={result.lot} onRole={code => update("rome", code)} />}
    <section id="emploi-resultats" className={styles.results} aria-label="Résultats de recherche">
      <div className={styles.resultBar}><div aria-live="polite">{result ? <><strong>{number.format(result.total)} {result.total === 1 ? "offre" : "offres"}</strong>{(criteria && result.total !== result.collected) ? ` sur ${number.format(result.collected)}` : ""}</> : loading ? "Recherche en cours…" : ""}</div>
        {select("sort", "Trier par", "Plus récentes", choice("near", "Plus proches à vol d’oiseau"))}</div>
      <div className={styles.meta}>{data && <span>Collecte du {moment.format(new Date(data.checkedAt))}</span>}<button className={styles.reset} disabled={loading} onClick={() => setNavigation({ criteria, page: 1, lot: "", refresh: refresh + 1 })}>Actualiser la liste</button></div>
      {problem && <p className={styles.notice} role="alert">{problem}</p>}
      {result && <>
        {result.lastAttemptFailed && <p role="status">La dernière tentative de collecte a échoué. Les offres affichées proviennent du dernier passage réussi.</p>}
        {!result.territorial && <p>Cette collecte précède l’activation de la pagination territoriale. Sa couverture est partielle.</p>}
        {pager}
        {!result.total && <div className="empty"><p>Aucune offre ne correspond à ces critères.</p>{criteria && <button className={styles.reset} onClick={reset}>Afficher toutes les offres</button>}</div>}
        <div className="feed">{result.offers.map(offer => {
          const id = "ft-" + offer.external_id;
          return <article className="watch-card live" key={id}>
            <div className="card-rail"><span className="source-state live">France Travail</span><button className="save" onClick={() => toggleSave(id)} aria-label="Enregistrer l’offre" aria-pressed={saved.includes(id)}>{saved.includes(id) ? "★" : "☆"}</button></div>
            <div className="card-meta">{offer.publication_date && <time dateTime={offer.publication_date}>{day.format(new Date(offer.publication_date))}</time>}<span>{offer.location_label_original}</span></div>
            <h2>{offer.title_original}</h2><p>{[offer.employer_name_original, offer.contract_type_original, offer.working_time_original, offer.salary_original, offer.experience_original].filter(Boolean).join(" · ")}</p>
            {offer.air_km != null && offer.latitude != null && offer.longitude != null
              ? <EmploymentDistance key={`${offer.latitude},${offer.longitude}`} latitude={offer.latitude} longitude={offer.longitude} airKm={offer.air_km} townHall={offer.distance_basis === "mairie" ? offer.reference_commune : null} />
              : <div className={styles.distance}>Distance inconnue</div>}
            <div className="card-footer"><span>Réf. {offer.external_id}</span><a href={offerUrl(offer)} target="_blank" rel="noreferrer">Consulter l’offre</a></div>
          </article>;
        })}</div>{pager}</>}
    </section>
  </div>;
}
