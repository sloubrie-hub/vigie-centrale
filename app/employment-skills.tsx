import type { EmploymentSkills } from "../lib/employment-skills.ts";

const num = new Intl.NumberFormat("fr-FR");
type Skill = EmploymentSkills["other"][number];
const fmt = (n: number) => num.format(n);

function SkillTable({ skills, scope }: { skills: Skill[]; scope: string }) {
  return <table style={{ width: "100%", textAlign: "left" }}>
    <caption className="sr-only">{scope}</caption>
    <thead><tr><th scope="col">Compétence</th><th scope="col">Mentionnée</th><th scope="col">Exigée</th><th scope="col">Souhaitée</th><th scope="col">Exemples</th></tr></thead>
    <tbody>{skills.map(row => <tr key={row.label}>
      <th scope="row">{row.label}{row.principal ? " · principale" : ""}</th>
      <td>{row.offers ? fmt(row.offers) : "Non repérée"}</td>
      <td>{row.required || "—"}</td><td>{row.desired || "—"}</td>
      <td>{row.examples.map((e, i) => <a key={e.id} style={{ marginInlineEnd: "0.5rem", textDecoration: "underline" }}
        title={e.label}
        href={`https://candidat.francetravail.fr/offres/recherche/detail/${encodeURIComponent(e.id)}`}
        target="_blank" rel="noreferrer" aria-label={`Annonce ${e.id} : ${e.label}`}>{i + 1}</a>)}</td>
    </tr>)}</tbody>
  </table>;
}

export default function EmploymentSkillComparison({ data }: { data: EmploymentSkills }) {
  return <section aria-labelledby="titre-competences">
    <h3 id="titre-competences">Compétences : fiche ROME et annonces</h3>
    <p>{data.title} ({data.code}) · <a href="https://www.data.gouv.fr/datasets/repertoire-operationnel-des-metiers-et-des-emplois-rome">France Travail, ROME 4.0 v{data.version} ({data.published})</a>.</p>
    <p><strong>{fmt(data.covered)} sur {fmt(data.total)}</strong> annonces filtrées avec une compétence structurée repérée.
      Rapprochement par libellé identique après normalisation, sans analyse du texte libre.
      « Non repérée » ne signifie pas « non demandée ». Une mention n’est pas toujours marquée exigée ou souhaitée.</p>
    <p>Les exemples ouvrent les annonces d’origine ; une annonce retirée depuis la collecte peut ne plus être accessible.</p>
    {data.categories.map(group => group.reference.length > 0 && <details key={group.label}>
      <summary>{group.label[0].toUpperCase() + group.label.slice(1)} · {fmt(group.reference.filter(s => s.offers > 0).length)} en commun avec la fiche sur {fmt(group.reference.length)}</summary>
      <div style={{ overflowX: "auto" }}><SkillTable skills={group.reference} scope={group.label} /></div>
    </details>)}
    {data.other.length > 0 && <details>
      <summary>Autres libellés relevés dans les annonces</summary>
      <p>Jusqu’à 30 libellés sans correspondance exacte avec la fiche. Une formulation différente peut désigner la même compétence.</p>
      <div style={{ overflowX: "auto" }}><SkillTable skills={data.other} scope="Libellés sans correspondance exacte dans la fiche ROME" /></div>
    </details>}
  </section>;
}
