import gironde from "./mairies-33.json" with { type: "json" };
import lotEtGaronne from "./mairies-47.json" with { type: "json" };
import { origin, normalizedTerms } from "./employment-search.ts";
const places = { "33": gironde, "47": lotEtGaronne };
const simple = (value: string) => normalizedTerms(value).join(" ").replace(/\bste\b/g, "sainte").replace(/\bst\b/g, "saint");
const rad = Math.PI / 180;

export function mairieByLabel(label: string | null, department: "33"|"47") {
  if (!label) return null;
  const name = simple(label);
  const codes = label.match(/\b\d{5}\b/g) ?? [];
  const matches = places[department].filter(place => {
    const commune = simple(place.name);
    if (commune === name) return true;
    return codes.some(postal => place.post.includes(postal) && name.endsWith(" " + commune));
  });
  if (matches.length !== 1) return null;
  const place = matches[0];
  const h = Math.sin((place.lat-origin.latitude)*rad/2)**2 +
    Math.cos(place.lat*rad)*Math.cos(origin.latitude*rad)*Math.sin((place.lon-origin.longitude)*rad/2)**2;
  return 12742 * Math.asin(Math.sqrt(h));
}
