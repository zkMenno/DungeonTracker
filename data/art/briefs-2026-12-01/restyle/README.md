# Restyle pack: every art brief, provider-neutral (1 Dec 2026)

A second look for every set, for a run on Venice or OpenRouter instead of Gemini. The subjects stay the same as the current painted set; only the look changes, so a table can switch packs (`claude/art-library.md`: packs and variants).

## Files
- `briefs.jsonl`: 1,583 lines, one per image: `set`, `id`, `kind`, `subject`, `size` (px or aspect), `out` (path under the new pack), `negative`.
  Sets: monsters 381, npcs 41, items 371, spells 20, props 473, effects 42, terrain 30, maps 216, landing 9.
- `frames.json`: per kind, the parts that keep art usable in the app whatever the look (round rim, straight-down view, removal background, no grid).
- `styles.json`: three looks (ink and wash, bold graphic, painted miniature) and how a prompt is put together.
- `pilot.jsonl`: 20 lines across every kind (8 monsters, 2 NPCs, 3 items, 1 spell, prop, effect, terrain, 3 maps). Run this in all three looks first; pick one; then run the rest.

## Prompt
`subject. look[kind]. frame[kind]. Avoid: negative` (drop the style's `drop_negative` words). Providers with a negative-prompt field (Venice `/image/generate`) take `negative` there instead.

## Output
Same as now: 1024 px originals into the private repo `zkMenno/DungeonTracker-art` under `<pack>/<out>`, 256 px WebP tokens on a branch `art/<pack>-<set>-webp` (maps: WebP, long side 2048 px). Background removal: Venice's endpoint, or the app's flood fill on the grey.

## Rough cost (🟡 prices move monthly)
One candidate per image: ~$16 at ~$0.01 an image (z-image-turbo class), ~$63 at ~$0.04 (Seedream / Gemini Flash Image class), ~$80–190 at $0.05–0.12 (GPT image class on Venice). Two candidates doubles it. Pilot: 60 images, a few dollars.

## Before the run
The licence and terms checklist in `claude/art-library.md` (model licence, output ownership, no Wizards names) is still open for any new provider.
