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
const number = new Intl.NumberFormat("fr-FR");
const signed = new Intl.NumberFormat("fr-FR", { signDisplay: "always" });
const euros = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR", maximumFractionDigits: 2 });
const monthLabel = new Intl.DateTimeFormat("fr-FR", { month: "short", year: "numeric", timeZone: "UTC" });
const dateTime = new Intl.DateTimeFormat("fr-FR", { dateStyle: "long", timeStyle: "short", timeZone: "Europe/Paris" });
const periods = { hour: "heure", month: "mois", year: "an" };

function Changes({ title, rows }: { title: string; rows: Movement[] }) {
  return <section><h3>{title}</h3>{rows.length ?
    <ol>{rows.map(row => <li key={row.code}>{row.label} <strong>{signed.format(row.recent - row.previous)}</strong> ({row.previous} → {row.recent})</li>)}</ol>
    : <p>Aucune variation dans les métiers ayant au moins cinq annonces sur les deux périodes réunies.</p>}</section>;
}

export default function EmploymentObservatory({ criteria, refresh, lot, onRole }: { criteria: string; refresh: number; lot:string; onRole:(code:string)=>void }) {
  const [months, setMonths] = useState("6");
  // Sorting changes the list presentation, not any aggregate.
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
    }, 200);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [key, refresh]);
  const current = result?.key === key && result.refresh === refresh ? result : null;
  const data = current?.data;
  const max = Math.max(1, ...(data?.monthly.map(row => row.count ?? 0) ?? []));
  return <section className={styles.panel} aria-labelledby="titre-observatoire">
    <div className={styles.heading}>
      <h2 id="titre-observatoire">Observatoire du marché local</h2>
      <label className={styles.field}>Historique des publications
        <select value={months} onChange={e => setMonths(e.target.value)}>
          {[3, 6, 12].map(value => <option key={value} value={value}>{value} derniers mois</option>)}
        </select>
      </label>
    </div>
    <p>Les indicateurs suivent les filtres ci-dessus. Ils comptent des annonces France Travail distinctes, pas des embauches. Le filtre de date s’applique au dernier lot ; l’historique suit la période choisie ici.</p>
    {!current && <p role="status">Calcul des statistiques…</p>}
    {current?.error && <p role="alert">{current.error}</p>}
    {data && <>
      <p><strong>{number.format(data.total)} annonces</strong> dans le dernier lot correspondant aux filtres · collecte du {dateTime.format(new Date(data.checkedAt))}.</p>
      {data.lastAttemptFailed && <p role="status">La tentative la plus récente a échoué. Les chiffres utilisent le dernier lot réussi.</p>}
      {!data.territorial && <p role="status">Ancien lot de couverture partielle : ne pas comparer au périmètre actuel.</p>}
      <div className={styles.grid}>
        <section><h3>Les 10 métiers les plus présents</h3>
          {data.top.length ? <ol>{data.top.map(row => <li key={row.code}><button className={styles.reset} onClick={() => onRole(row.code)}>{row.label}</button> <strong>{number.format(row.count)}</strong></li>)}</ol>
            : <p>Aucun métier ROME renseigné pour ce lot et ces filtres.</p>}
          {data.unknownRole > 0 && <p>{number.format(data.unknownRole)} annonces sans code ROME, hors classement.</p>}
        </section>
        <section><h3>Salaires annoncés</h3>
          {data.salaries.length ? <ul>{data.salaries.map(row => <li key={row.unit}>
            <strong>{euros.format(row.median)} / {periods[row.unit]}</strong> · {number.format(row.count)} annonces comparables
            {row.p25 != null && row.p75 != null && <small> · moitié centrale : {euros.format(row.p25)} à {euros.format(row.p75)}</small>}
          </li>)}</ul> : <p>Aucun montant exploitable pour ces filtres.</p>}
          {typeof data.comparableSalaries === "number" && <p>{number.format(data.comparableSalaries)} offres avec un montant comparable sur {number.format(data.total)} dans cette sélection.</p>}
          <p>Médiane du bas des fourchettes en euros, par unité. Les montants nets et les unités indéterminées sont exclus. Pas de conversion entre unités. La moitié centrale n’est affichée qu’à partir de 10 annonces comparables dans une unité.</p>
        </section>
      </div>
      <div className={styles.grid}><section><h3>Contrats des annonces</h3>
        <ul>{data.contractBreakdown.map(row => <li key={row.label}>{contractNames[row.label] ?? row.label} · <strong>{number.format(row.count)}</strong></li>)}</ul>
      </section><Compare key={key} criteria={key} baseline={data} /></div>
      <section><h3>Nouvelles annonces, par mois de publication</h3>
        <p>Offres retrouvées dans le corpus depuis le 1er décembre 2026, hors journée de la dernière collecte. Un mois sans couverture n’est pas un zéro. Le nombre de jours collectés mesure la couverture, pas l’exhaustivité de France Travail.</p>
        <table className={styles.statisticsTable}>
          <thead><tr><th scope="col">Mois</th><th scope="col">Annonces observées</th><th scope="col">Jours collectés</th></tr></thead>
          <tbody>{data.monthly.map(row => <tr key={row.month}>
            <th scope="row">{monthLabel.format(new Date(row.month + "-01T00:00:00Z"))}</th>
            <td>{row.count === null ? "Non couvert" : <><meter aria-label="Volume relatif" min={0} max={max} value={row.count} /> {number.format(row.count)}</>}</td>
            <td>{row.checked_days}</td>
          </tr>)}</tbody>
        </table>
      </section>
      <section><h3>Les plus fortes variations</h3>
        <p>Dates de publication : 28 jours complets contre les 28 précédents, à territoire constant. Classement en nombre d’annonces, pas en pourcentage.</p>
        {data.checkedDays < 56 ? <p>Comparaison masquée : {data.checkedDays} jours de collecte comparable sur 56.</p>
          : <div className={styles.grid}><Changes title="Hausses" rows={data.rises} /><Changes title="Baisses" rows={data.falls} /></div>}
      </section>
      {data.skills ? <EmploymentSkillComparison data={data.skills} /> : <p>
        {data.skillsReadFailed ? "Référentiel de compétences temporairement indisponible."
          : filters.get("rome") ? "Cette fiche n’a pas été trouvée dans le millésime ROME disponible."
            : "Sélectionne un métier ROME pour comparer sa fiche aux compétences indiquées dans les annonces filtrées."}</p>}
      <p><strong>Saisonnalité :</strong> une seule hausse ne suffit pas. L’observatoire n’infère pas de saison de recrutement sans historique comparable sur plusieurs années.</p>
    </>}
  </section>;
}

const contractNames: Record<string,string> = { MIS:"Intérim", SAI:"Saisonnier", unknown:"Non renseigné" };
function Compare({ criteria, baseline }: { criteria:string; baseline:Statistics }) {
  const params = new URLSearchParams(criteria);
  const road = /^road(10|20|30|50)$/.exec(params.get("zone") ?? "");
  const unit = params.get("salary");
  const salaryStep = unit === "year" ? 1000 : unit === "hour" ? 1 : 100;
  const sliderCeiling = unit === "year" ? 120000 : unit === "hour" ? 75 : 6500;
  const [dimension, setDimension] = useState<"salary"|"distance">("salary");
  const [amount, setAmount] = useState(params.get("minimum") || "2500");
  const [distance, setDistance] = useState(road?.[1] || "30");
  const [result, setResult] = useState<Statistics|null>(null);
  const [error,setError] = useState("");
  const [busy,setBusy] = useState(false);
  const request = useRef<AbortController|null>(null);
  useEffect(() => () => request.current?.abort(), []);
  function clear() { request.current?.abort(); setResult(null); setError(""); setBusy(false); }
  async function compare() {
    clear();
    const controller = new AbortController(); request.current = controller;
    if (dimension === "distance") params.set("zone", `road${distance}`);
    else {
      if (unit !== "hour" && unit !== "month" && unit !== "year") {
        setError("Choisis d’abord une unité de salaire dans les filtres de la recherche A."); return;
      }
      if (!/^\d{1,9}([.,]\d{1,2})?$/.test(amount)) { setError("Saisis un montant valide."); return; }
      params.set("minimum", amount);
    }
    setBusy(true);
    try {
      const response = await fetch("/api/emploi?" + params, { cache:"no-store", signal:controller.signal });
      if (response.status === 409) throw new Error("Une nouvelle collecte est disponible. Actualise la liste avant de comparer.");
      if (!response.ok) throw new Error("Comparaison temporairement indisponible.");
      const other = await response.json() as Statistics;
      if (other.lot !== baseline.lot) throw new Error("Les deux résultats doivent provenir du même lot.");
      if (!controller.signal.aborted) setResult(other);
    } catch (e) {
      if (!controller.signal.aborted) setError(e instanceof Error ? e.message : "Comparaison indisponible.");
    } finally { if (!controller.signal.aborted) setBusy(false); }
  }
  return <section><h3>Comparer deux scénarios</h3><p>A reprend tes filtres. Change un seul critère pour B ; le reste reste identique.</p>
    <div className={styles.grid}>
      <label className={styles.field}>Critère de B<select value={dimension} onChange={event => { clear(); setDimension(event.target.value === "distance" ? "distance" : "salary"); }}>
        <option value="salary">Minimum de salaire</option><option value="distance">Périmètre en voiture</option>
      </select></label>
      {dimension === "salary" ? <label className={styles.field}>Minimum annoncé de B {unit === "month" ? "(€ / mois)" : unit === "year" ? "(€ / an)" : unit === "hour" ? "(€ / heure)" : "(choisis d’abord une unité en A)"}<input type="number" min="0" max="999999999" step=".01" value={amount} onChange={event => { clear(); setAmount(event.target.value); }} />
          {(unit === "month" || unit === "year" || unit === "hour") && <input type="range" min="0"
            aria-label="Glissière du salaire minimum de B" max={Math.max(sliderCeiling, Math.ceil(Number(amount || 0) / salaryStep) * salaryStep || 0)}
            value={Number(amount || 0)} step={salaryStep} onChange={event => { clear(); setAmount(event.target.value); }} />}
        </label>
        : <label className={styles.field}>Distance routière de B<select value={distance} onChange={event => { clear(); setDistance(event.target.value); }}>
          {[10,20,30,50].map(n => <option value={n} key={n}>{n} km</option>)}</select></label>}
    </div>
    <button className={styles.reset} type="button" onClick={compare} disabled={busy}>{busy ? "Comparaison en cours…" : "Comparer au même lot"}</button>
    {error && <p role="alert">{error}</p>}
    {result && <div aria-live="polite">
      <p><strong>A : {number.format(baseline.total)} · B : {number.format(result.total)} · Écart net : {signed.format(result.total - baseline.total)}</strong> annonces.</p>
      <p>Métiers les plus présents en B : {result.top.length ? result.top.map(row => `${row.label} (${number.format(row.count)})`).join(", ") : "aucun métier renseigné"}.</p>
    </div>}
  </section>;
}
