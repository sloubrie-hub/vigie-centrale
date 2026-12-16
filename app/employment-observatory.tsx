"use client";

import { useEffect, useState } from "react";
import styles from "./employment-filters.module.css";

type Role = { code: string; label: string };
type Movement = Role & { recent: number; previous: number };
type Statistics = {
  checkedAt: string; total: number; unknownRole: number; checkedDays: number;
  territorial: boolean; lastAttemptFailed: boolean;
  top: Array<Role & { count: number }>; rises: Movement[]; falls: Movement[];
  monthly: Array<{ month: string; count: number | null; checked_days: number }>;
  salaries: Array<{ unit: "year" | "month" | "hour"; count: number; median: number }>;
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

export default function EmploymentObservatory({ criteria, refresh }: { criteria: string; refresh: number }) {
  const [months, setMonths] = useState("6");
  // Sorting changes the list presentation, not any aggregate.
  const filters = new URLSearchParams(criteria);
  filters.delete("sort");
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
          {data.top.length ? <ol>{data.top.map(row => <li key={row.code}>{row.label} <strong>{number.format(row.count)}</strong></li>)}</ol>
            : <p>Aucun métier ROME renseigné pour ce lot et ces filtres.</p>}
          {data.unknownRole > 0 && <p>{number.format(data.unknownRole)} annonces sans code ROME, hors classement.</p>}
        </section>
        <section><h3>Salaires annoncés</h3>
          {data.salaries.length ? <ul>{data.salaries.map(row => <li key={row.unit}>
            <strong>{euros.format(row.median)} / {periods[row.unit]}</strong> · {number.format(row.count)} annonces comparables
          </li>)}</ul> : <p>Aucun montant exploitable pour ces filtres.</p>}
          <p>Médiane du bas des fourchettes en euros, par unité. Les montants nets et les unités indéterminées sont exclus. Pas de conversion entre unités.</p>
        </section>
      </div>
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
      <p><strong>Saisonnalité :</strong> une seule hausse ne suffit pas. L’observatoire n’infère pas de saison de recrutement sans historique comparable sur plusieurs années.</p>
    </>}
  </section>;
}
