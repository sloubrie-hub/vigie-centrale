import type { JobOfferWithSourceRecord, JsonValue, UpsertJobOfferFromSourceInput } from "./job-offer-types.ts";

export type FranceTravailOffer = {
  id: string;
  intitule: string;
  description?: string;
  dateCreation?: string;
  typeContrat?: string;
  typeContratLibelle?: string;
  experienceLibelle?: string;
  qualificationLibelle?: string;
  dureeTravailLibelle?: string;
  dureeTravailLibelleConverti?: string;
  romeCode?: string;
  romeLibelle?: string;
  salaire?: { libelle?: string; [key: string]: unknown };
  lieuTravail?: {
    libelle?: string;
    codePostal?: string;
    commune?: string;
    latitude?: number;
    longitude?: number;
    [key: string]: unknown;
  };
  entreprise?: { nom?: string; [key: string]: unknown };
  origineOffre?: { urlOrigine?: string; [key: string]: unknown };
  [key: string]: unknown;
};

export type JobOfferUpsert = (
  input: UpsertJobOfferFromSourceInput,
) => Promise<JobOfferWithSourceRecord>;

const SENSITIVE_RAW_KEY = /^(?:access_?token|authorization|client_?id|client_?secret|headers?|oauth)$/i;
export const FRANCE_TRAVAIL_PAGE_SIZE = 150;
// France Travail accepts offsets through 3000, including the final 3000-3149 range.
const LAST_SEARCH_OFFSET = 3000;

export function createFranceTravailSearches(): URLSearchParams[] {
  return [
    new URLSearchParams({ departement: "47", sort: "1" }),
    new URLSearchParams({ commune: "47277", distance: "30", sort: "1" }),
  ];
}

export function franceTravailOfferUrl(offer: FranceTravailOffer): string {
  return offer.origineOffre?.urlOrigine
    || `https://candidat.francetravail.fr/offres/recherche/detail/${offer.id}`;
}

export function deduplicateFranceTravailOffers(
  payloads: Array<{ resultats: FranceTravailOffer[] }>,
): FranceTravailOffer[] {
  return [...new Map(
    payloads.flatMap((data) => data.resultats).map((offer) => [offer.id, offer]),
  ).values()];
}

class MarketChanged extends Error {}

type SearchPage = { resultats?: unknown; contentRange?: string | null; status?: number };
type FranceTravailPageFetcher = (params: URLSearchParams) => Promise<SearchPage | null>;

const apiDate = (seconds: number) => new Date(seconds * 1000).toISOString().replace(".000Z", "Z");

export async function collectFranceTravailSearch(
  search: URLSearchParams,
  fetchPage: FranceTravailPageFetcher,
  { pageSize = FRANCE_TRAVAIL_PAGE_SIZE } = {},
): Promise<FranceTravailOffer[]> {
  if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > FRANCE_TRAVAIL_PAGE_SIZE) {
    throw new Error("Pagination France Travail : taille de page invalide");
  }

  async function readWindow(params: URLSearchParams, from: number, until: number): Promise<FranceTravailOffer[]> {
    const offers = new Map<string, FranceTravailOffer>();
    let expected: number | null = null;
    let pivot: number | null = null;

    for (let start = 0; start <= LAST_SEARCH_OFFSET; start += pageSize) {
      const range = `${start}-${start + pageSize - 1}`;
      const request = new URLSearchParams(params);
      request.set("range", range);
      const page = await fetchPage(request);
      const rows = page === null ? [] : page.resultats;
      if (!Array.isArray(rows)) throw new Error(`Pagination France Travail : réponse invalide pour ${range}`);
      if (rows.length > pageSize) throw new Error(`Pagination France Travail : ${rows.length} résultats pour une plage de ${pageSize}`);
      const header = page?.contentRange?.trim();
      if (header && !(rows.length === 0 && /^(?:[\w-]+\s+)?\*\/0$/i.test(header))) {
        const match = /^(?:[\w-]+\s+)?(\d+)-(\d+)\/(\d+|\*)$/i.exec(header);
        if (!match || Number(match[1]) !== start || Number(match[2]) !== start + rows.length - 1) {
          throw new Error(`Pagination France Travail : plage incohérente pour ${range}`);
        }
        if (match[3] !== "*") {
          const total = Number(match[3]);
          if (total < start + rows.length || (expected !== null && expected !== total)) throw new MarketChanged("Le total France Travail a changé pendant la collecte");
          expected = total;
        }
      } else if (page?.status === 206) {
        throw new Error(`Pagination France Travail : Content-Range absent pour ${range}`);
      }
      const previousSize = offers.size;
      for (const offer of rows) {
        if (typeof offer?.id !== "string" || !offer.id.trim() || typeof offer.intitule !== "string" || !offer.intitule.trim()) {
          throw new Error(`Pagination France Travail : offre invalide pour ${range}`);
        }
        offers.set(offer.id, offer);
      }
      if (start === 0 && rows.length) pivot = Math.floor(Date.parse(rows[rows.length - 1].dateCreation) / 1000);
      if (expected !== null && expected > LAST_SEARCH_OFFSET + pageSize) break;
      if (rows.length < pageSize || (expected !== null && start + rows.length === expected)) {
        if (expected !== null && offers.size !== expected) throw new MarketChanged("Le nombre d’identifiants France Travail diffère du total annoncé");
        return [...offers.values()];
      }
      if (offers.size === previousSize) throw new Error("Pagination France Travail : page répétée");
    }

    // Overlap at the shared second so fractional creation timestamps cannot fall between windows.
    if (until - from < 2) throw new Error("France Travail : fenêtre d’une seconde saturée, collecte incomplète");
    const middle = pivot !== null && pivot > from && pivot < until ? pivot : Math.floor((from + until) / 2);
    const newer = new URLSearchParams(params);
    newer.set("minCreationDate", apiDate(middle));
    const older = new URLSearchParams(params);
    older.set("maxCreationDate", apiDate(middle));
    const result = deduplicateFranceTravailOffers([
      { resultats: await readWindow(newer, middle, until) },
      { resultats: await readWindow(older, from, middle) },
    ]);
    if (expected !== null && result.length !== expected) throw new MarketChanged("France Travail : total incohérent après découpage par date");
    return result;
  }

  try {
    return await readWindow(search, 0, Math.ceil(Date.now() / 1000));
  } catch (error) {
    if (!(error instanceof MarketChanged)) throw error;
    return readWindow(search, 0, Math.ceil(Date.now() / 1000));
  }
}

function optionalText(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}

function validDate(value: unknown): string | null {
  if (typeof value !== "string" || Number.isNaN(Date.parse(value))) return null;
  return new Date(value).toISOString();
}

function validCoordinate(value: unknown, minimum: number, maximum: number): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= minimum && value <= maximum
    ? value
    : null;
}

function sanitizeRawValue(value: unknown): JsonValue {
  if (value === null || typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (Array.isArray(value)) return value.map(sanitizeRawValue);
  if (typeof value === "object") {
    return Object.fromEntries(Object.entries(value)
      .filter(([key, nested]) => nested !== undefined && !SENSITIVE_RAW_KEY.test(key))
      .map(([key, nested]) => [key, sanitizeRawValue(nested)]));
  }
  return null;
}

export function toJobOfferUpsertInput(
  offer: FranceTravailOffer,
  observedAt: string,
): UpsertJobOfferFromSourceInput {
  return {
    observedAt,
    offer: {
      titleOriginal: offer.intitule,
      descriptionOriginal: optionalText(offer.description),
      contractTypeOriginal: optionalText(offer.typeContratLibelle) ?? optionalText(offer.typeContrat),
      salaryOriginal: optionalText(offer.salaire?.libelle),
      experienceOriginal: optionalText(offer.experienceLibelle),
      qualificationOriginal: optionalText(offer.qualificationLibelle),
      workingTimeOriginal: optionalText(offer.dureeTravailLibelleConverti)
        ?? optionalText(offer.dureeTravailLibelle),
      publicationDate: validDate(offer.dateCreation),
      employerNameOriginal: optionalText(offer.entreprise?.nom),
      locationLabelOriginal: optionalText(offer.lieuTravail?.libelle),
      postalCode: optionalText(offer.lieuTravail?.codePostal),
      inseeCode: optionalText(offer.lieuTravail?.commune),
      latitude: validCoordinate(offer.lieuTravail?.latitude, -90, 90),
      longitude: validCoordinate(offer.lieuTravail?.longitude, -180, 180),
      romeCodeOriginal: optionalText(offer.romeCode),
      romeTitleOriginal: optionalText(offer.romeLibelle),
      active: true,
    },
    source: {
      sourceId: "france-travail",
      externalId: offer.id,
      sourceUrl: franceTravailOfferUrl(offer),
      rawPayload: sanitizeRawValue(offer),
    },
  };
}

export async function persistFranceTravailOffers(
  offers: FranceTravailOffer[],
  observedAt: string,
  upsert: JobOfferUpsert,
  concurrency = 10,
): Promise<void> {
  const failures: unknown[] = [];
  let cursor = 0;
  const workerCount = Math.min(Math.max(1, Math.trunc(concurrency)), offers.length);
  const workers = Array.from({ length: workerCount }, async () => {
    while (cursor < offers.length) {
      const offer = offers[cursor++];
      try {
        await upsert(toJobOfferUpsertInput(offer, observedAt));
      } catch (error) {
        failures.push(error);
      }
    }
  });
  await Promise.allSettled(workers);
  if (failures.length > 0) {
    throw new Error(`Persistance structurée France Travail : ${failures.length} offre(s) en échec`);
  }
}
