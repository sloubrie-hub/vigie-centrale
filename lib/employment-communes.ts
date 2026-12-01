import gironde from "./mairies-33.json" with { type: "json" };
import lotEtGaronne from "./mairies-47.json" with { type: "json" };

// API Découpage administratif (Licence Ouverte), consultée le 1er décembre 2026.
// https://geo.api.gouv.fr/departements/{code}/communes?fields=nom,code,codesPostaux,mairie
const points = Object.fromEntries([...gironde, ...lotEtGaronne].map(place => [place.code, place]));
const aliases: Record<string, string | null> = {};
function add(key: string, code: string) {
  if (key in aliases && aliases[key] !== code) aliases[key] = null;
  else aliases[key] = code;
}
for (const place of Object.values(points)) {
  const department = place.code.slice(0, 2);
  const name = place.name.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/œ/g, "oe");
  // France Travail also spells Saint/Sainte as ST/STE and sometimes omits the article.
  for (const variant of [name, name.replace(/^(le |la |les |l['’])/, ""), name.replace(/\bsaint(e)?(?=[ -])/g, (_, e) => e ? "ste" : "st")]) {
    add(department + ":" + variant.replace(/[^a-z0-9]/g, ""), place.code);
  }
  for (const postal of place.post) add("cp:" + postal, place.code);
}
// Ambiguous names and shared postcodes never select a municipality on their own.
export const communeReference = JSON.stringify({ points, aliases });
