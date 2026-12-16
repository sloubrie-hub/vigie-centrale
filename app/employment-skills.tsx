import type { EmploymentSkills } from "../lib/employment-skills.ts";
import styles from "./employment-filters.module.css";

const num = new Intl.NumberFormat("fr-FR");
type Skill = EmploymentSkills["other"][number];
const fmt = (n: number) => num.format(n);

function SkillTable({ skills, scope }: { skills: Skill[]; scope: string }) {
  return <ul className={styles.skillList} aria-label={scope}>
    {skills.map((row,index) => <li key={row.label+index}>
      <div><strong>{row.label}</strong>{row.principal && <span className={styles.pill}>Principale</span>}</div>
      <p>{row.offers ? `${fmt(row.offers)} mention${row.offers===1 ? "" : "s"}` : "Non repérée dans les annonces"}{row.required ? ` · ${fmt(row.required)} exigée${row.required===1 ? "" : "s"}` : ""}{row.desired ? ` · ${fmt(row.desired)} souhaitée${row.desired===1 ? "" : "s"}` : ""}</p>
      {row.examples.length>0 && <div className={styles.skillLinks}>{row.examples.map((e, i) => <a key={e.id} title={e.label}
        href={`https://candidat.francetravail.fr/offres/recherche/detail/${encodeURIComponent(e.id)}`}
        target="_blank" rel="noreferrer" aria-label={`Annonce ${e.id} : ${e.label}`}>Annonce {i+1} ↗</a>)}</div>}
    </li>)}
  </ul>;
}

export default function EmploymentSkillComparison({ data }: { data: EmploymentSkills }) {
  return <section className={styles.analysisCard} aria-labelledby="titre-competences">
    <div className={styles.cardHead}><div>
      <h3 id="titre-competences">Compétences : fiche ROME et annonces</h3>
      <p>{data.title} · {data.code}</p>
    </div><span className={styles.pill}>{fmt(data.covered)} sur {fmt(data.total)} annonces renseignées</span></div>
    <div className={styles.skillBrief}>
      {data.categories.map(group=><div key={group.label}><span>{group.label}</span><strong>{fmt(group.reference.filter(s=>s.offers>0).length)} <small>sur {fmt(group.reference.length)}</small></strong><small>repérées dans les annonces</small></div>)}
    </div>
    <div className={styles.skillGroups}>
      {data.categories.map(group => {
        const observed=group.reference.filter(skill=>skill.offers>0);
        const notObserved=group.reference.filter(skill=>!skill.offers);
        return (group.reference.length>0 && <details key={group.label} open={group.label==="savoir-faire" ? true : undefined}>
          <summary>{group.label[0].toUpperCase()+group.label.slice(1)} <span className={styles.pill}>{fmt(observed.length)} en commun</span></summary>
          {observed.length ? <SkillTable skills={observed} scope={group.label} /> : <p className={styles.subtle}>Aucun libellé identique repéré dans les annonces filtrées.</p>}
          {notObserved.length>0 && <details className={styles.inlineDetails}><summary>{fmt(notObserved.length)} de la fiche non repérées</summary>
            <SkillTable skills={notObserved} scope={`${group.label} non repérés`} /></details>}
        </details>);
      })}
      {data.other.length>0 && <details><summary>Autres libellés des annonces <span className={styles.pill}>{data.other.length}</span></summary>
        <p className={styles.subtle}>Libellés sans correspondance exacte. Certains peuvent désigner les mêmes compétences autrement.</p>
        <SkillTable skills={data.other} scope="Libellés sans correspondance exacte" />
      </details>}
    </div>
    <details className={styles.inlineDetails}><summary>Source et limites</summary><p>
      <a href="https://www.data.gouv.fr/datasets/repertoire-operationnel-des-metiers-et-des-emplois-rome">France Travail, ROME 4.0 v{data.version} ({data.published})</a>. Rapprochement par libellé normalisé des compétences structurées, sans analyse du texte libre. « Non repérée » ne signifie pas « non demandée ». Les annonces retirées peuvent ne plus être accessibles.
    </p></details>
  </section>;
}
