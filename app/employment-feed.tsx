"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { emptySearch, normalizedTerms, roadRadii, salaryUnits, type EmploymentFilters } from "../lib/employment-search";
import EmploymentPublicFeeds from "./employment-public-feeds";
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

function RolePicker({roles,value,onChange}:{roles:{code:string;label:string}[];value:string;onChange:(code:string)=>void}) {
  const panel = useRef<HTMLDetailsElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setSearch] = useState("");
  const name = roles.find(role=>role.code===value)?.label ?? value;
  const words = normalizedTerms(query);
  const matches = roles.filter(role => {
    const candidate = normalizedTerms(role.label+" "+role.code).join(" ");
    return words.every(word => candidate.includes(word));
  }).sort((a,b)=>a.label.localeCompare(b.label,"fr"));
  function choose(code:string) {
    onChange(code); setSearch("");
    if (panel.current) { panel.current.open=false; panel.current.querySelector("summary")?.focus(); }
  }
  return <div className={styles.field}><span id="emploi-rome-label">Métier</span><details className={styles.multi} ref={panel} onToggle={event=>{if(event.currentTarget.open)inputRef.current?.focus();}}
    onKeyDown={event=>{if(event.key==="Escape" && panel.current?.open){panel.current.open=false;panel.current.querySelector("summary")?.focus();}}}>
    <summary aria-labelledby="emploi-rome-label emploi-rome-value"><span id="emploi-rome-value" title={name || "Tous les métiers"}>{name || "Tous les métiers"}</span></summary>
    <div className={styles.dropBody}><input ref={inputRef} className={styles.roleSearch} type="search" value={query} aria-label="Rechercher un métier ROME"
      placeholder="Intitulé ou code ROME" onChange={event=>setSearch(event.target.value)} />
      <button type="button" onClick={()=>choose("")} aria-pressed={!value}>Tous les métiers</button>
      {matches.slice(0,14).map(role=><button type="button" key={role.code} aria-pressed={value===role.code} onClick={()=>choose(role.code)}>{role.label} <small>{role.code}</small></button>)}
      {!matches.length && <small>{roles.length ? "Aucun métier ne correspond." : "Les métiers sont disponibles après le chargement des annonces."}</small>}
      {matches.length>14 && <small>{number.format(matches.length)} métiers. Saisis quelques lettres pour affiner.</small>}
    </div>
  </details></div>;
}

export default function EmploymentFeed({ query, clearQuery, saved, toggleSave }: {
  query: string; clearQuery: () => void; saved: (number | string)[]; toggleSave: (id: string) => void;
}) {
  const [view, setView] = useState<"overview"|"compare"|"skills">("overview");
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
    return <div className={styles.field}><span id={`emploi-${key}-label`}>{label}</span><details className={styles.multi}><summary aria-labelledby={`emploi-${key}-label emploi-${key}-value`}><span id={`emploi-${key}-value`}>{current.length ? `${current.length} sélectionné${current.length > 1 ? "s" : ""}` : (key === "contracts" ? "Tous les contrats" : "Toutes les expériences")}</span></summary>
      <fieldset><legend className={styles.srOnly}>{label}</legend>{values.map(option => <label key={option.value}>
        <input type="checkbox" checked={current.includes(option.value)} onChange={event => update(key,
          (event.target.checked ? [...current, option.value] : current.filter(value => value !== option.value)).join(","))} /> {option.label}
      </label>)}</fieldset></details></div>;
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
  const roleLabel = facets?.roles?.find(role => role.code === filters.rome)?.label ?? filters.rome;
  const chips: {key:keyof EmploymentFilters; label:string}[] = [];
  if (query.trim()) chips.push({key:"q", label:query.trim()});
  if (filters.rome) chips.push({key:"rome", label:roleLabel});
  if (filters.place) chips.push({key:"place", label:filters.place});
  if (filters.zone) chips.push({key:"zone", label:filters.zone === "unknown" ? "Distance inconnue" : filters.zone === "outside30" ? "Au-delà de 30 km en voiture" : filters.zone.startsWith("road") ? `≤ ${filters.zone.slice(4)} km en voiture` : `≤ ${filters.zone.slice(3)} km à vol d’oiseau`});
  if (filters.contracts) chips.push({key:"contracts", label:filters.contracts.split(",").map(value => value==="alternance" ? "Alternance" : contractLabels[value] ?? value).join(" + ")});
  if (filters.salary) chips.push({key:"salary", label:filters.minimum ? `≥ ${number.format(Number(filters.minimum.replace(",",".")))} € / ${units[filters.salary]}` : filters.salary === "unknown" ? "Sans montant" : filters.salary === "shown" ? "Montant indiqué" : `Salaire par ${units[filters.salary]}`});
  if (filters.department) chips.push({key:"department", label:departmentLabels[filters.department] ?? filters.department});
  if (filters.sector) chips.push({key:"sector", label:filters.sector==="unknown" ? "Secteur non renseigné" : filters.sector});
  if (filters.hours) chips.push({key:"hours", label:filters.hours==="full" ? "Temps plein" : filters.hours==="part" ? "Temps partiel" : "Horaires non renseignés"});
  if (filters.experiences) chips.push({key:"experiences", label:filters.experiences.split(",").map(v=>({D:"Débutant accepté",E:"Expérience exigée",S:"Expérience souhaitée",unknown:"Expérience non renseignée"}[v]??v)).join(" + ")});
  if (filters.days) chips.push({key:"days", label:filters.days==="1" ? "Dernières 24 h" : `${filters.days} derniers jours`});
  return <div className={`content ${styles.employment}`}>
    <section className={styles.masthead}>
      <div><p className={styles.eyebrow}>Vigie Centrale <span aria-hidden="true">/</span> Emploi</p><h1>Le marché local de l’emploi</h1>
      <p>Lot-et-Garonne et environs de Saint-Sauveur-de-Meilhan côté Gironde, selon la couverture de collecte France Travail.</p>
      <div className={styles.actions}><a className={styles.primary} href="#emploi-recherche">Explorer les offres</a><a className={styles.heroLink} href="#emploi-observatoire" onClick={()=>setView("compare")}>Comparer deux scénarios <span aria-hidden="true">↗</span></a><a className={styles.heroLink} href="#emploi-autres-sources">Autres sources ↓</a></div></div>
      {data && <div className={styles.heroKpi}><span>Dernier lot France Travail</span><strong>{number.format(data.collected)}</strong><small>annonces distinctes</small></div>}
    </section>
    <section className={styles.panel+" "+styles.searchPanel} aria-labelledby="emploi-recherche">
      <div className={styles.heading}><div><p className={styles.eyebrow}>Sélection</p><h2 id="emploi-recherche">Affiner les offres France Travail</h2></div><div className={styles.actions}><a href="#emploi-resultats" className={styles.secondary}>{result ? `Voir ${number.format(result.total)} offres` : "Voir les offres"} ↓</a><button className={styles.reset} onClick={reset} disabled={!criteria}>Réinitialiser</button></div></div>
      <div className={styles.filters}>
        <label className={styles.field}>Commune ou code postal<input type="search" value={filters.place} onChange={event => update("place", event.target.value)} placeholder="Ex. Marmande, 47200" /></label>
        {select("zone", "Distance", "Toutes les distances", <>
          <optgroup label="En voiture · zone estimée par l’IGN">{roadRadii.map(n => choice(`road${n}`, `Jusqu’à ${n} km en voiture`))}{choice("outside30", "Au-delà de 30 km en voiture")}</optgroup>
          <optgroup label="À vol d’oiseau">{roadRadii.map(n => choice(`air${n}`, `Jusqu’à ${n} km à vol d’oiseau`))}</optgroup>
          {choice("unknown", "Distance inconnue")}</>)}
        {multi("contracts", "Contrats", [...new Set([...(facets?.contracts ?? ["CDD", "CDI", "MIS"]), "alternance"])].map(value => ({ value, label: value === "alternance" ? "Alternance" : contractLabels[value] ?? value })))}
        <RolePicker roles={facets?.roles ?? []} value={filters.rome} onChange={code => update("rome",code)} />
        {select("salary", "Rémunération", "Toutes", <>{choice("shown", "Montant indiqué")}{choice("hour", "Salaire horaire")}{choice("month", "Salaire mensuel")}{choice("year", "Salaire annuel")}{choice("unknown", "Sans montant indiqué")}</>)}
        {salaryUnits.includes(filters.salary) && <label className={styles.field}>Minimum annoncé (€ / {units[filters.salary]})<input type="number" min="0" max="999999999" step="0.01" value={filters.minimum} placeholder="Sans minimum" onChange={e => { if (!e.target.value || e.target.validity.valid) update("minimum", e.target.value); }} /><small>Bas de la fourchette, même unité.</small></label>}
      </div>
      {chips.length > 0 && <div className={styles.filterChips} aria-label="Filtres actifs">{chips.map(item => <button key={item.key}
        type="button" aria-label={`Retirer le filtre ${item.label}`} onClick={()=>item.key==="q" ? clearQuery() : update(item.key,"")}>{item.label} <span aria-hidden="true">×</span></button>)}</div>}
      <details className={styles.advanced}><summary>Plus de critères</summary><div className={styles.filters}>
        {select("department", "Département", "Tous les départements", (facets?.departments ?? ["33", "47"]).map(d => choice(d, departmentLabels[d] ?? d)))}
        {select("sector", "Secteur d’activité", "Tous les secteurs", <>{(facets?.sectors ?? []).map(s => choice(s, s))}{choice("unknown", "Non renseigné")}</>)}
        {select("hours", "Temps de travail", "Tous les horaires", <>{choice("full", "Temps plein")}{choice("part", "Temps partiel")}{choice("unknown", "Non renseigné")}</>)}
        {multi("experiences", "Expérience", [{value:"D",label:"Débutant accepté"},{value:"S",label:"Expérience souhaitée"},{value:"E",label:"Expérience exigée"},{value:"unknown",label:"Non renseignée"}])}
        {select("days", "Date de publication", "Toutes les dates", <>{choice("1", "Dernières 24 heures")}{[3,7,14,30].map(n => choice(String(n), `${n} derniers jours`))}</>)}
      </div></details>
      <details className={styles.info}><summary>Comment les distances sont-elles calculées ?</summary>
        <p>Les distances partent de la mairie de Saint-Sauveur-de-Meilhan. Vigie utilise le point fourni par France Travail quand il est renseigné. À défaut, elle prend la mairie de la commune identifiée dans l’offre comme point de repère. L’adresse de travail peut différer.</p>
        <p>La zone en voiture est estimée par l’IGN. Sur chaque fiche localisée, « Calculer le trajet routier » donne le kilométrage du trajet le plus court en voiture vers le point indiqué.</p>
        {data && <p>{number.format(data.sourceLocated)} offres avec un point France Travail · {number.format(data.located - data.sourceLocated)} situées par la mairie · {number.format(data.collected - data.located)} sans localisation suffisante.</p>}
      </details>
    </section>
    {data && <EmploymentObservatory criteria={criteria} refresh={refresh} lot={data.lot} view={view} setView={setView}
      onApply={patch => setFilters(current => ({...current, ...patch}))} onRole={code => update("rome", code)} />}
    <section id="emploi-resultats" className={styles.results} aria-label="Résultats de recherche">
      <div className={styles.resultBar}><div><p className={styles.eyebrow}>Annonces à consulter</p><div aria-live="polite">{result ? <><strong>{number.format(result.total)} {result.total === 1 ? "offre" : "offres"}</strong>{(criteria && result.total !== result.collected) ? ` sur ${number.format(result.collected)}` : ""}</> : loading ? "Recherche en cours…" : ""}</div></div>
        {select("sort", "Trier par", "Plus récentes", choice("near", "Plus proches à vol d’oiseau"))}</div>
      <div className={styles.meta}>{data && <span>Collecte du {moment.format(new Date(data.checkedAt))}</span>}<button className={styles.reset} disabled={loading} onClick={() => setNavigation({ criteria, page: 1, lot: "", refresh: refresh + 1 })}>Actualiser la liste</button></div>
      {problem && <p className={styles.notice} role="alert">{problem}</p>}
      {result && <>
        {result.lastAttemptFailed && <p role="status">La dernière tentative de collecte a échoué. Les offres affichées proviennent du dernier passage réussi.</p>}
        {!result.territorial && <p>Cette collecte précède l’activation de la pagination territoriale. Sa couverture est partielle.</p>}
        {pager}
        {!result.total && <div className="empty"><p>Aucune offre ne correspond à ces critères.</p>{criteria && <button className={styles.reset} onClick={reset}>Afficher toutes les offres</button>}</div>}
        <div className={styles.offerFeed}>{result.offers.map(offer => {
          const id = "ft-" + offer.external_id;
          return <article className={styles.offerCard} key={id}>
            <div className="card-rail"><span className="source-state live">France Travail</span><button className="save" onClick={() => toggleSave(id)} aria-label="Enregistrer l’offre" aria-pressed={saved.includes(id)}>{saved.includes(id) ? "★" : "☆"}</button></div>
            <div className="card-meta">{offer.publication_date && <time dateTime={offer.publication_date}>{day.format(new Date(offer.publication_date))}</time>}<span>{offer.location_label_original}</span></div>
            <h2><a href={offerUrl(offer)} target="_blank" rel="noreferrer">{offer.title_original}</a></h2>
            {offer.employer_name_original && <p>{offer.employer_name_original}</p>}
            <ul className={styles.tags}>{[offer.contract_type_original, offer.working_time_original, offer.salary_original, offer.experience_original].filter(Boolean).map((tag,index)=><li key={index}>{tag}</li>)}</ul>
            {offer.air_km != null && offer.latitude != null && offer.longitude != null
              ? <EmploymentDistance key={`${offer.latitude},${offer.longitude}`} latitude={offer.latitude} longitude={offer.longitude} airKm={offer.air_km} townHall={offer.distance_basis === "mairie" ? offer.reference_commune : null} />
              : <div className={styles.distance}>Distance inconnue</div>}
            <div className="card-footer"><span>Réf. {offer.external_id}</span><a href={offerUrl(offer)} target="_blank" rel="noreferrer">Consulter l’offre</a></div>
          </article>;
        })}</div>{pager}</>}
    </section>
    <EmploymentPublicFeeds query={query} />
  </div>;
}
