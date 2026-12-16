import { readFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";

const categories = ["savoir-faire", "savoirs", "savoir-être"] as const;
type Category = typeof categories[number];
type ReferenceIndex = {
  version: number; published: string;
  labels: Record<string, string>;
  roles: Record<string, [string, number[], number[], number[]]>;
};
type Offer = { id: string; competences: unknown; softSkills: unknown };
type Evidence = { id: string; label: string };
type Skill = {
  label: string; category: Category | "non classé"; principal: boolean;
  offers: number; required: number; desired: number; unspecified: number; examples: Evidence[];
};

let index: ReferenceIndex | undefined;
function reference() {
  // Do not download the data during a request. Version and snapshot travel with the deployment.
  return index ??= JSON.parse(gunzipSync(readFileSync(join(process.cwd(), "lib/data/rome-skills.json.gz"))).toString("utf8")) as ReferenceIndex;
}
function normalized(label: string) {
  return label.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/œ/g, "oe")
    .replace(/[^a-z0-9]+/g, " ").trim();
}

export function compareEmploymentSkills(code: string, rows: Offer[], total: number) {
  if (!/^[A-Z]\d{4}$/.test(code)) return null;
  const ref = reference();
  const role = ref.roles[code];
  if (!role) return null;
  const registry = new Map<string, Skill>();
  const byLabel = new Map<string, string[]>();
  role.slice(1).forEach((group, i) => {
    for (const id of group as number[]) {
      const cid = String(Math.abs(id));
      const key = `${i}:${cid}`;
      const label = ref.labels[cid];
      const normalizedLabel = normalized(label);
      registry.set(key, { label, category: categories[i], principal: id > 0,
        offers: 0, required: 0, desired: 0, unspecified: 0, examples: [] });
      byLabel.set(normalizedLabel, [...(byLabel.get(normalizedLabel) ?? []), key]);
    }
  });
  const external = new Map<string, Skill>();
  const unique = new Map<string, Offer[]>();
  for (const row of rows) {
    if (typeof row.id !== "string" || !/^[0-9A-Za-z._-]{1,48}$/.test(row.id)) continue;
    unique.set(row.id, [...(unique.get(row.id) ?? []), row]);
  }
  let covered = 0;
  for (const [id, offers] of unique) {
    const seen = new Map<Skill, { status: number; label: string }>();
    for (const offer of offers) {
      for (const [field, isSoft] of [[offer.competences, false], [offer.softSkills, true]] as const) {
        if (!Array.isArray(field)) continue;
        for (const entry of field) {
          const label = (typeof entry === "string" ? entry : entry?.libelle);
          if (typeof label !== "string" || label.length > 300) continue;
          const norm = normalized(label);
          if (!norm) continue;
          const candidates = (byLabel.get(norm) ?? []).filter(key => !isSoft || key.startsWith("2:"));
          // Exact, unambiguous or no match. A cross-category collision is not counted twice.
          if (candidates.length > 1) continue;
          let skill = candidates.length ? registry.get(candidates[0]) : undefined;
          if (!skill) {
            skill = external.get(norm);
            if (!skill) {
              skill = { label: label.trim(), category: isSoft ? "savoir-être" : "non classé", principal: false,
                offers: 0, required: 0, desired: 0, unspecified: 0, examples: [] };
              external.set(norm, skill);
            } else if (isSoft) skill.category = "savoir-être";
          }
          const requirement = typeof entry?.exigence === "string" ? normalized(entry.exigence) : "";
          const status = ["e", "exige", "exigee"].includes(requirement) ? 2 : ["s", "souhaite", "souhaitee"].includes(requirement) ? 1 : 0;
          if (!seen.has(skill) || seen.get(skill)!.status < status) seen.set(skill, { status, label: label.trim() });
        }
      }
    }
    if (seen.size) covered++;
    for (const [skill, { status, label }] of seen) {
      skill.offers++;
      if (status === 2) skill.required++;
      else if (status === 1) skill.desired++;
      else skill.unspecified++;
      if (skill.examples.length < 3) skill.examples.push({ id, label });
    }
  }
  const byFrequency = (a: Skill, b: Skill) => b.offers - a.offers || Number(b.principal) - Number(a.principal) || a.label.localeCompare(b.label, "fr");
  return { code, title: role[0], version: ref.version, published: ref.published, total, covered,
    categories: categories.map(label => ({ label, reference: [...registry.values()].filter(skill => skill.category === label).sort(byFrequency) })),
    other: [...external.values()].sort(byFrequency).slice(0, 30) };
}
export type EmploymentSkills = NonNullable<ReturnType<typeof compareEmploymentSkills>>;
