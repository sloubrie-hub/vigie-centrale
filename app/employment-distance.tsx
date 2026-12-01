"use client";

import { useState } from "react";
import { origin } from "../lib/employment-search";
import styles from "./employment-filters.module.css";

const km = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 1 });
type Destination = { latitude: number; longitude: number; airKm: number; townHall: string | null };
const routes = new Map<string, { km: number; minutes: number }>();

export default function EmploymentDistance({ latitude, longitude, airKm, townHall }: Destination) {
  const point = `${longitude},${latitude}`;
  const [route, setRoute] = useState(routes.get(point));
  const [state, setState] = useState<"idle" | "reading" | "failed">("idle");
  async function calculate() {
    const known = routes.get(point);
    if (known) { setRoute(known); return; }
    setState("reading");
    const params = new URLSearchParams({ resource: "bdtopo-osrm", start: `${origin.longitude},${origin.latitude}`,
      end: point, profile: "car", optimization: "shortest", distanceUnit: "meter", timeUnit: "minute",
      getSteps: "false", geometryFormat: "polyline" });
    try {
      const response = await fetch(`https://data.geopf.fr/navigation/itineraire?${params}`, { signal: AbortSignal.timeout(10000) });
      if (!response.ok) throw new Error();
      const data = await response.json();
      if (data.distanceUnit !== "meter" || data.timeUnit !== "minute" || !Number.isFinite(data.distance) || !Number.isFinite(data.duration)
        || data.distance < 0 || data.duration < 0) throw new Error();
      const value = { km: data.distance / 1000, minutes: Math.round(data.duration) };
      routes.set(point, value); setRoute(value); setState("idle");
    } catch { setState("failed"); }
  }
  const maps = new URL("https://www.google.com/maps/dir/");
  maps.search = new URLSearchParams({ api: "1", origin: `${origin.latitude},${origin.longitude}`, destination: `${latitude},${longitude}`, travelmode: "driving" }).toString();
  return <div className={styles.distance}>
    <span>{km.format(airKm)} km à vol d’oiseau · {townHall ? `estimation jusqu’à la mairie de ${townHall}` : "point France Travail"}</span>
    <span aria-live="polite">{route ? `${km.format(route.km)} km en voiture · ${route.minutes} min environ (trajet le plus court, IGN)`
      : <button className={styles.reset} onClick={calculate} disabled={state === "reading"}>{state === "reading" ? "Calcul du trajet…" : state === "failed" ? "Trajet indisponible · Réessayer" : "Calculer le trajet routier"}</button>}</span>
    <a href={maps.toString()} target="_blank" rel="noreferrer">Voir l’itinéraire sur la carte</a>
  </div>;
}
