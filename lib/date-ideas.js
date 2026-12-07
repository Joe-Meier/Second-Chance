// Real backup-date ideas for a US ZIP code.
//
// One lookup: geocode the ZIP (Geocoding API), then find a coffee spot and a
// park next to it, a cinema, and a day trip about an hour out (Places API
// (New), Nearby Search). Only "Pro" fields are requested, so every Places call
// bills as Nearby Search Pro. If anything is missing or fails, that card falls
// back to the sample idea, so the page always has three plans to show.
//
// Google's terms don't allow caching Places content, so results are never
// cached. Only the ZIP's coordinates are kept in memory (allowed for 30 days).

import { templateLines, claudeLines } from "./lines.js";

export const SLOTS = [
  { id: "coffee", day: "Mon, Feb 15", time: "11:00 AM", title: "Coffee and a walk", sample: "Somewhere new. Phones in pockets." },
  { id: "movie", day: "Mon, Feb 15", time: "7:30 PM", title: "Movie night", sample: "Their pick. No phones." },
  { id: "trip", day: "Sat, Feb 20", time: "2:00 PM", title: "A day trip", sample: "Somewhere an hour away you both want to see." },
];

const PLACES_URL = "https://places.googleapis.com/v1/places:searchNearby";
const GEOCODE_URL = "https://maps.googleapis.com/maps/api/geocode/json";
// Pro-tier fields only. Adding rating or userRatingCount would bill every call as Enterprise.
const FIELD_MASK = [
  "places.id",
  "places.displayName",
  "places.shortFormattedAddress",
  "places.location",
  "places.googleMapsUri",
  "places.primaryType",
  "places.businessStatus",
].join(",");

const COFFEE_TYPES = ["coffee_shop", "cafe"];
const PARK_TYPES = ["park"];
const CINEMA_TYPES = ["movie_theater"];
const TRIP_TYPES = [
  "tourist_attraction", "state_park", "national_park", "hiking_area", "botanical_garden",
  "museum", "zoo", "aquarium", "historical_landmark", "wildlife_park", "vineyard", "winery",
  "observation_deck",
];
// About an hour's drive: search circles centered 70 km out in four directions,
// then keep places 40 to 120 km from the ZIP.
const TRIP_CENTER_KM = 70;
const TRIP_RADIUS_M = 30000;
const TRIP_MIN_KM = 40;
const TRIP_MAX_KM = 120;

const GOOGLE_TIMEOUT_MS = 6000;
const GEO_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const geoCache = new Map();

export function parseZip(input) {
  const zip = String(input ?? "").trim();
  return /^\d{5}$/.test(zip) ? zip : null;
}

export function sampleIdeas() {
  return SLOTS.map(({ id, day, time, title, sample }) => ({ id, day, time, title, line: sample, places: [] }));
}

// Returns { status, body } for the HTTP layer.
export async function getDateIdeas(zipInput, { env = process.env, fetchImpl = fetch, anthropicClient } = {}) {
  const zip = parseZip(zipInput);
  if (!zip) return { status: 400, body: { error: "invalid_zip", message: "A ZIP code is five digits." } };

  const key = env.GOOGLE_MAPS_API_KEY;
  if (!key) return { status: 200, body: { source: "sample", zip, ideas: sampleIdeas() } };

  let found;
  try {
    found = await findPlaces(zip, { key, fetchImpl });
  } catch (err) {
    console.error(`date-ideas: Google lookup failed for ${zip}: ${err.message}`);
    return { status: 200, body: { source: "sample", zip, degraded: true, ideas: sampleIdeas() } };
  }
  if (!found) return { status: 404, body: { error: "zip_not_found", zip, ideas: sampleIdeas() } };

  const facts = {
    area: found.area,
    coffee: { cafe: found.cafe?.name ?? null, park: found.park?.name ?? null },
    movie: { cinema: found.cinema?.name ?? null },
    trip: { place: found.trip?.name ?? null, miles: found.trip?.miles ?? null },
  };
  const lines = { ...templateLines(facts) };
  if (env.ANTHROPIC_API_KEY && env.DATE_IDEAS_CLAUDE !== "off") {
    Object.assign(lines, await claudeLines(facts, { client: anthropicClient }));
  }

  const placesFor = {
    coffee: [found.cafe, found.park],
    movie: [found.cinema],
    trip: [found.trip],
  };
  const ideas = SLOTS.map(({ id, day, time, title, sample }) => {
    const places = placesFor[id].filter(Boolean).map(({ name, address, mapsUrl }) => ({ name, address, mapsUrl }));
    return { id, day, time, title, line: (places.length && lines[id]) || sample, places };
  });

  const real = ideas.some((idea) => idea.places.length);
  return {
    status: 200,
    body: real
      ? { source: "google", zip, area: found.area, attribution: "Google Maps", ideas }
      : { source: "sample", zip, area: found.area, ideas: sampleIdeas() },
  };
}

export async function findPlaces(zip, { key, fetchImpl }) {
  const geo = await geocodeZip(zip, { key, fetchImpl });
  if (!geo) return null;
  const search = (opts) => nearby({ ...opts, key, fetchImpl });

  const coffeeAndWalk = (async () => {
    const cafe = first(await searchWider(search, geo, COFFEE_TYPES, [2500, 10000]));
    const parkCenter = cafe ? cafe.location : geo;
    const park = first(await searchWider(search, parkCenter, PARK_TYPES, [1500, 6000]));
    return { cafe, park };
  })();
  const cinema = (async () => first(await searchWider(search, geo, CINEMA_TYPES, [15000, 40000])))();
  const trip = pickTrip(zip, geo, search);

  // One card failing (say, a bad search for day trips) shouldn't sink the other two.
  // If all three fail, it's the key or the quota, so let the caller fall back.
  const settled = await Promise.allSettled([coffeeAndWalk, cinema, trip]);
  const failed = settled.filter((s) => s.status === "rejected");
  if (failed.length === settled.length) throw failed[0].reason;
  for (const f of failed) console.error(`date-ideas: one search failed for ${zip}: ${f.reason?.message}`);
  const [cw, cin, tr] = settled.map((s) => (s.status === "fulfilled" ? s.value : null));
  return { area: geo.area, cafe: cw?.cafe ?? null, park: cw?.park ?? null, cinema: cin, trip: tr };
}

async function geocodeZip(zip, { key, fetchImpl }) {
  const hit = geoCache.get(zip);
  if (hit && Date.now() - hit.at < GEO_TTL_MS) return hit.geo;

  const url = `${GEOCODE_URL}?components=${encodeURIComponent(`country:US|postal_code:${zip}`)}&key=${encodeURIComponent(key)}`;
  const res = await fetchImpl(url, { signal: AbortSignal.timeout(GOOGLE_TIMEOUT_MS) });
  if (!res.ok) throw new Error(`Geocoding HTTP ${res.status}`);
  const data = await res.json();
  if (data.status === "ZERO_RESULTS") return null;
  if (data.status !== "OK") throw new Error(`Geocoding ${data.status}${data.error_message ? `: ${data.error_message}` : ""}`);

  const result = data.results?.[0];
  const loc = result?.geometry?.location;
  if (!loc) return null;
  const area = String(result.formatted_address || "")
    .replace(/,?\s*USA$/, "")
    .replace(new RegExp(`\\s*${zip}\\b`), "")
    .trim();
  const geo = { lat: loc.lat, lng: loc.lng, area: area || null };
  geoCache.set(zip, { geo, at: Date.now() });
  return geo;
}

async function nearby({ key, fetchImpl, center, radius, types, max = 10 }) {
  const res = await fetchImpl(PLACES_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Goog-Api-Key": key, "X-Goog-FieldMask": FIELD_MASK },
    body: JSON.stringify({
      includedTypes: types,
      maxResultCount: max,
      rankPreference: "POPULARITY",
      languageCode: "en",
      regionCode: "US",
      locationRestriction: { circle: { center: { latitude: center.lat, longitude: center.lng }, radius } },
    }),
    signal: AbortSignal.timeout(GOOGLE_TIMEOUT_MS),
  });
  if (!res.ok) {
    let detail = "";
    try { detail = (await res.json())?.error?.status ?? ""; } catch {}
    throw new Error(`Places HTTP ${res.status} ${detail}`.trim());
  }
  const data = await res.json();
  return (data.places ?? [])
    .filter((p) => (p.businessStatus ?? "OPERATIONAL") === "OPERATIONAL" && p.displayName?.text)
    .map((p) => ({
      id: p.id,
      name: p.displayName.text,
      address: p.shortFormattedAddress ?? null,
      mapsUrl: p.googleMapsUri ?? null,
      location: p.location ? { lat: p.location.latitude, lng: p.location.longitude } : null,
    }));
}

async function searchWider(search, center, types, radii) {
  for (const radius of radii) {
    const places = await search({ center, radius, types });
    if (places.length) return places;
  }
  return [];
}

async function pickTrip(zip, geo, search) {
  const bearings = [0, 90, 180, 270];
  const results = await Promise.all(
    bearings.map((b) => search({ center: offset(geo, TRIP_CENTER_KM, b), radius: TRIP_RADIUS_M, types: TRIP_TYPES, max: 5 })),
  );
  const candidates = results
    .map((places) =>
      places
        .filter((p) => p.location)
        .map((p) => ({ ...p, km: distanceKm(geo, p.location) }))
        .find((p) => p.km >= TRIP_MIN_KM && p.km <= TRIP_MAX_KM),
    )
    .filter(Boolean);
  if (!candidates.length) return null;
  // Same ZIP, same pick, so the page doesn't reshuffle on every click.
  const pick = candidates[hash(zip) % candidates.length];
  return { ...pick, miles: Math.max(5, Math.round((pick.km * 0.621371) / 5) * 5) };
}

function first(places) {
  return places[0] ?? null;
}

export function distanceKm(a, b) {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

export function offset({ lat, lng }, km, bearingDeg) {
  const rad = Math.PI / 180;
  const d = km / 6371;
  const brg = bearingDeg * rad;
  const lat1 = lat * rad;
  const lng1 = lng * rad;
  const lat2 = Math.asin(Math.sin(lat1) * Math.cos(d) + Math.cos(lat1) * Math.sin(d) * Math.cos(brg));
  const lng2 = lng1 + Math.atan2(Math.sin(brg) * Math.sin(d) * Math.cos(lat1), Math.cos(d) - Math.sin(lat1) * Math.sin(lat2));
  return { lat: lat2 / rad, lng: ((lng2 / rad + 540) % 360) - 180 };
}

function hash(s) {
  let h = 0;
  for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return h;
}

export function _clearGeoCache() {
  geoCache.clear();
}
