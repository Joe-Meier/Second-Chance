# Second Chance Hearts

A one-page site for a spec campaign. Valentine's Day 2027 and the Big Game both land on Sunday, February 14. Second Chance Hearts are for whoever picks wrong.

`index.html` is the whole site in one file, with the fonts, images and grain inlined. Open it in a browser or serve the repo root with any static host.

## What's on the page

- A countdown to February 14, 2027
- A 16:9 film placeholder (the comment in `src/template.html` shows how to drop the video in)
- The sticker pack, shown in a working iMessage conversation. Tap a heart to send it.
- A nominate form for the person most likely to pick the game
- Backup date plans for Presidents' Day, February 15
- `second-chance-stickers.zip`: the 10 hearts as PNGs for iMessage

## Editing

Edit `src/template.html`, then rebuild:

```
python3 src/build.py
```

The build inlines everything in `src/assets/` into `index.html`.

The display font, PP Formula Condensed Bold, is a licensed font, so it isn't committed. Put your copy at `src/fonts/PPFormulaCondensed-Bold.otf` before building.

---

Spec campaign concept. Sweethearts is a trademark of its owner. This project isn't affiliated with the brand or any league.
