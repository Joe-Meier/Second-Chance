// The one-liner under each date idea.
//
// templateLines() always works and costs nothing. If ANTHROPIC_API_KEY is set,
// claudeLines() asks Claude for fresher lines in the same voice. Any line that
// is missing, too long, or doesn't name the real place falls back to the template.

const MAX_LINE = 110;

export function templateLines({ coffee, movie, trip }) {
  const lines = {};
  if (coffee.cafe && coffee.park) lines.coffee = `Coffee at ${coffee.cafe}, then a walk around ${coffee.park}. Phones in pockets.`;
  else if (coffee.cafe) lines.coffee = `Coffee at ${coffee.cafe}, then walk anywhere. Phones in pockets.`;
  else if (coffee.park) lines.coffee = `Two coffees to go and a lap around ${coffee.park}. Phones in pockets.`;
  if (movie.cinema) lines.movie = `${movie.cinema}. Their pick. No phones.`;
  if (trip.place) lines.trip = `${trip.place}, about ${trip.miles} miles out. You drive. They pick the music.`;
  return lines;
}

const SYSTEM = `You write the one-line descriptions on a candy brand's microsite. The campaign: in 2027, Valentine's Day and the Big Game land on the same Sunday. Some people pick the game. These are make-up date ideas for the days after.

Voice: deadpan and dry, flat like someone filing a report, a little self-deprecating on the reader's behalf. Never cheesy or romantic-sappy. No exclamation points, emoji, hashtags or puns. Never use the trademarked name of the football championship; say "the game" if you need to.

Rules for every line:
- One or two short sentences, under 90 characters.
- Name each place exactly as given, spelled the same way.
- Don't claim anything about a place beyond its name and the distance you're given. No menus, prices, hours, ratings or history.

Examples of the voice:
- "Coffee at Partners, then a lap around McCarren Park. Phones in pockets."
- "Nitehawk Williamsburg. Their pick. No phones."
- "Storm King Art Center, about 55 miles out. You drive. They pick the music."`;

const SCHEMA = {
  type: "object",
  properties: {
    coffee: { type: "string", description: "Coffee at the cafe, then a walk in the park" },
    movie: { type: "string", description: "A movie at the cinema" },
    trip: { type: "string", description: "A day trip to the place" },
  },
  required: ["coffee", "movie", "trip"],
  additionalProperties: false,
};

export async function claudeLines(facts, { client } = {}) {
  let Anthropic;
  try {
    ({ default: Anthropic } = await import("@anthropic-ai/sdk"));
  } catch {
    console.warn("date-ideas: @anthropic-ai/sdk isn't installed; using template lines");
    return {};
  }
  const claude = client ?? new Anthropic({ timeout: 12_000, maxRetries: 1 });

  const prompt = [
    `Write the three lines for someone near ${facts.area || "this ZIP code"}.`,
    `Coffee and a walk: cafe ${facts.coffee.cafe ?? "(none found)"}, park ${facts.coffee.park ?? "(none found)"}.`,
    `Movie night: cinema ${facts.movie.cinema ?? "(none found)"}.`,
    `Day trip: ${facts.trip.place ?? "(none found)"}${facts.trip.miles ? `, about ${facts.trip.miles} miles away` : ""}.`,
    `If a place is "(none found)", write a line that names no place.`,
  ].join("\n");

  let response;
  try {
    response = await claude.beta.messages.create({
      model: "claude-opus-5-5",
      max_tokens: 16000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      system: SYSTEM,
      output_config: { effort: "low", format: { type: "json_schema", schema: SCHEMA } },
      messages: [{ role: "user", content: prompt }],
    });
  } catch (err) {
    if (err instanceof Anthropic.RateLimitError) console.warn("date-ideas: Claude rate limited; using template lines");
    else if (err instanceof Anthropic.AuthenticationError) console.warn("date-ideas: ANTHROPIC_API_KEY was rejected; using template lines");
    else if (err instanceof Anthropic.APIError) console.warn(`date-ideas: Claude API error ${err.status}; using template lines`);
    else console.warn(`date-ideas: Claude call failed (${err?.message}); using template lines`);
    return {};
  }

  if (response.stop_reason !== "end_turn") {
    console.warn(`date-ideas: Claude stopped with ${response.stop_reason}; using template lines`);
    return {};
  }
  const text = response.content.filter((b) => b.type === "text").map((b) => b.text).join("");
  let out;
  try {
    out = JSON.parse(text);
  } catch {
    return {};
  }
  return validLines(out, facts);
}

export function validLines(out, facts) {
  const names = {
    coffee: [facts.coffee.cafe, facts.coffee.park].filter(Boolean),
    movie: [facts.movie.cinema].filter(Boolean),
    trip: [facts.trip.place].filter(Boolean),
  };
  const ok = {};
  for (const id of Object.keys(names)) {
    const line = typeof out?.[id] === "string" ? out[id].trim() : "";
    if (!line || line.length > MAX_LINE || /[!#]/.test(line)) continue;
    if (!names[id].length || !names[id].every((n) => line.includes(n))) continue;
    ok[id] = line;
  }
  return ok;
}
