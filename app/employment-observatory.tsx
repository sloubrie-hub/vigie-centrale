"use client";

import { useEffect, useRef, useState } from "react";
import EmploymentSkillComparison from "./employment-skills";
import type { EmploymentSkills } from "../lib/employment-skills.ts";
import styles from "./employment-filters.module.css";

type Role = { code: string; label: string };
type Movement = Role & { recent: number; previous: number };
type Statistics = {
  skills?: EmploymentSkills | null; skillsReadFailed?: boolean;
  lot: string; contractBreakdown: { label:string; count:number }[];
  checkedAt: string; total: number; comparableSalaries?: number; unknownRole: number; checkedDays: number;
  territorial: boolean; lastAttemptFailed: boolean;
  top: Array<Role & { count: number }>; rises: Movement[]; falls: Movement[];
  monthly: Array<{ month: string; count: number | null; checked_days: number }>;
  salaries: Array<{ unit: "year" | "month" | "hour"; count: number; median: number; p25?: number | null; p75?: number | null }>;
};
type View = "overview" | "compare" | "skills";
type Scenario = { zone?: string; salary?: string; minimum?: string };
const number = new Intl.NumberFormat("fr-FR");
const signed = new Intl.NumberFormat("fr-FR", { signDisplay: "always" });
const euros = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR", maximumFractionDigits: 2 });
const monthLabel = new Intl.DateTimeFormat("fr-FR", { month: "short", year: "2-digit", timeZone: "UTC" });
const dateTime = new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Paris" });
const percent = new Intl.NumberFormat("fr-FR", { style: "percent", maximumFractionDigits: 0 });
const periods: Record<string,string> = { hour: "heure", month: "mois", year: "an" };
const contractNames: Record<string,string> = { MIS:"Intérim", SAI:"Saisonnier", DDI:"CDD d’insertion", DIN:"CDI intérimaire", LIB:"Profession libérale", unknown:"Non renseigné" };
const fmt = (n: number) => number.format(n);
const fraction = (n: number, limit: number) => `${100*Math.max(0, Math.min(1, n/Math.max(1,limit)))}%`;
const choices: { id:View; label:string; icon:string }[] = [
  { id:"overview", label:"Vue d’ensemble", icon:"◫" },
  { id:"compare", label:"Comparer", icon:"⇄" },
  { id:"skills", label:"Compétences", icon:"◎" },
];

function Changes({ title, rows }: { title: string; rows: Movement[] }) {
  return <section><h4>{title}</h4>{rows.length ?
    <ol className={styles.plainList}>{rows.map(row => <li key={row.code}>{row.label} <strong>{signed.format(row.recent - row.previous)}</strong> <span>({row.previous} → {row.recent})</span></li>)}</ol>
    : <p>Aucune variation sur les métiers ayant au moins cinq annonces au total.</p>}</section>;
}

export default function EmploymentObservatory({ criteria, refresh, lot, onRole, onApply, view, setView }: {
  criteria:string; refresh:number; lot:string; onRole:(code:string)=>void; onApply:(filters:Scenario)=>void;
  view:View; setView:(view:View)=>void;
}) {
  const [months, setMonths] = useState("6");
  const [showAll, setShowAll] = useState(false);
  const filters = new URLSearchParams(criteria);
  filters.delete("sort");
  filters.set("lot", lot);
  filters.set("view", "stats");
  filters.set("months", months);
  const key = filters.toString();
  const [result, setResult] = useState<{ key: string; refresh: number; data?: Statistics; error?: string }>();
  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const response = await fetch("/api/emploi?" + key, { cache: "no-store", signal: controller.signal });
        const body = await response.json();
        if (!response.ok) throw new Error(body.error || "Statistiques indisponibles.");
        if (!controller.signal.aborted) setResult({ key, refresh, data: body });
      } catch (e) {
        if (!controller.signal.aborted) setResult({ key, refresh, error: e instanceof Error ? e.message : "Statistiques indisponibles." });
      }
    }, 170);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [key, refresh]);
  const current = result?.key === key && result.refresh === refresh ? result : null;
  const data = current?.data;
  const monthlyMax = Math.max(1, ...(data?.monthly.map(row => row.count ?? 0) ?? []));
  const top = data?.top.slice(0, showAll ? 10 : 5) ?? [];
  const contracts = [...(data?.contractBreakdown ?? [])].sort((a,b) => b.count-a.count || a.label.localeCompare(b.label));
  const salaryUnit = filters.get("salary");
  const primarySalary = data?.salaries.find(row => row.unit === salaryUnit || (salaryUnit !== "year" && salaryUnit !== "hour" && row.unit === "month"));
  const skillMessage = data?.skillsReadFailed ? "Référentiel temporairement indisponible."
    : filters.get("rome") ? "Cette fiche n’a pas été trouvée dans le référentiel disponible." : "Choisis un métier dans les filtres pour voir sa fiche et la comparer aux annonces.";
  return <section id="emploi-observatoire" className={styles.observatory} aria-labelledby="titre-observatoire">
    <div className={styles.obsTitle}>
      <div><p className={styles.eyebrow}>France Travail · Analyse du marché</p><h2 id="titre-observatoire">Observatoire du marché local</h2></div>
      {data && <span className={styles.subtle}>Lot du {dateTime.format(new Date(data.checkedAt))}</span>}
    </div>
    <nav className={styles.viewNav} aria-label="Vues de l’observatoire">
      {choices.map(({id,label,icon}) => <button key={id} type="button" aria-pressed={view===id} onClick={() => setView(id)}><span aria-hidden="true">{icon}</span> {label}</button>)}
      <a href="#emploi-resultats">Voir les offres <span aria-hidden="true">↓</span></a>
    </nav>
    {!current && <div className={styles.state} role="status">Mise à jour des statistiques…</div>}
    {current?.error && <div className={styles.notice} role="alert">{current.error}</div>}
    {data && <>
      {data.lastAttemptFailed && <p className={styles.notice} role="status">Dernière tentative échouée. Les chiffres ci-dessous viennent du dernier lot réussi.</p>}
      {!data.territorial && <p className={styles.notice} role="status">Ancien lot partiel, non comparable au périmètre actuel.</p>}
      {view === "overview" && <>
        <div className={styles.metrics}>
          <div className={styles.metric}><span>Annonces dans la sélection</span><strong>{fmt(data.total)}</strong><small>Offres distinctes, pas des embauches</small></div>
          <div className={styles.metric}><span>{primarySalary ? `Médiane annoncée · ${periods[primarySalary.unit]}` : "Salaire annoncé"}</span><strong>{primarySalary ? euros.format(primarySalary.median) : "—"}</strong><small>{primarySalary ? `${fmt(primarySalary.count)} annonces comparables` : "Pas de montant dans l’unité de référence"}</small></div>
          <div className={styles.metric}><span>Montants comparables</span><strong>{data.total && data.comparableSalaries != null ? percent.format(data.comparableSalaries/data.total) : "—"}</strong><small>{fmt(data.comparableSalaries ?? 0)} sur {fmt(data.total)} annonces</small></div>
        </div>
        <div className={styles.dashboardGrid}>
          <section className={styles.analysisCard}>
            <div className={styles.cardHead}><div><h3>Métiers les plus présents</h3><p>Un clic filtre la liste sur ce métier.</p></div><span className={styles.pill}>Top {top.length || 5}</span></div>
            {top.length > 0 ? <ol className={styles.chartList}>{top.map(row => <li key={row.code}>
              <button type="button" className={styles.barButton} onClick={() => onRole(row.code)}><span>{row.label}</span><strong>{fmt(row.count)}</strong><span aria-hidden="true" className={styles.barTrack}><i style={{width:fraction(row.count, top[0].count)}} /></span></button>
            </li>)}</ol> : <p className={styles.state}>Aucun métier renseigné dans cette sélection.</p>}
            {data.top.length > 5 && <button className={styles.reset} type="button" onClick={() => setShowAll(!showAll)}>{showAll ? "Réduire à cinq métiers" : "Voir les dix métiers"}</button>}
            {data.unknownRole > 0 && <small className={styles.subtle}>{fmt(data.unknownRole)} annonces sans code ROME, hors classement.</small>}
          </section>
          <section className={styles.analysisCard}>
            <div className={styles.cardHead}><div><h3>Types de contrat</h3><p>Répartition des annonces filtrées.</p></div></div>
            {contracts.length ? <ul className={styles.chartList}>{contracts.slice(0, 6).map(row => <li key={row.label} className={styles.barLine}><span>{contractNames[row.label] ?? row.label}</span><strong>{fmt(row.count)} <small>· {percent.format(row.count/Math.max(1,data.total))}</small></strong><span aria-hidden="true" className={styles.barTrack}><i style={{width:fraction(row.count, data.total)}} /></span></li>)}</ul> : <p className={styles.state}>Aucun contrat à afficher.</p>}
            {contracts.length > 6 && <details className={styles.inlineDetails}><summary>Voir les autres contrats</summary><ul className={styles.plainList}>{contracts.slice(6).map(row => <li key={row.label}>{contractNames[row.label] ?? row.label} <strong>{fmt(row.count)}</strong></li>)}</ul></details>}
          </section>
          <section className={styles.analysisCard}>
            <div className={styles.cardHead}><div><h3>Publications au fil des mois</h3><p>Pas de données avant le début de la couverture.</p></div>
              <label className={styles.field}><span className={styles.srOnly}>Historique des publications</span><select value={months} onChange={e => setMonths(e.target.value)}>{[3,6,12].map(value => <option key={value} value={value}>{value} mois</option>)}</select></label>
            </div>
            <div className={styles.trend} style={{gridTemplateColumns:`repeat(${data.monthly.length || 1}, minmax(0,1fr))`}} aria-hidden="true">
              {data.monthly.map(row => <div key={row.month}><span>{row.count==null ? "·" : fmt(row.count)}</span><div className={styles.columnTrack} data-missing={row.count==null}><i style={{height:row.count==null ? "100%" : fraction(row.count,monthlyMax)}} /></div><small>{monthLabel.format(new Date(row.month+"-01T00:00:00Z"))}</small></div>)}
            </div>
            <details className={styles.inlineDetails}><summary>Lire les chiffres et la couverture</summary>
              <p>Mois en cours partiel. Historique comparable depuis décembre 2026 ; non couvert ≠ zéro. Les jours collectés ne mesurent pas l’exhaustivité.</p>
              <table className={styles.statisticsTable}><thead><tr><th>Mois</th><th>Annonces</th><th>Jours collectés</th></tr></thead><tbody>
              {data.monthly.map(row => <tr key={row.month}><th scope="row">{monthLabel.format(new Date(row.month+"-01T00:00:00Z"))}</th><td>{row.count == null ? "Non couvert" : fmt(row.count)}</td><td>{row.checked_days}</td></tr>)}</tbody></table>
            </details>
          </section>
          <section className={styles.analysisCard}>
            <div className={styles.cardHead}><div><h3>Salaires annoncés</h3><p>Médiane du bas des fourchettes.</p></div></div>
            {data.salaries.length ? <dl className={styles.salaryRows}>{data.salaries.map(row => <div key={row.unit}><dt>Par {periods[row.unit]} <small>· {fmt(row.count)} annonces</small></dt><dd><strong>{euros.format(row.median)}</strong>{row.p25 != null && row.p75 != null && <small>Moitié centrale : {euros.format(row.p25)} à {euros.format(row.p75)}</small>}</dd></div>)}</dl> : <p className={styles.state}>Pas de montant comparable.</p>}
            <details className={styles.inlineDetails}><summary>Comment ces montants sont calculés</summary><p>Montants nets et unités inconnues exclus, sans conversion. Fourchette centrale affichée à partir de dix annonces par unité.</p></details>
          </section>
        </div>
        <details className={styles.analysisCard+" "+styles.inlineDetails}><summary>Hausses, baisses et saisonnalité</summary>
          <p>28 jours complets contre les 28 précédents, à territoire constant. Une hausse ponctuelle n’est pas une saison.</p>
          {data.checkedDays < 56 ? <p>{data.checkedDays} jours de collecte comparable sur 56 : comparaison non affichée.</p>
            : <div className={styles.grid}><Changes title="Hausses" rows={data.rises} /><Changes title="Baisses" rows={data.falls} /></div>}
        </details>
      </>}
      {view === "compare" && <Compare key={key} criteria={key} baseline={data} onApply={onApply} />}
      {view === "skills" && (data.skills ? <EmploymentSkillComparison data={data.skills} /> : <div className={styles.state}>
        <h3>Compétences et savoir-être</h3><p>{skillMessage}</p>
        {!filters.get("rome") && <a className={styles.secondary} href="#emploi-recherche">Choisir un métier</a>}
      </div>)}
    </>}
  </section>;
}

function Compare({ criteria, baseline, onApply }: { criteria:string; baseline:Statistics; onApply:(filters:Scenario)=>void }) {
  const params = new URLSearchParams(criteria);
  const road = /^road(10|20|30|50)$/.exec(params.get("zone") ?? "");
  const unit = params.get("salary") ?? "";
  const salaryReady = !!periods[unit];
  const salaryStep = unit === "year" ? 1000 : unit === "hour" ? 1 : 100;
  const sliderCeiling = unit === "year" ? 120000 : unit === "hour" ? 75 : 6500;
  const [dimension, setDimension] = useState<"salary"|"distance">("salary");
  const [amount, setAmount] = useState(params.get("minimum") || (unit==="hour" ? "15" : unit==="year" ? "30000" : "2500"));
  const [distance, setDistance] = useState(road?.[1] || "30");
  const [result, setResult] = useState<Statistics|null>(null);
  const [error,setError] = useState("");
  const [busy,setBusy] = useState(false);
  const request = useRef<AbortController|null>(null);
  const scenario = dimension === "distance" ? {zone:`road${distance}`} : {minimum:amount};
  const aCriterion = dimension === "distance"
    ? road ? `≤ ${road[1]} km en voiture` : params.get("zone")==="outside30" ? "Au-delà de 30 km en voiture" : params.get("zone")==="unknown" ? "Distance inconnue" : params.get("zone")?.startsWith("air") ? `≤ ${params.get("zone")?.slice(3)} km à vol d’oiseau` : "Pas de limite de distance"
    : params.get("minimum") && salaryReady ? `≥ ${euros.format(Number(params.get("minimum")!.replace(",",".")))} / ${periods[unit]}` : salaryReady ? "Pas de minimum salarial" : "Pas d’unité salariale sélectionnée";
  useEffect(() => () => request.current?.abort(), []);
  function clear() { request.current?.abort(); setResult(null); setError(""); setBusy(false); }
  async function compare() {
    clear();
    const controller = new AbortController(); request.current = controller;
    if (dimension === "distance") params.set("zone", `road${distance}`);
    else {
      if (!salaryReady) return;
      if (!/^\d{1,9}([.,]\d{1,2})?$/.test(amount)) { setError("Saisis un montant valide."); return; }
      params.set("minimum", amount);
    }
    setBusy(true);
    try {
      const response = await fetch("/api/emploi?" + params, { cache:"no-store", signal:controller.signal });
      if (response.status === 409) throw new Error("Un nouveau lot est disponible. Actualise les offres puis relance la comparaison.");
      if (!response.ok) throw new Error("Comparaison temporairement indisponible.");
      const other = await response.json() as Statistics;
      if (other.lot !== baseline.lot) throw new Error("Les deux résultats doivent provenir du même lot.");
      if (!controller.signal.aborted) setResult(other);
    } catch (e) {
      if (!controller.signal.aborted) setError(e instanceof Error ? e.message : "Comparaison indisponible.");
    } finally { if (!controller.signal.aborted) setBusy(false); }
  }
  const delta = result ? result.total-baseline.total : 0;
  return <section className={styles.analysisCard} aria-labelledby="titre-comparaison">
    <div className={styles.cardHead}><div><h3 id="titre-comparaison">Comparer deux scénarios</h3><p>Un critère change dans B. Le lot et les autres filtres restent les mêmes.</p></div></div>
    <div className={styles.segment} aria-label="Critère comparé">
      <button type="button" aria-pressed={dimension==="salary"} onClick={() => { clear(); setDimension("salary"); }}>Salaire minimum</button>
      <button type="button" aria-pressed={dimension==="distance"} onClick={() => { clear(); setDimension("distance"); }}>Distance en voiture</button>
    </div>
    <div className={styles.scenarioGrid}>
      <div className={styles.scenario}><span className={styles.pill}>A · Filtres actuels</span><p>{aCriterion}</p><strong>{fmt(baseline.total)}</strong><small>annonces</small></div>
      <div className={styles.scenario}><span className={styles.pill}>B · Critère ajusté</span>
      {dimension === "salary" ? salaryReady ? <>
        <label className={styles.field}>Minimum annoncé de B (€ / {periods[unit]})<input type="number" min="0" max="999999999" step=".01" value={amount} onChange={event => { clear(); setAmount(event.target.value); }} /></label>
        <input type="range" min="0" aria-label="Glissière du salaire minimum de B" max={Math.max(sliderCeiling, Math.ceil(Number(amount || 0) / salaryStep) * salaryStep || 0)} value={Number(amount || 0)} step={salaryStep} onChange={event => { clear(); setAmount(event.target.value); }} />
        </> : <p>Choisis d’abord une unité pour comparer des montants de même nature. <button className={styles.secondary} type="button" onClick={() => onApply({salary:"month"})}>Choisir €/mois pour A</button></p>
      : <label className={styles.field}>Distance routière de B<select value={distance} onChange={event => { clear(); setDistance(event.target.value); }}>{[10,20,30,50].map(n => <option value={n} key={n}>{n} km</option>)}</select></label>}
      {result && <><strong>{fmt(result.total)}</strong><small>annonces</small></>}
      </div>
    </div>
    <div className={styles.actions}><button className={styles.primary} type="button" onClick={compare} disabled={busy || (dimension==="salary" && !salaryReady)}>{busy ? "Comparaison en cours…" : "Comparer au même lot"}</button></div>
    {error && <p className={styles.notice} role="alert">{error}</p>}
    {result && <div className={styles.compareResult} aria-live="polite">
      <p><strong>{signed.format(delta)} {Math.abs(delta)===1 ? "annonce" : "annonces"}</strong> <span>· Écart net entre A et B</span></p>
      <ul className={styles.tags}>{result.top.slice(0,5).map(row => <li key={row.code}>{row.label} <b>{fmt(row.count)}</b></li>)}</ul>
      <button type="button" className={styles.secondary} onClick={() => { onApply(scenario); window.location.hash = "emploi-resultats"; }}>Voir les offres du scénario B ↓</button>
    </div>}
  </section>;
}
