// Mairie, 178 route de Cocumont. Point cartographique de l’Annuaire de l’administration.
export const origin = { latitude: 44.48102, longitude: -0.001815 };

export const searchKeys = ["q", "place", "department", "contract", "hours", "experience", "sector", "salary", "minimum", "days", "zone", "sort", "rome", "contracts", "experiences"] as const;
export type EmploymentFilters = Record<typeof searchKeys[number], string>;

export const emptySearch: EmploymentFilters = { q: "", place: "", department: "", contract: "", hours: "", experience: "", sector: "", salary: "", minimum: "", days: "", zone: "", sort: "", rome: "", contracts: "", experiences: "" };
export const roadRadii = [10, 20, 30, 50] as const;
export const salaryUnits = ["hour", "month", "year"];
export const zoneOptions = [...roadRadii.map(n => `road${n}`), "outside30", ...roadRadii.map(n => `air${n}`), "unknown"];

export function parseEmploymentSearch(params: URLSearchParams): (Omit<EmploymentFilters, "contracts" | "experiences"> & { contracts: string[]; experiences: string[] }) | null {
  const filters = { ...emptySearch };
  for (const key of searchKeys) filters[key] = (params.get(key) || "").trim();
  const choices = { hours: ["full", "part", "unknown"], experience: ["D", "E", "S", "unknown"],
    salary: ["shown", "unknown", ...salaryUnits], days: ["1", "3", "7", "14", "30"], zone: zoneOptions, sort: ["near"] };
  for (const [key, values] of Object.entries(choices)) {
    const value = filters[key as keyof typeof choices];
    if (value && !values.includes(value)) return null;
  }
  if (filters.minimum && (!salaryUnits.includes(filters.salary) || !/^\d{1,9}([.,]\d{1,2})?$/.test(filters.minimum))) return null;
  const contracts = [...new Set((filters.contracts || filters.contract).split(",").filter(Boolean))];
  const experiences = [...new Set((filters.experiences || filters.experience).split(",").filter(Boolean))];
  if (!contracts.every(value => value.length <= 100) || contracts.length > 30 ||
      !experiences.every(value => choices.experience.includes(value)) ||
      (filters.rome && !/^[A-Z][0-9]{4}$/.test(filters.rome))) return null;
  return { ...filters, contracts, experiences };
}

export function normalizedTerms(value: string): string[] {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/œ/g, "oe").split(/[\s\p{Pd}'’]+/u).filter(Boolean);
}
