import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { getDateIdeas, offset, distanceKm, _clearGeoCache } from "../lib/date-ideas.js";
import { validLines } from "../lib/lines.js";

const HOME = { lat: 40.7177, lng: -73.9619 }; // 11249, Williamsburg

const place = (name, lat, lng, extra = {}) => ({
  id: `id-${name}`,
  displayName: { text: name, languageCode: "en" },
  shortFormattedAddress: `${name} St, Somewhere`,
  location: { latitude: lat, longitude: lng },
  googleMapsUri: `https://maps.google.com/?cid=${encodeURIComponent(name)}`,
  primaryType: "x",
  businessStatus: "OPERATIONAL",
  ...extra,
});

// A fake Google: answers by place type and search radius, and records every call.
function fakeGoogle({ geocode = "ok", placesStatus = 200 } = {}) {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    if (String(url).startsWith("https://maps.googleapis.com/maps/api/geocode/json")) {
      if (geocode === "none") return json({ status: "ZERO_RESULTS", results: [] });
      return json({
        status: "OK",
        results: [{ formatted_address: "Brooklyn, NY 11249, USA", geometry: { location: HOME } }],
      });
    }
    if (placesStatus !== 200) return json({ error: { status: "PERMISSION_DENIED" } }, placesStatus);
    const body = JSON.parse(init.body);
    const types = body.includedTypes;
    const { center, radius } = body.locationRestriction.circle;
    if (types.includes("coffee_shop")) {
      return json({ places: [place("Closed Cafe", 40.718, -73.96, { businessStatus: "CLOSED_PERMANENTLY" }), place("Devoción", 40.7163, -73.9645)] });
    }
    if (types.includes("park")) return json({ places: [place("McCarren Park", 40.7203, -73.9516)] });
    if (types.includes("movie_theater")) {
      // Nothing in the first, tighter circle, so the search has to widen.
      return json(radius <= 15000 ? {} : { places: [place("Nitehawk Cinema", 40.7161, -73.9622)] });
    }
    if (types.includes("tourist_attraction")) {
      if (center.latitude > HOME.lat + 0.3) return json({ places: [place("Storm King Art Center", 41.4251, -74.0596)] }); // north, ~79 km
      if (center.longitude > HOME.lng + 0.3) return json({ places: [place("Too Close Museum", 40.75, -73.9)] }); // east, under 40 km
      return json({});
    }
    throw new Error(`unexpected request ${url}`);
  };
  return { calls, fetchImpl };
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });
}

const KEY = { GOOGLE_MAPS_API_KEY: "test-key" };

beforeEach(() => _clearGeoCache());

test("rejects anything that isn't a five-digit ZIP", async () => {
  for (const zip of [undefined, "", "1124", "112490", "11a49", "11249; drop"]) {
    const { status, body } = await getDateIdeas(zip, { env: KEY, fetchImpl: () => assert.fail("no fetch") });
    assert.equal(status, 400, `zip ${zip}`);
    assert.equal(body.error, "invalid_zip");
  }
});

test("without a Google key it returns the sample ideas and calls nothing", async () => {
  const { status, body } = await getDateIdeas("11249", { env: {}, fetchImpl: () => assert.fail("no fetch") });
  assert.equal(status, 200);
  assert.equal(body.source, "sample");
  assert.deepEqual(body.ideas.map((i) => i.title), ["Coffee and a walk", "Movie night", "A day trip"]);
  assert.equal(body.ideas[0].line, "Somewhere new. Phones in pockets.");
});

test("finds a real cafe and park, cinema, and day trip", async () => {
  const g = fakeGoogle();
  const { status, body } = await getDateIdeas("11249", { env: KEY, fetchImpl: g.fetchImpl });
  assert.equal(status, 200);
  assert.equal(body.source, "google");
  assert.equal(body.area, "Brooklyn, NY");
  assert.equal(body.attribution, "Google Maps");

  const [coffee, movie, trip] = body.ideas;
  assert.equal(coffee.line, "Coffee at Devoción, then a walk around McCarren Park. Phones in pockets.");
  assert.deepEqual(coffee.places.map((p) => p.name), ["Devoción", "McCarren Park"]);
  assert.match(coffee.places[0].mapsUrl, /^https:\/\/maps\.google\.com\//);
  assert.equal(movie.line, "Nitehawk Cinema. Their pick. No phones.");
  assert.equal(trip.places[0].name, "Storm King Art Center"); // the 35 km museum is filtered out
  assert.match(trip.line, /^Storm King Art Center, about \d+ miles out\./);
  assert.deepEqual([coffee.day, coffee.time, trip.day, trip.time], ["Mon, Feb 15", "11:00 AM", "Sat, Feb 20", "2:00 PM"]);
});

test("asks Google for Pro-tier fields only and keeps the key out of logs and bodies", async () => {
  const g = fakeGoogle();
  await getDateIdeas("11249", { env: KEY, fetchImpl: g.fetchImpl });
  const placeCalls = g.calls.filter((c) => c.url.includes("places.googleapis.com"));
  // coffee 1 + park 1 + cinema 2 (widened) + trip 4
  assert.equal(placeCalls.length, 8);
  for (const c of placeCalls) {
    const mask = c.init.headers["X-Goog-FieldMask"];
    assert.ok(!/rating|userRatingCount|reviews|priceLevel|regularOpeningHours/.test(mask), mask);
    assert.equal(c.init.headers["X-Goog-Api-Key"], "test-key");
    assert.ok(!c.init.body.includes("test-key"));
  }
});

test("caches the ZIP's coordinates, not the places", async () => {
  const g = fakeGoogle();
  await getDateIdeas("11249", { env: KEY, fetchImpl: g.fetchImpl });
  await getDateIdeas("11249", { env: KEY, fetchImpl: g.fetchImpl });
  const geocodes = g.calls.filter((c) => c.url.includes("geocode")).length;
  const places = g.calls.filter((c) => c.url.includes("places.googleapis.com")).length;
  assert.equal(geocodes, 1);
  assert.equal(places, 16);
});

test("an unknown ZIP is a 404 with the samples attached", async () => {
  const g = fakeGoogle({ geocode: "none" });
  const { status, body } = await getDateIdeas("00000", { env: KEY, fetchImpl: g.fetchImpl });
  assert.equal(status, 404);
  assert.equal(body.error, "zip_not_found");
  assert.equal(body.ideas.length, 3);
});

test("a Google error falls back to the samples instead of failing", async () => {
  const g = fakeGoogle({ placesStatus: 403 });
  const { status, body } = await getDateIdeas("11249", { env: KEY, fetchImpl: g.fetchImpl });
  assert.equal(status, 200);
  assert.equal(body.source, "sample");
  assert.equal(body.degraded, true);
});

// A stand-in for the Anthropic client that records the request and returns a canned reply.
function fakeClaude(reply) {
  const requests = [];
  return {
    requests,
    beta: {
      messages: {
        create: async (params) => {
          requests.push(params);
          if (reply instanceof Error) throw reply;
          return reply;
        },
      },
    },
  };
}

test("uses Claude's lines when they name the real places, templates otherwise", async () => {
  const claude = fakeClaude({
    stop_reason: "end_turn",
    content: [
      { type: "thinking", thinking: "" },
      {
        type: "text",
        text: JSON.stringify({
          coffee: "Devoción, then McCarren Park. Leave the phone in the car.",
          movie: "The cinema down the street. Their pick.", // doesn't name it
          trip: "Storm King Art Center! Road trip!", // exclamation points
        }),
      },
    ],
  });
  const g = fakeGoogle();
  const { body } = await getDateIdeas("11249", {
    env: { ...KEY, ANTHROPIC_API_KEY: "sk-test" },
    fetchImpl: g.fetchImpl,
    anthropicClient: claude,
  });
  assert.equal(body.ideas[0].line, "Devoción, then McCarren Park. Leave the phone in the car.");
  assert.equal(body.ideas[1].line, "Nitehawk Cinema. Their pick. No phones.");
  assert.match(body.ideas[2].line, /You drive\. They pick the music\.$/);

  const req = claude.requests[0];
  assert.equal(req.model, "claude-opus-5-5");
  assert.equal(req.fallbacks, "default");
  assert.deepEqual(req.betas, ["server-side-fallback-2026-07-01"]);
  assert.equal(req.output_config.format.type, "json_schema");
  assert.match(req.messages[0].content, /Devoción/);
});

test("a Claude refusal or error keeps the template lines", async () => {
  for (const reply of [
    { stop_reason: "refusal", stop_details: { category: null }, content: [] },
    new Error("network down"),
  ]) {
    const g = fakeGoogle();
    const { body } = await getDateIdeas("11249", {
      env: { ...KEY, ANTHROPIC_API_KEY: "sk-test" },
      fetchImpl: g.fetchImpl,
      anthropicClient: fakeClaude(reply),
    });
    assert.equal(body.source, "google");
    assert.equal(body.ideas[1].line, "Nitehawk Cinema. Their pick. No phones.");
  }
});

test("DATE_IDEAS_CLAUDE=off skips Claude even with a key", async () => {
  const claude = fakeClaude(new Error("should not be called"));
  const g = fakeGoogle();
  await getDateIdeas("11249", {
    env: { ...KEY, ANTHROPIC_API_KEY: "sk-test", DATE_IDEAS_CLAUDE: "off" },
    fetchImpl: g.fetchImpl,
    anthropicClient: claude,
  });
  assert.equal(claude.requests.length, 0);
});

test("validLines drops lines that are long or skip a place", () => {
  const facts = { coffee: { cafe: "A", park: "B" }, movie: { cinema: null }, trip: { place: "C" } };
  const out = validLines({ coffee: "A then B.", movie: "Anything.", trip: "C".padEnd(200, ".") }, facts);
  assert.deepEqual(out, { coffee: "A then B." });
});

test("offset and distance agree", () => {
  for (const bearing of [0, 90, 180, 270]) {
    const p = offset(HOME, 70, bearing);
    assert.ok(Math.abs(distanceKm(HOME, p) - 70) < 0.5);
  }
});

test("one failed search blanks only its card", async () => {
  const g = fakeGoogle();
  const fetchImpl = async (url, init = {}) => {
    if (init.body && JSON.parse(init.body).includedTypes.includes("tourist_attraction")) {
      return json({ error: { status: "INVALID_ARGUMENT" } }, 400);
    }
    return g.fetchImpl(url, init);
  };
  const { body } = await getDateIdeas("11249", { env: KEY, fetchImpl });
  assert.equal(body.source, "google");
  assert.equal(body.ideas[0].places.length, 2);
  assert.equal(body.ideas[2].places.length, 0);
  assert.equal(body.ideas[2].line, "Somewhere an hour away you both want to see.");
});
