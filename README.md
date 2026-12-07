# Second Chance Hearts

A one-page site for a spec campaign. Valentine's Day 2027 and the Big Game both land on Sunday, February 14. Second Chance Hearts are for whoever picks wrong.

`index.html` is the whole site in one file, with the fonts, images and grain inlined. Open it in a browser or serve the repo root with any static host.

## What's on the page

- A countdown to February 14, 2027
- A 16:9 film placeholder (the comment in `src/template.html` shows how to drop the video in)
- The sticker pack, shown in a working iMessage conversation. Tap a heart to send it.
- A nominate form for the person most likely to pick the game
- Backup date plans for Presidents' Day, February 15. Enter a ZIP code and get a real coffee spot and park, a cinema, and a day trip about an hour away.
- `second-chance-stickers.zip`: the 10 hearts as PNGs for iMessage

## Live date ideas

The ZIP box calls `api/date-ideas.js`, a small serverless function. It looks up the ZIP with Google's Geocoding API, then finds real places with Google Places (Nearby Search):

| Card | What it looks for |
|---|---|
| Coffee and a walk, Mon Feb 15, 11 AM | The most popular coffee shop or cafe nearby, then the most popular park next to it |
| Movie night, Mon Feb 15, 7:30 PM | The most popular cinema within about 10 miles (25 if none) |
| A day trip, Sat Feb 20, 2 PM | A popular park, museum, garden, vineyard or attraction 25 to 75 miles away |

Each card links to the place on Google Maps. If a card finds nothing, or the function isn't reachable (GitHub Pages, opening the file locally), the page shows the sample ideas instead.

The one-liners come from templates in `lib/lines.js`. If `ANTHROPIC_API_KEY` is set, Claude writes them instead, in the same voice. Any line that doesn't name the real place falls back to the template.

### Setup

1. **Google Cloud:** create a project with billing turned on. Enable **Places API (New)** and **Geocoding API**. Create an API key and restrict it to those two APIs.
2. **Set a quota** so a bot can't run up a bill: in Google Cloud, under APIs & Services, set a requests-per-day limit on Places API (New), for example 2,000, and add a budget alert.
3. **Vercel:** import this repo (framework preset: Other, no build command). Add these environment variables, then deploy. The site and the function share one domain, so nothing else needs changing.
   - `GOOGLE_MAPS_API_KEY` (required)
   - `ANTHROPIC_API_KEY` (optional, for Claude-written lines)
   - `ALLOWED_ORIGINS` (optional): only if the site stays on another domain, such as GitHub Pages. Comma-separated origins, and set `DATE_API` in `src/template.html` to the function's full URL.

### Cost

Each lookup makes 1 Geocoding call and about 7 Nearby Search calls. Google's free monthly allowance covers 10,000 Geocoding and 5,000 Nearby Search Pro calls, so roughly 700 lookups a month are free. After that, Nearby Search Pro is $32 per 1,000 calls, about 22 cents a lookup. The function only asks for Pro-tier fields (no ratings), which keeps every call on the cheaper SKU. With Claude on, each lookup also makes one short `claude-opus-5-5` request.

### Google's rules

- Places results can't be cached or stored, so every lookup is live. The function only keeps a ZIP's coordinates in memory.
- Pages that show Places results without a Google map must show the "Google Maps" attribution. The page adds it under the cards.

### Tests

```
npm install
npm test
```

The tests run the lookup against a fake Google and a fake Claude, so they need no keys.

## Editing

Edit `src/template.html`, then rebuild:

```
python3 src/build.py
```

The build inlines everything in `src/assets/` into `index.html`.

The display font, PP Formula Condensed Bold, is a licensed font, so it isn't committed. Put your copy at `src/fonts/PPFormulaCondensed-Bold.otf` before building.

---

Spec campaign concept. Sweethearts is a trademark of its owner. This project isn't affiliated with the brand or any league.
