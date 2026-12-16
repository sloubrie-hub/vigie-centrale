"use client";
import { useEffect, useState } from "react";
import { normalizedTerms } from "../lib/employment-search";
import type { Dept, Provider, PublicOffer } from "../lib/public-employment-feeds";
import styles from "./employment-filters.module.css";

type Batch = {
  sources: { source: Provider; department: Dept; ok: boolean; usable: number; rejected: number | null }[];
  listings: {key: string; entries: PublicOffer[]}[];
};
const labels = { csp: "Choisir le service public", et: "Emploi-Territorial" };
const day = new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeZone: "Europe/Paris" });
const paris = new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", timeZone: "Europe/Paris" });
const pageSize = 18;

export default function EmploymentPublicFeeds({query}: {query: string}) {
  const [batch, setBatch] = useState<Batch | null>(null);
  const [error, setError] = useState(false);
  const [source, setSource] = useState<Provider|"">("");
  const [territory, setTerritory] = useState("local");
  const [page, setPage] = useState(1);
  const [retry, setRetry] = useState(0);
  const [terms, setTerms] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/emploi/sources", {signal: controller.signal}).then(async res => {
      if (!res.ok) throw new Error("Flux indisponibles");
      const data = await res.json() as Batch;
      if (!controller.signal.aborted) { setBatch(data); setError(false); }
    }).catch(() => { if (!controller.signal.aborted) setError(true); });
    return () => controller.abort();
  }, [retry]);
  const today = paris.format(new Date());
  const words = normalizedTerms([query, terms].join(" "));
  const selected = (batch?.listings ?? []).flatMap(group => {
    if (group.entries.some(offer => offer.closesOn && offer.closesOn < today)) return [];
    const candidates = group.entries.filter(offer => territory === "both" ||
      (territory === "47" && offer.department === "47") || (territory === "33" && offer.department === "33") ||
      (territory === "local" && (offer.department === "47" || (offer.airKm != null && offer.airKm <= 30))));
    const row = candidates.find(offer => (!source || offer.source === source) &&
      words.every(word => normalizedTerms([offer.title, offer.place, offer.category, offer.employer, offer.ref].join(" ")).some(term => term.includes(word))));
    return row ? [{key: group.key, row, links: group.entries.filter((o,i,all) => all.findIndex(entry => entry.url === o.url) === i)}] : [];
  });
  const pages = Math.max(1, Math.ceil(selected.length/pageSize));
  const index = Math.min(page, pages);
  const issues = batch?.sources.filter(feed => !feed.ok || (feed.rejected ?? 0) > 0) ?? [];

  return <section className={styles.panel} id="emploi-autres-sources" aria-labelledby="emploi-public-title">
    <div className={styles.heading}><div><p className={styles.eyebrow}>Sources complémentaires</p><h2 id="emploi-public-title">Offres dans la fonction publique</h2></div></div>
    <p>Dernières annonces des flux officiels. Elles ne couvrent pas toutes les offres actives et ne sont pas incluses dans les statistiques France Travail.</p>
    <div className={styles.filters}>
      <label className={styles.field}>Source<select value={source} onChange={event => {setSource(event.target.value as Provider|"");setPage(1);}}>
        <option value="">Tous les sites publics</option><option value="csp">{labels.csp}</option><option value="et">{labels.et}</option>
      </select></label>
      <label className={styles.field}>Zone<select value={territory} onChange={event => {setTerritory(event.target.value);setPage(1);}}>
        <option value="local">47 et Gironde à 30 km à vol d’oiseau</option><option value="47">Lot-et-Garonne (47)</option>
        <option value="33">Toute la Gironde (33)</option><option value="both">Les deux départements</option>
      </select></label>
      <label className={styles.field}>Mots-clés<input type="search" value={terms} placeholder="Intitulé, lieu, employeur…" onChange={event => {setTerms(event.target.value);setPage(1);}} /></label>
    </div>
    <p className={styles.meta}>Distance estimée depuis la mairie de Saint-Sauveur-de-Meilhan jusqu’à celle de la commune identifiée. Les offres girondines non localisables restent accessibles dans « Toute la Gironde ».</p>
    {issues.length > 0 && <p role="status">Couverture partielle : {issues.map(feed => `${labels[feed.source]} (${feed.department})`).join(", ")}.</p>}
    {error ? <p role="status">Les flux ne répondent pas pour le moment. <button className={styles.reset} onClick={() => {setError(false);setRetry(n => n+1);}}>Réessayer</button></p>
      : !batch ? <p role="status">Chargement des flux…</p> : <>
      <p role="status"><strong>{selected.length} {selected.length === 1 ? "annonce" : "annonces"}</strong>{selected.length ? "" : " dans ces flux avec ces critères."}</p>
      <div className={styles.offerFeed}>
        {selected.slice((index-1)*pageSize, index*pageSize).map(({key,row,links}) => <article className={styles.offerCard} key={key}>
          <div className="card-meta"><time dateTime={row.publishedAt}>{day.format(new Date(row.publishedAt))}</time><span>{row.place || (row.department === "47" ? "Lot-et-Garonne" : "Gironde")}</span></div>
          <h3><a href={row.url} target="_blank" rel="noreferrer">{row.title}</a></h3>
          {row.employer && <p>{row.employer}</p>}
          <ul className={styles.tags}>{[row.category, row.closesOn && `Date limite : ${day.format(new Date(row.closesOn))}`, row.airKm != null && `≈ ${Math.round(row.airKm)} km à vol d’oiseau`].filter(Boolean).map(tag => <li key={String(tag)}>{tag}</li>)}</ul>
          <div className="card-footer">{links.map(link => <a key={link.url} href={link.url} target="_blank" rel="noreferrer">{labels[link.source]}</a>)}</div>
        </article>)}
      </div>
      {pages > 1 && <nav className={styles.pager} aria-label="Pages des flux d’offres publiques">
        <button className="chip" disabled={index === 1} onClick={() => setPage(index-1)}>Précédente</button>
        <span>Page {index} sur {pages}</span>
        <button className="chip" disabled={index === pages} onClick={() => setPage(index+1)}>Suivante</button>
      </nav>}
    </>}
  </section>;
}
