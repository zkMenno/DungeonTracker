# Art Library Audit & Pass 2 Briefs — Token Backgrounds (2026-12-07)

Full pixel + visual audit of all **1,378 WebP art assets** currently in `zkMenno/DungeonTracker`, checking background consistency inside circular tokens, cutout transparency on props/effects, and seamless tiling on terrain.

---

## Why some tokens had plain white/grey backgrounds

The earlier NPC and Spell briefs ended with:

> `..., a dark round rim, plain flat light-grey background.`

That line was meant to keep the area **outside** the circular rim flat light-grey for clean alpha cutout, while leaving the interior atmospheric. Because it didn't explicitly specify what goes **inside** the ring vs **outside** the rim, `gemini-3.1-flash-image` painted flat light-grey/white **inside** the circle on 37 of 41 NPCs and 14 of 20 Spells — while a handful (like `fortune-teller`, `courtier`, `fence`, `faithful-hound`, `find-familiar`, `tiny-hut`) got rich dark moody painterly backdrops matching the 381 enemies and 371 items.

**Pass 2 fix:** Every prompt below explicitly separates:
- **Inside the ring:** dark moody painterly textured atmospheric backdrop (deep charcoal, dark slate-teal, or warm dark umber mist with subtle soft depth/glow matching the character or spell — slight tonal variation to fit the subject, never plain white, beige, or flat grey).
- **Outside the ring:** pure flat solid light-grey (`#D9D9D9`) edge to edge for clean alpha cutout.

---

## Full Audit Summary (1,378 images, type by type)

| Type | Path in `DungeonTracker` | Total | Flagged | Action |
|---|---|---:|---:|---|
| **Enemies** | `web/art/tokens/enemies/` | 381 | **0** | All 381 have rich moody/environmental painterly backdrops inside a thin dark-bronze ring. Keep all. *(18 brighter-palette ones like `giant-eagle`, `reef-shark`, `deva`, `pegasus`, `unicorn` were visually verified — all have full painterly sky/ocean/mist backdrops, not plain grey.)* |
| **Items** | `web/item-art/` | 371 | **0** | All 371 have consistent dark slate-teal / charcoal / warm-amber painterly backdrops inside a thin dark-bronze ring. Keep all. |
| **NPCs** | `web/art/tokens/npcs/` | 41 | **37** | **37 have plain flat light-grey/white/beige interior backgrounds** and must be remade. **4 keepers** already have rich dark moody backdrops: `courtier`, `fence`, `fortune-teller`, `woodcutter`. |
| **Spells** | `web/art/tokens/spells/` | 20 | **16** | **14 have plain flat light-grey/white interior backgrounds** + **`arcane-sword`** (completely flat untextured dark grey) + **`floating-disk`** (non-standard framing with dirt patch underneath instead of a standard circular token). **4 keepers**: `faithful-hound`, `find-familiar`, `goodberry`, `tiny-hut`. |
| **Props** | `web/art/tokens/props/` | 473 | **1** | **`shackles-wall`** still has a 100% opaque light-grey background (missed cutout). **No regeneration needed** — just run border flood-fill background removal on the existing image and update both repos. |
| **Effects** | `web/art/tokens/effects/` | 42 | **0** | All 42 have clean transparency. Keep all. |
| **Terrain** | `web/art/tokens/terrain/` | 50 | **0** | All 50 tiles wrap cleanly (20 extra tiles DP-quilted and visually verified on 2×2 tiled sheets). Keep all. |
| **TOTAL** | | **1,378** | **54** | **53 token regenerations (37 NPCs + 16 Spells) + 1 prop cutout fix (`shackles-wall`).** |

---

## Pass 2 Target Style Standard

Match `web/art/tokens/enemies/`, `web/item-art/`, and `web/art/tokens/npcs/fortune-teller.webp`:
- **Format:** Square 1:1 (`1024 × 1024` lossless RGBA PNG master in `zkMenno/DungeonTracker-art`, `256 × 256` RGBA WebP in `zkMenno/DungeonTracker`).
- **Rim:** Thin dark bronze-iron circular rim (slight pop-out of a hat, weapon tip, or glow is fine, consistent with enemies/items).
- **Inside the ring:** Dark moody painterly textured atmospheric backdrop (deep charcoal, dark slate-teal, or warm dark umber mist — subtle light variation to fit the subject, never plain white, beige, or flat grey).
- **Outside the ring:** Pure flat `#D9D9D9` light-grey edge to edge so corner flood-fill removes 100% of the exterior cleanly.
- **NPC diversity:** Every NPC keeps its distinct face, gender, age, ethnicity, build, hairstyle, and expression from the v2 roster.

---

## Part 1 — 37 NPC Tokens to Remake (`web/art/tokens/npcs/<id>.webp`)

*(Keep existing `courtier`, `fence`, `fortune-teller`, `woodcutter`.)*

### innkeeper → `web/art/tokens/npcs/innkeeper.webp`
```
Innkeeper, a stout, jolly middle-aged European man with a warm brown beard and hearty smile, in an apron over warm clothes, holding a tankard and a cloth. painted fantasy character token inside a thin dark bronze-iron circular rim, rich painterly brushwork, warm golden rim light, strong readable silhouette, three-quarter view from slightly above, character centred and filling the circle; inside the ring behind the character is a dark moody painterly textured atmospheric backdrop in warm dark umber and hearth-lit shadow with subtle soft depth, never plain white or flat grey; outside the circular rim is a pure flat solid light-grey (#D9D9D9) background edge to edge for clean cutout. Avoid: plain white or flat light-grey interior background, text, letters, numbers, watermark, signature, logo, extra frame or ornate border pattern, more than one creature, cropped head, cut-off limbs, photo, 3D render, blurry.
```

### barkeep → `web/art/tokens/npcs/barkeep.webp`
```
Barkeep, a broad-shouldered Black woman in her 30s with short braided hair and a confident grin, with rolled sleeves behind a short bar top, pouring from a jug. painted fantasy character token inside a thin dark bronze-iron circular rim, rich painterly brushwork, warm golden rim light, strong readable silhouette, three-quarter view from slightly above, character centred and filling the circle; inside the ring behind the character is a dark moody painterly textured atmospheric backdrop in warm dark amber-umber tavern shadow with subtle soft depth, never plain white or flat grey; outside the circular rim is a pure flat solid light-grey (#D9D9D9) background edge to edge for clean cutout. Avoid: plain white or flat light-grey interior background, text, letters, numbers, watermark, signature, logo, extra frame or ornate border pattern, more than one creature, cropped head, cut-off limbs, photo, 3D render, blurry.
```

### cook → `web/art/tokens/npcs/cook.webp`
```
Cook, a plump, cheerful East Asian grandmother in her 60s with a round rosy face and silver hair tucked under a cap, in a stained apron and cap, holding a ladle and a pot. painted fantasy character token inside a thin dark bronze-iron circular rim, rich painterly brushwork, warm golden rim light, strong readable silhouette, three-quarter view from slightly above, character centred and filling the circle; inside the ring behind the character is a dark moody painterly textured atmospheric backdrop in warm dark hearth-brown mist with subtle soft depth, never plain white or flat grey; outside the circular rim is a pure flat solid light-grey (#D9D9D9) background edge to edge for clean cutout. Avoid: plain white or flat light-grey interior background, text, letters, numbers, watermark, signature, logo, extra frame or ornate border pattern, more than one creature, cropped head, cut-off limbs, photo, 3D render, blurry.
```

### blacksmith → `web/art/tokens/npcs/blacksmith.webp`
```
Blacksmith, a tall, muscular South Asian woman in her 30s with dark hair tied back in a messy bun, soot smudge on her cheek, and a fierce focused expression, in a leather apron, holding a hammer and tongs. painted fantasy character token inside a thin dark bronze-iron circular rim, rich painterly brushwork, warm golden rim light, strong readable silhouette, three-quarter view from slightly above, character centred and filling the circle; inside the ring behind the character is a dark moody painterly textured atmospheric backdrop in deep charcoal and faint warm forge-ember mist with subtle soft depth, never plain white or flat grey; outside the circular rim is a pure flat solid light-grey (#D9D9D9) background edge to edge for clean cutout. Avoid: plain white or flat light-grey interior background, text, letters, numbers, watermark, signature, logo, extra frame or ornate border pattern, more than one creature, cropped head, cut-off limbs, photo, 3D render, blurry.
```

### merchant → `web/art/tokens/npcs/merchant.webp`
```
Merchant, a charismatic Middle Eastern man in his late 40s with a sharp nose, neatly trimmed goatee, dark curly hair, and a shrewd amused smile, in a fur-trimmed coat, holding a ledger and a coin purse. painted fantasy character token inside a thin dark bronze-iron circular rim, rich painterly brushwork, warm golden rim light, strong readable silhouette, three-quarter view from slightly above, character centred and filling the circle; inside the ring behind the character is a dark moody painterly textured atmospheric backdrop in deep dark slate-brown mist with subtle warm depth, never plain white or flat grey; outside the circular rim is a pure flat solid light-grey (#D9D9D9) background edge to edge for clean cutout. Avoid: plain white or flat light-grey interior background, text, letters, numbers, watermark, signature, logo, extra frame or ornate border pattern, more than one creature, cropped head, cut-off limbs, photo, 3D render, blurry.
```

### shopkeeper → `web/art/tokens/npcs/shopkeeper.webp`
```
Shopkeeper, a thin, eccentric older red-haired woman in her 50s with freckles, frizzy hair in a loose bun, and a curious squint, in a waistcoat with spectacles, holding a small box of wares. painted fantasy character token inside a thin dark bronze-iron circular rim, rich painterly brushwork, warm golden rim light, strong readable silhouette, three-quarter view from slightly above, character centred and filling the circle; inside the ring behind the character is a dark moody painterly textured atmospheric backdrop in warm dark umber and charcoal mist with subtle soft depth, never plain white or flat grey; outside the circular rim is a pure flat solid light-grey (#D9D9D9) background edge to edge for clean cutout. Avoid: plain white or flat light-grey interior background, text, letters, numbers, watermark, signature, logo, extra frame or ornate border pattern, more than one creature, cropped head, cut-off limbs, photo, 3D render, blurry.
```

### alchemist → `web/art/tokens/npcs/alchemist.webp`
```
Alchemist, a wiry young Southeast Asian man in his 20s with wild spiky black hair, soot-streaked cheeks, and an excited wide-eyed grin, in brass goggles and a singed apron, holding a bubbling flask. painted fantasy character token inside a thin dark bronze-iron circular rim, rich painterly brushwork, warm golden rim light, strong readable silhouette, three-quarter view from slightly above, character centred and filling the circle; inside the ring behind the character is a dark moody painterly textured atmospheric backdrop in deep dark slate-teal mist with subtle soft depth, never plain white or flat grey; outside the circular rim is a pure flat solid light-grey (#D9D9D9) background edge to edge for clean cutout. Avoid: plain white or flat light-grey interior background, text, letters, numbers, watermark, signature, logo, extra frame or ornate border pattern, more than one creature, cropped head, cut-off limbs, photo, 3D render, blurry.
```

### apothecary → `web/art/tokens/npcs/apothecary.webp`
```
Apothecary, a gentle, serene West African woman in her 40s with dark locs wrapped in a cloth headband and a calm knowing smile, in a plain smock with herbs at the belt, holding a mortar and pestle. painted fantasy character token inside a thin dark bronze-iron circular rim, rich painterly brushwork, warm golden rim light, strong readable silhouette, three-quarter view from slightly above, character centred and filling the circle; inside the ring behind the character is a dark moody painterly textured atmospheric backdrop in deep dark forest-slate mist with subtle soft depth, never plain white or flat grey; outside the circular rim is a pure flat solid light-grey (#D9D9D9) background edge to edge for clean cutout. Avoid: plain white or flat light-grey interior background, text, letters, numbers, watermark, signature, logo, extra frame or ornate border pattern, more than one creature, cropped head, cut-off limbs, photo, 3D render, blurry.
```

### healer → `web/art/tokens/npcs/healer.webp`
```
Healer, a soft-spoken young Mediterranean man in his late 20s, clean-shaven, with dark wavy hair and compassionate gentle eyes, in a pale robe with a satchel of bandages, hands glowing softly. painted fantasy character token inside a thin dark bronze-iron circular rim, rich painterly brushwork, warm golden rim light, strong readable silhouette, three-quarter view from slightly above, character centred and filling the circle; inside the ring behind the character is a dark moody painterly textured atmospheric backdrop in deep dark slate-teal and warm shadow with subtle soft depth so the pale robe and glow pop, never plain white or flat grey; outside the circular rim is a pure flat solid light-grey (#D9D9D9) background edge to edge for clean cutout. Avoid: plain white or flat light-grey interior background, text, letters, numbers, watermark, signature, logo, extra frame or ornate border pattern, more than one creature, cropped head, cut-off limbs, photo, 3D render, blurry.
```

### sage → `web/art/tokens/npcs/sage.webp`
```
Sage, a weathered, sharp-featured East African elderly woman in her 70s with close-cropped white hair, high cheekbones, and deep wise eyes, in scholar's robes, holding an open old tome. painted fantasy character token inside a thin dark bronze-iron circular rim, rich painterly brushwork, warm golden rim light, strong readable silhouette, three-quarter view from slightly above, character centred and filling the circle; inside the ring behind the character is a dark moody painterly textured atmospheric backdrop in deep dark indigo-charcoal mist with subtle soft depth, never plain white or flat grey; outside the circular rim is a pure flat solid light-grey (#D9D9D9) background edge to edge for clean cutout. Avoid: plain white or flat light-grey interior background, text, letters, numbers, watermark, signature, logo, extra frame or ornate border pattern, more than one creature, cropped head, cut-off limbs, photo, 3D render, blurry.
```

### librarian → `web/art/tokens/npcs/librarian.webp`
```
Librarian, a bookish, lanky young Nordic man in his late 20s with messy blond hair, round glasses, and a slightly flustered expression, in a long buttoned coat, carrying a stack of books. painted fantasy character token inside a thin dark bronze-iron circular rim, rich painterly brushwork, warm golden rim light, strong readable silhouette, three-quarter view from slightly above, character centred and filling the circle; inside the ring behind the character is a dark moody painterly textured atmospheric backdrop in warm dark study-umber shadow with subtle soft depth, never plain white or flat grey; outside the circular rim is a pure flat solid light-grey (#D9D9D9) background edge to edge for clean cutout. Avoid: plain white or flat light-grey interior background, text, letters, numbers, watermark, signature, logo, extra frame or ornate border pattern, more than one creature, cropped head, cut-off limbs, photo, 3D render, blurry.
```

### scribe → `web/art/tokens/npcs/scribe.webp`
```
Scribe, a sharp-eyed South Asian woman in her 30s with a long dark braid over one shoulder and a focused frown, in ink-stained sleeves, holding a quill and a scroll. painted fantasy character token inside a thin dark bronze-iron circular rim, rich painterly brushwork, warm golden rim light, strong readable silhouette, three-quarter view from slightly above, character centred and filling the circle; inside the ring behind the character is a dark moody painterly textured atmospheric backdrop in deep dark slate-charcoal mist with subtle warm depth, never plain white or flat grey; outside the circular rim is a pure flat solid light-grey (#D9D9D9) background edge to edge for clean cutout. Avoid: plain white or flat light-grey interior background, text, letters, numbers, watermark, signature, logo, extra frame or ornate border pattern, more than one creature, cropped head, cut-off limbs, photo, 3D render, blurry.
```

### wizards-apprentice → `web/art/tokens/npcs/wizards-apprentice.webp`
```
Wizard's apprentice, a nervous, eager young Black woman in her early 20s with puffs of curly dark hair and wide eyes, in a too-large robe, holding a small wand and a spellbook. painted fantasy character token inside a thin dark bronze-iron circular rim, rich painterly brushwork, warm golden rim light, strong readable silhouette, three-quarter view from slightly above, character centred and filling the circle; inside the ring behind the character is a dark moody painterly textured atmospheric backdrop in deep dark arcane slate-blue mist with subtle soft depth, never plain white or flat grey; outside the circular rim is a pure flat solid light-grey (#D9D9D9) background edge to edge for clean cutout. Avoid: plain white or flat light-grey interior background, text, letters, numbers, watermark, signature, logo, extra frame or ornate border pattern, more than one creature, cropped head, cut-off limbs, photo, 3D render, blurry.
```

### bard → `web/art/tokens/npcs/bard.webp`
```
Bard, a flamboyant, charming Mediterranean woman in her 20s with dark wavy hair and a mischievous smirk, in a feathered cap and bright doublet, playing a lute. painted fantasy character token inside a thin dark bronze-iron circular rim, rich painterly brushwork, warm golden rim light, strong readable silhouette, three-quarter view from slightly above, character centred and filling the circle; inside the ring behind the character is a dark moody painterly textured atmospheric backdrop in deep warm dark-umber and charcoal mist with subtle soft depth, never plain white or flat grey; outside the circular rim is a pure flat solid light-grey (#D9D9D9) background edge to edge for clean cutout. Avoid: plain white or flat light-grey interior background, text, letters, numbers, watermark, signature, logo, extra frame or ornate border pattern, more than one creature, cropped head, cut-off limbs, photo, 3D render, blurry.
```

### entertainer → `web/art/tokens/npcs/entertainer.webp`
```
Entertainer, a lithe, grinning Southeast Asian woman in her 20s with short bobbed black hair and a theatrical joyful expression, in a colourful patched costume, juggling three balls. painted fantasy character token inside a thin dark bronze-iron circular rim, rich painterly brushwork, warm golden rim light, strong readable silhouette, three-quarter view from slightly above, character centred and filling the circle; inside the ring behind the character is a dark moody painterly textured atmospheric backdrop in deep dark charcoal-teal mist with subtle soft depth, never plain white or flat grey; outside the circular rim is a pure flat solid light-grey (#D9D9D9) background edge to edge for clean cutout. Avoid: plain white or flat light-grey interior background, text, letters, numbers, watermark, signature, logo, extra frame or ornate border pattern, more than one creature, cropped head, cut-off limbs, photo, 3D render, blurry.
```

### farmer → `web/art/tokens/npcs/farmer.webp`
```
Farmer, a sun-weathered, sturdy Latina woman in her 40s with long dark hair in two braids and a warm tired smile, in a straw hat and work clothes, holding a pitchfork. painted fantasy character token inside a thin dark bronze-iron circular rim, rich painterly brushwork, warm golden rim light, strong readable silhouette, three-quarter view from slightly above, character centred and filling the circle; inside the ring behind the character is a dark moody painterly textured atmospheric backdrop in deep dark earthy olive-umber mist with subtle soft depth, never plain white or flat grey; outside the circular rim is a pure flat solid light-grey (#D9D9D9) background edge to edge for clean cutout. Avoid: plain white or flat light-grey interior background, text, letters, numbers, watermark, signature, logo, extra frame or ornate border pattern, more than one creature, cropped head, cut-off limbs, photo, 3D render, blurry.
```

### miner → `web/art/tokens/npcs/miner.webp`
```
Miner, a stocky, broad-faced Indigenous man in his 40s, clean-shaven with a scarred chin and a gritty determined look, in a dusty jerkin and a lantern helmet, holding a pickaxe. painted fantasy character token inside a thin dark bronze-iron circular rim, rich painterly brushwork, warm golden rim light, strong readable silhouette, three-quarter view from slightly above, character centred and filling the circle; inside the ring behind the character is a dark moody painterly textured atmospheric backdrop in deep dark cavern-charcoal mist with subtle soft depth, never plain white or flat grey; outside the circular rim is a pure flat solid light-grey (#D9D9D9) background edge to edge for clean cutout. Avoid: plain white or flat light-grey interior background, text, letters, numbers, watermark, signature, logo, extra frame or ornate border pattern, more than one creature, cropped head, cut-off limbs, photo, 3D render, blurry.
```

### fisher → `web/art/tokens/npcs/fisher.webp`
```
Fisher, a leathery, squinting older Scottish woman in her 60s with windblown grey-red hair and weathered laugh lines, in an oilskin coat, holding a fishing rod and a net. painted fantasy character token inside a thin dark bronze-iron circular rim, rich painterly brushwork, warm golden rim light, strong readable silhouette, three-quarter view from slightly above, character centred and filling the circle; inside the ring behind the character is a dark moody painterly textured atmospheric backdrop in deep dark sea-slate mist with subtle soft depth, never plain white or flat grey; outside the circular rim is a pure flat solid light-grey (#D9D9D9) background edge to edge for clean cutout. Avoid: plain white or flat light-grey interior background, text, letters, numbers, watermark, signature, logo, extra frame or ornate border pattern, more than one creature, cropped head, cut-off limbs, photo, 3D render, blurry.
```

### hunter → `web/art/tokens/npcs/hunter.webp`
```
Hunter, a lean, watchful East Asian woman in her 30s with sharp eyes, high cheekbones, and black hair pulled tight under a hood, in a hooded leather cloak, holding a longbow, a hare at the belt. painted fantasy character token inside a thin dark bronze-iron circular rim, rich painterly brushwork, warm golden rim light, strong readable silhouette, three-quarter view from slightly above, character centred and filling the circle; inside the ring behind the character is a dark moody painterly textured atmospheric backdrop in deep dark pine-charcoal mist with subtle soft depth, never plain white or flat grey; outside the circular rim is a pure flat solid light-grey (#D9D9D9) background edge to edge for clean cutout. Avoid: plain white or flat light-grey interior background, text, letters, numbers, watermark, signature, logo, extra frame or ornate border pattern, more than one creature, cropped head, cut-off limbs, photo, 3D render, blurry.
```

### sailor → `web/art/tokens/npcs/sailor.webp`
```
Sailor, a jaunty, sun-tanned young Mediterranean woman in her 20s with curly dark hair peeking from a knit cap and a gap-toothed grin, in a striped shirt and a knit cap, holding a coil of rope. painted fantasy character token inside a thin dark bronze-iron circular rim, rich painterly brushwork, warm golden rim light, strong readable silhouette, three-quarter view from slightly above, character centred and filling the circle; inside the ring behind the character is a dark moody painterly textured atmospheric backdrop in deep dark ocean-teal mist with subtle soft depth, never plain white or flat grey; outside the circular rim is a pure flat solid light-grey (#D9D9D9) background edge to edge for clean cutout. Avoid: plain white or flat light-grey interior background, text, letters, numbers, watermark, signature, logo, extra frame or ornate border pattern, more than one creature, cropped head, cut-off limbs, photo, 3D render, blurry.
```

### ship-captain → `web/art/tokens/npcs/ship-captain.webp`
```
Ship captain, a commanding, stern older Black woman in her 50s with silver-streaked braided hair and a scarred cheek, in a long navy coat and a captain's hat, holding a spyglass. painted fantasy character token inside a thin dark bronze-iron circular rim, rich painterly brushwork, warm golden rim light, strong readable silhouette, three-quarter view from slightly above, character centred and filling the circle; inside the ring behind the character is a dark moody painterly textured atmospheric backdrop in deep dark storm-slate blue mist with subtle soft depth, never plain white or flat grey; outside the circular rim is a pure flat solid light-grey (#D9D9D9) background edge to edge for clean cutout. Avoid: plain white or flat light-grey interior background, text, letters, numbers, watermark, signature, logo, extra frame or ornate border pattern, more than one creature, cropped head, cut-off limbs, photo, 3D render, blurry.
```

### stable-hand → `web/art/tokens/npcs/stable-hand.webp`
```
Stable hand, a freckled, gangly young red-haired man in his late teens with messy ginger hair and a friendly shy smile, in plain work clothes, holding a horse bridle and a brush. painted fantasy character token inside a thin dark bronze-iron circular rim, rich painterly brushwork, warm golden rim light, strong readable silhouette, three-quarter view from slightly above, character centred and filling the circle; inside the ring behind the character is a dark moody painterly textured atmospheric backdrop in warm dark barn-umber shadow with subtle soft depth, never plain white or flat grey; outside the circular rim is a pure flat solid light-grey (#D9D9D9) background edge to edge for clean cutout. Avoid: plain white or flat light-grey interior background, text, letters, numbers, watermark, signature, logo, extra frame or ornate border pattern, more than one creature, cropped head, cut-off limbs, photo, 3D render, blurry.
```

### messenger → `web/art/tokens/npcs/messenger.webp`
```
Messenger, an athletic, breathless young East African woman in her 20s with short twisted hair and an alert eager expression, in a short travelling cloak, holding a sealed letter, a satchel on the hip. painted fantasy character token inside a thin dark bronze-iron circular rim, rich painterly brushwork, warm golden rim light, strong readable silhouette, three-quarter view from slightly above, character centred and filling the circle; inside the ring behind the character is a dark moody painterly textured atmospheric backdrop in deep dark dusk-slate mist with subtle soft depth, never plain white or flat grey; outside the circular rim is a pure flat solid light-grey (#D9D9D9) background edge to edge for clean cutout. Avoid: plain white or flat light-grey interior background, text, letters, numbers, watermark, signature, logo, extra frame or ornate border pattern, more than one creature, cropped head, cut-off limbs, photo, 3D render, blurry.
```

### beggar → `web/art/tokens/npcs/beggar.webp`
```
Beggar, a gaunt, sorrowful elderly South Asian woman in her 60s with thin grey hair, hollow cheeks, and weary pleading eyes, in ragged layered clothes, holding out a wooden bowl. painted fantasy character token inside a thin dark bronze-iron circular rim, rich painterly brushwork, warm golden rim light, strong readable silhouette, three-quarter view from slightly above, character centred and filling the circle; inside the ring behind the character is a dark moody painterly textured atmospheric backdrop in deep dark alley-charcoal mist with subtle soft depth, never plain white or flat grey; outside the circular rim is a pure flat solid light-grey (#D9D9D9) background edge to edge for clean cutout. Avoid: plain white or flat light-grey interior background, text, letters, numbers, watermark, signature, logo, extra frame or ornate border pattern, more than one creature, cropped head, cut-off limbs, photo, 3D render, blurry.
```

### street-urchin → `web/art/tokens/npcs/street-urchin.webp`
```
Street urchin, a scrappy, cheeky young Black girl around 10 years old with messy braided pigtails and a wide mischievous gap-toothed grin, in torn oversized clothes and bare feet, an apple in hand. painted fantasy character token inside a thin dark bronze-iron circular rim, rich painterly brushwork, warm golden rim light, strong readable silhouette, three-quarter view from slightly above, character centred and filling the circle; inside the ring behind the character is a dark moody painterly textured atmospheric backdrop in deep dark cobblestone-charcoal mist with subtle soft depth, never plain white or flat grey; outside the circular rim is a pure flat solid light-grey (#D9D9D9) background edge to edge for clean cutout. Avoid: plain white or flat light-grey interior background, text, letters, numbers, watermark, signature, logo, extra frame or ornate border pattern, more than one creature, cropped head, cut-off limbs, photo, 3D render, blurry.
```

### child → `web/art/tokens/npcs/child.webp`
```
Child, a lively young East Asian girl around 8 years old with round cheeks, two little hair buns, and a determined playful scowl, in simple clothes, holding a wooden toy sword. painted fantasy character token inside a thin dark bronze-iron circular rim, rich painterly brushwork, warm golden rim light, strong readable silhouette, three-quarter view from slightly above, character centred and filling the circle; inside the ring behind the character is a dark moody painterly textured atmospheric backdrop in warm dark umber-slate mist with subtle soft depth, never plain white or flat grey; outside the circular rim is a pure flat solid light-grey (#D9D9D9) background edge to edge for clean cutout. Avoid: plain white or flat light-grey interior background, text, letters, numbers, watermark, signature, logo, extra frame or ornate border pattern, more than one creature, cropped head, cut-off limbs, photo, 3D render, blurry.
```

### elder → `web/art/tokens/npcs/elder.webp`
```
Elder, a dignified, frail Indigenous elderly woman in her 70s with long silver braids and a deeply lined warm face, in a heavy shawl, leaning on a carved walking stick. painted fantasy character token inside a thin dark bronze-iron circular rim, rich painterly brushwork, warm golden rim light, strong readable silhouette, three-quarter view from slightly above, character centred and filling the circle; inside the ring behind the character is a dark moody painterly textured atmospheric backdrop in deep warm dark-umber mist with subtle soft depth, never plain white or flat grey; outside the circular rim is a pure flat solid light-grey (#D9D9D9) background edge to edge for clean cutout. Avoid: plain white or flat light-grey interior background, text, letters, numbers, watermark, signature, logo, extra frame or ornate border pattern, more than one creature, cropped head, cut-off limbs, photo, 3D render, blurry.
```

### town-crier → `web/art/tokens/npcs/town-crier.webp`
```
Town crier, a boisterous, rotund South Asian man in his 40s with a big curled moustache and wide open mouth shouting, in a bright tabard and tricorne hat, ringing a hand bell, a scroll in the other hand. painted fantasy character token inside a thin dark bronze-iron circular rim, rich painterly brushwork, warm golden rim light, strong readable silhouette, three-quarter view from slightly above, character centred and filling the circle; inside the ring behind the character is a dark moody painterly textured atmospheric backdrop in deep dark slate-charcoal mist with subtle soft depth, never plain white or flat grey; outside the circular rim is a pure flat solid light-grey (#D9D9D9) background edge to edge for clean cutout. Avoid: plain white or flat light-grey interior background, text, letters, numbers, watermark, signature, logo, extra frame or ornate border pattern, more than one creature, cropped head, cut-off limbs, photo, 3D render, blurry.
```

### mayor → `web/art/tokens/npcs/mayor.webp`
```
Mayor, a poised, aristocratic Middle Eastern woman in her 50s with dark hair streaked with silver pinned neatly and a proud knowing smile, in a fine coat with a chain of office, holding a rolled charter. painted fantasy character token inside a thin dark bronze-iron circular rim, rich painterly brushwork, warm golden rim light, strong readable silhouette, three-quarter view from slightly above, character centred and filling the circle; inside the ring behind the character is a dark moody painterly textured atmospheric backdrop in deep dark teal-charcoal mist with subtle warm depth, never plain white or flat grey; outside the circular rim is a pure flat solid light-grey (#D9D9D9) background edge to edge for clean cutout. Avoid: plain white or flat light-grey interior background, text, letters, numbers, watermark, signature, logo, extra frame or ornate border pattern, more than one creature, cropped head, cut-off limbs, photo, 3D render, blurry.
```

### magistrate → `web/art/tokens/npcs/magistrate.webp`
```
Magistrate, an austere, sharp-jawed East Asian woman in her 50s with hair in a severe bun and a cold calculating gaze, in dark judge's robes and a square cap, holding a gavel. painted fantasy character token inside a thin dark bronze-iron circular rim, rich painterly brushwork, warm golden rim light, strong readable silhouette, three-quarter view from slightly above, character centred and filling the circle; inside the ring behind the character is a dark moody painterly textured atmospheric backdrop in deep dark slate-umber mist with subtle soft depth, never plain white or flat grey; outside the circular rim is a pure flat solid light-grey (#D9D9D9) background edge to edge for clean cutout. Avoid: plain white or flat light-grey interior background, text, letters, numbers, watermark, signature, logo, extra frame or ornate border pattern, more than one creature, cropped head, cut-off limbs, photo, 3D render, blurry.
```

### tax-collector → `web/art/tokens/npcs/tax-collector.webp`
```
Tax collector, a pinched, sour-faced slender white woman in her 40s with thin lips, tight grey-blonde bun, and a sharp nose, in a sober dark coat, holding a ledger and a coin box. painted fantasy character token inside a thin dark bronze-iron circular rim, rich painterly brushwork, warm golden rim light, strong readable silhouette, three-quarter view from slightly above, character centred and filling the circle; inside the ring behind the character is a dark moody painterly textured atmospheric backdrop in deep dark charcoal-olive mist with subtle soft depth, never plain white or flat grey; outside the circular rim is a pure flat solid light-grey (#D9D9D9) background edge to edge for clean cutout. Avoid: plain white or flat light-grey interior background, text, letters, numbers, watermark, signature, logo, extra frame or ornate border pattern, more than one creature, cropped head, cut-off limbs, photo, 3D render, blurry.
```

### royal → `web/art/tokens/npcs/royal.webp`
```
Royal, a regal, serene West African woman in her 40s with a braided updo and proud composed expression, in regal robes with an ermine collar and a simple crown, holding a sceptre. painted fantasy character token inside a thin dark bronze-iron circular rim, rich painterly brushwork, warm golden rim light, strong readable silhouette, three-quarter view from slightly above, character centred and filling the circle; inside the ring behind the character is a dark moody painterly textured atmospheric backdrop in deep dark royal-plum and charcoal mist with subtle soft depth, never plain white or flat grey; outside the circular rim is a pure flat solid light-grey (#D9D9D9) background edge to edge for clean cutout. Avoid: plain white or flat light-grey interior background, text, letters, numbers, watermark, signature, logo, extra frame or ornate border pattern, more than one creature, cropped head, cut-off limbs, photo, 3D render, blurry.
```

### servant → `web/art/tokens/npcs/servant.webp`
```
Servant, a tired, polite middle-aged Latina woman in her 40s with dark hair in a neat low bun and a modest downcast smile, in a plain livery uniform, carrying a silver tray. painted fantasy character token inside a thin dark bronze-iron circular rim, rich painterly brushwork, warm golden rim light, strong readable silhouette, three-quarter view from slightly above, character centred and filling the circle; inside the ring behind the character is a dark moody painterly textured atmospheric backdrop in deep warm dark-charcoal mist with subtle soft depth, never plain white or flat grey; outside the circular rim is a pure flat solid light-grey (#D9D9D9) background edge to edge for clean cutout. Avoid: plain white or flat light-grey interior background, text, letters, numbers, watermark, signature, logo, extra frame or ornate border pattern, more than one creature, cropped head, cut-off limbs, photo, 3D render, blurry.
```

### monk → `web/art/tokens/npcs/monk.webp`
```
Monk, a calm, serene bald Black woman in her 40s with a peaceful gentle expression, in simple wrapped robes and sandals, hands clasped, prayer beads. painted fantasy character token inside a thin dark bronze-iron circular rim, rich painterly brushwork, warm golden rim light, strong readable silhouette, three-quarter view from slightly above, character centred and filling the circle; inside the ring behind the character is a dark moody painterly textured atmospheric backdrop in warm dark temple-umber mist with subtle soft depth, never plain white or flat grey; outside the circular rim is a pure flat solid light-grey (#D9D9D9) background edge to edge for clean cutout. Avoid: plain white or flat light-grey interior background, text, letters, numbers, watermark, signature, logo, extra frame or ornate border pattern, more than one creature, cropped head, cut-off limbs, photo, 3D render, blurry.
```

### hermit → `web/art/tokens/npcs/hermit.webp`
```
Hermit, an eccentric, wild-haired elderly woman in her 60s with tangled silver-white hair, sun-baked skin, and bright intense eyes, in a patched hooded cloak, holding a rough staff. painted fantasy character token inside a thin dark bronze-iron circular rim, rich painterly brushwork, warm golden rim light, strong readable silhouette, three-quarter view from slightly above, character centred and filling the circle; inside the ring behind the character is a dark moody painterly textured atmospheric backdrop in deep dark woodland-charcoal mist with subtle soft depth, never plain white or flat grey; outside the circular rim is a pure flat solid light-grey (#D9D9D9) background edge to edge for clean cutout. Avoid: plain white or flat light-grey interior background, text, letters, numbers, watermark, signature, logo, extra frame or ornate border pattern, more than one creature, cropped head, cut-off limbs, photo, 3D render, blurry.
```

### smuggler → `web/art/tokens/npcs/smuggler.webp`
```
Smuggler, a tough, wiry Latina woman in her 30s with short tousled dark hair, a scar across the eyebrow, and a guarded scowl, in a dark coat with many pockets, holding a small crate and a dagger. painted fantasy character token inside a thin dark bronze-iron circular rim, rich painterly brushwork, warm golden rim light, strong readable silhouette, three-quarter view from slightly above, character centred and filling the circle; inside the ring behind the character is a dark moody painterly textured atmospheric backdrop in deep dark dockside slate-charcoal mist with subtle soft depth, never plain white or flat grey; outside the circular rim is a pure flat solid light-grey (#D9D9D9) background edge to edge for clean cutout. Avoid: plain white or flat light-grey interior background, text, letters, numbers, watermark, signature, logo, extra frame or ornate border pattern, more than one creature, cropped head, cut-off limbs, photo, 3D render, blurry.
```

### caravan-master → `web/art/tokens/npcs/caravan-master.webp`
```
Caravan master, a weathered, confident Middle Eastern woman in her 40s with dark eyes, sun-lined skin, and braided dark hair under a wide hat, in a dusty travelling coat and wide hat, holding a whip and a map. painted fantasy character token inside a thin dark bronze-iron circular rim, rich painterly brushwork, warm golden rim light, strong readable silhouette, three-quarter view from slightly above, character centred and filling the circle; inside the ring behind the character is a dark moody painterly textured atmospheric backdrop in deep warm dark-umber dusk mist with subtle soft depth, never plain white or flat grey; outside the circular rim is a pure flat solid light-grey (#D9D9D9) background edge to edge for clean cutout. Avoid: plain white or flat light-grey interior background, text, letters, numbers, watermark, signature, logo, extra frame or ornate border pattern, more than one creature, cropped head, cut-off limbs, photo, 3D render, blurry.
```

---

## Part 2 — 16 Spell Tokens to Remake (`web/art/tokens/spells/<id>.webp`)

*(Keep existing `faithful-hound`, `find-familiar`, `goodberry`, `tiny-hut`.)*

### spiritual-weapon → `web/art/tokens/spells/spiritual-weapon.webp`
```
a floating spectral mace of pale blue-white light, translucent, faint glow trails. painted fantasy spell token inside a thin dark bronze-iron circular rim, rich painterly brushwork, warm rim light, strong readable silhouette, three-quarter view from slightly above, the whole magical weapon centred and filling the circle; inside the ring behind the subject is a dark moody painterly textured atmospheric backdrop in deep dark slate-teal charcoal mist with subtle soft glow so the spectral light pops, never plain white or flat grey; outside the circular rim is a pure flat solid light-grey (#D9D9D9) background edge to edge for clean cutout. Avoid: plain white or flat light-grey interior background, text, letters, numbers, watermark, signature, logo, extra frame or ornate border pattern, cropped subject, photo, 3D render, blurry, hands, people.
```

### flaming-sphere → `web/art/tokens/spells/flaming-sphere.webp`
```
a rolling ball of roaring orange fire, embers spinning off it. painted fantasy spell token inside a thin dark bronze-iron circular rim, rich painterly brushwork, warm rim light, strong readable silhouette, three-quarter view from slightly above, the whole fiery sphere centred and filling the circle; inside the ring behind the subject is a dark moody painterly textured atmospheric backdrop in deep dark charcoal-umber smoke with subtle warm ember glow, never plain white or flat grey; outside the circular rim is a pure flat solid light-grey (#D9D9D9) background edge to edge for clean cutout. Avoid: plain white or flat light-grey interior background, text, letters, numbers, watermark, signature, logo, extra frame or ornate border pattern, cropped subject, photo, 3D render, blurry, hands, people.
```

### mage-hand → `web/art/tokens/spells/mage-hand.webp`
```
a ghostly translucent hand, palm open, pale green shimmer. painted fantasy spell token inside a thin dark bronze-iron circular rim, rich painterly brushwork, warm rim light, strong readable silhouette, three-quarter view from slightly above, the whole spectral hand centred and filling the circle; inside the ring behind the subject is a dark moody painterly textured atmospheric backdrop in deep dark slate-charcoal mist with subtle soft emerald glow so the ghostly hand pops, never plain white or flat grey; outside the circular rim is a pure flat solid light-grey (#D9D9D9) background edge to edge for clean cutout. Avoid: plain white or flat light-grey interior background, text, letters, numbers, watermark, signature, logo, extra frame or ornate border pattern, cropped subject, photo, 3D render, blurry.
```

### arcane-hand → `web/art/tokens/spells/arcane-hand.webp`
```
a huge clenched fist of glowing violet force, translucent. painted fantasy spell token inside a thin dark bronze-iron circular rim, rich painterly brushwork, warm rim light, strong readable silhouette, three-quarter view from slightly above, the whole glowing fist centred and filling the circle; inside the ring behind the subject is a dark moody painterly textured atmospheric backdrop in deep dark indigo-charcoal mist with subtle soft violet glow, never plain white or flat grey; outside the circular rim is a pure flat solid light-grey (#D9D9D9) background edge to edge for clean cutout. Avoid: plain white or flat light-grey interior background, text, letters, numbers, watermark, signature, logo, extra frame or ornate border pattern, cropped subject, photo, 3D render, blurry.
```

### arcane-sword → `web/art/tokens/spells/arcane-sword.webp`
```
a hovering longsword made of shimmering silver force, blade pointing down. painted fantasy spell token inside a thin dark bronze-iron circular rim, rich painterly brushwork, warm rim light, strong readable silhouette, three-quarter view from slightly above, the whole spectral sword centred and filling the circle; inside the ring behind the subject is a dark moody painterly textured atmospheric backdrop in deep dark slate-teal mist with subtle swirling painterly light, never plain white or flat untextured grey; outside the circular rim is a pure flat solid light-grey (#D9D9D9) background edge to edge for clean cutout. Avoid: plain white or flat light-grey interior background, flat solid grey interior, text, letters, numbers, watermark, signature, logo, extra frame or ornate border pattern, cropped subject, photo, 3D render, blurry, hands, people.
```

### arcane-eye → `web/art/tokens/spells/arcane-eye.webp`
```
a small floating eye with a faint blue outline and a glinting iris. painted fantasy spell token inside a thin dark bronze-iron circular rim, rich painterly brushwork, warm rim light, strong readable silhouette, three-quarter view from slightly above, the whole floating eye centred and filling the circle; inside the ring behind the subject is a dark moody painterly textured atmospheric backdrop in deep dark midnight-teal mist with subtle soft glow, never plain white or flat grey; outside the circular rim is a pure flat solid light-grey (#D9D9D9) background edge to edge for clean cutout. Avoid: plain white or flat light-grey interior background, text, letters, numbers, watermark, signature, logo, extra frame or ornate border pattern, cropped subject, photo, 3D render, blurry, hands, people.
```

### floating-disk → `web/art/tokens/spells/floating-disk.webp`
```
a flat horizontal circular disk of pale blue force hovering above a dark stone floor, faint ripples. painted fantasy spell token inside a thin dark bronze-iron circular rim, rich painterly brushwork, warm rim light, strong readable silhouette, three-quarter view from slightly above, the whole hovering disk centred inside the circular rim; inside the ring behind the subject is a dark moody painterly textured atmospheric backdrop in deep dark slate-charcoal mist with subtle soft blue glow, never plain white or flat grey; outside the circular rim is a pure flat solid light-grey (#D9D9D9) background edge to edge for clean cutout. Avoid: plain white or flat light-grey interior background, dirt outside the rim, text, letters, numbers, watermark, signature, logo, extra frame or ornate border pattern, cropped subject, photo, 3D render, blurry, hands, people.
```

### secret-chest → `web/art/tokens/spells/secret-chest.webp`
```
an ornate small chest with a tiny replica beside it, faint ethereal shimmer. painted fantasy spell token inside a thin dark bronze-iron circular rim, rich painterly brushwork, warm rim light, strong readable silhouette, three-quarter view from slightly above, both chests centred and filling the circle; inside the ring behind the subject is a dark moody painterly textured atmospheric backdrop in deep dark slate-umber mist with subtle soft arcane shimmer, never plain white or flat grey; outside the circular rim is a pure flat solid light-grey (#D9D9D9) background edge to edge for clean cutout. Avoid: plain white or flat light-grey interior background, text, letters, numbers, watermark, signature, logo, extra frame or ornate border pattern, cropped subject, photo, 3D render, blurry, hands, people.
```

### find-steed → `web/art/tokens/spells/find-steed.webp`
```
a spectral warhorse of pale gold light, translucent, three-quarter view. painted fantasy spell token inside a thin dark bronze-iron circular rim, rich painterly brushwork, warm rim light, strong readable silhouette, three-quarter view from slightly above, the whole spectral horse centred and filling the circle; inside the ring behind the subject is a dark moody painterly textured atmospheric backdrop in deep dark charcoal-teal mist with subtle warm golden glow so the translucent horse pops, never plain white or flat grey; outside the circular rim is a pure flat solid light-grey (#D9D9D9) background edge to edge for clean cutout. Avoid: plain white or flat light-grey interior background, text, letters, numbers, watermark, signature, logo, extra frame or ornate border pattern, cropped subject, photo, 3D render, blurry, hands, people.
```

### unseen-servant → `web/art/tokens/spells/unseen-servant.webp`
```
a floating feather duster and silver tray held by nothing, faint shimmer where hands would be. painted fantasy spell token inside a thin dark bronze-iron circular rim, rich painterly brushwork, warm rim light, strong readable silhouette, three-quarter view from slightly above, the whole floating scene centred and filling the circle; inside the ring behind the subject is a dark moody painterly textured atmospheric backdrop in deep warm dark-umber and charcoal mist with subtle soft shimmer, never plain white or flat grey; outside the circular rim is a pure flat solid light-grey (#D9D9D9) background edge to edge for clean cutout. Avoid: plain white or flat light-grey interior background, text, letters, numbers, watermark, signature, logo, extra frame or ornate border pattern, cropped subject, photo, 3D render, blurry, people.
```

### guardian-of-faith → `web/art/tokens/spells/guardian-of-faith.webp`
```
a tall spectral armoured warden with a glaive, translucent golden light. painted fantasy spell token inside a thin dark bronze-iron circular rim, rich painterly brushwork, warm rim light, strong readable silhouette, three-quarter view from slightly above, the whole spectral figure centred and filling the circle; inside the ring behind the subject is a dark moody painterly textured atmospheric backdrop in deep dark charcoal-slate mist with subtle warm golden glow so the radiant armour pops, never plain white or flat grey; outside the circular rim is a pure flat solid light-grey (#D9D9D9) background edge to edge for clean cutout. Avoid: plain white or flat light-grey interior background, text, letters, numbers, watermark, signature, logo, extra frame or ornate border pattern, cropped subject, photo, 3D render, blurry.
```

### flame-blade → `web/art/tokens/spells/flame-blade.webp`
```
a scimitar-shaped blade of pure fire held by a fiery hilt. painted fantasy spell token inside a thin dark bronze-iron circular rim, rich painterly brushwork, warm rim light, strong readable silhouette, three-quarter view from slightly above, the whole fiery blade centred and filling the circle; inside the ring behind the subject is a dark moody painterly textured atmospheric backdrop in deep dark charcoal-umber smoke with subtle warm glow, never plain white or flat grey; outside the circular rim is a pure flat solid light-grey (#D9D9D9) background edge to edge for clean cutout. Avoid: plain white or flat light-grey interior background, text, letters, numbers, watermark, signature, logo, extra frame or ornate border pattern, cropped subject, photo, 3D render, blurry, hands, people.
```

### produce-flame → `web/art/tokens/spells/produce-flame.webp`
```
a small dancing flame cupped in an open palm, warm orange light. painted fantasy spell token inside a thin dark bronze-iron circular rim, rich painterly brushwork, warm rim light, strong readable silhouette, three-quarter view from slightly above, the whole hand and flame centred and filling the circle; inside the ring behind the subject is a dark moody painterly textured atmospheric backdrop in deep dark charcoal-umber shadow with subtle warm firelight glow, never plain white or flat grey; outside the circular rim is a pure flat solid light-grey (#D9D9D9) background edge to edge for clean cutout. Avoid: plain white or flat light-grey interior background, text, letters, numbers, watermark, signature, logo, extra frame or ornate border pattern, cropped subject, photo, 3D render, blurry.
```

### shillelagh → `web/art/tokens/spells/shillelagh.webp`
```
a gnarled wooden club glowing with soft green nature magic, leaves sprouting. painted fantasy spell token inside a thin dark bronze-iron circular rim, rich painterly brushwork, warm rim light, strong readable silhouette, three-quarter view from slightly above, the whole glowing club centred and filling the circle; inside the ring behind the subject is a dark moody painterly textured atmospheric backdrop in deep dark forest-charcoal mist with subtle soft emerald glow, never plain white or flat grey; outside the circular rim is a pure flat solid light-grey (#D9D9D9) background edge to edge for clean cutout. Avoid: plain white or flat light-grey interior background, text, letters, numbers, watermark, signature, logo, extra frame or ornate border pattern, cropped subject, photo, 3D render, blurry, hands, people.
```

### dancing-lights → `web/art/tokens/spells/dancing-lights.webp`
```
four floating orbs of soft golden light drifting in a loose cluster with faint trails. painted fantasy spell token inside a thin dark bronze-iron circular rim, rich painterly brushwork, warm rim light, strong readable silhouette, three-quarter view from slightly above, all four glowing orbs centred inside the circle; inside the ring behind the subject is a dark moody painterly textured atmospheric backdrop in deep dark midnight-slate mist with subtle soft golden glow so the orbs shine brightly, never plain white or flat grey; outside the circular rim is a pure flat solid light-grey (#D9D9D9) background edge to edge for clean cutout. Avoid: plain white or flat light-grey interior background, text, letters, numbers, watermark, signature, logo, extra frame or ornate border pattern, cropped subject, photo, 3D render, blurry, hands, people.
```

### continual-flame → `web/art/tokens/spells/continual-flame.webp`
```
an ornate torch with a steady cold blue-green flame that gives no smoke. painted fantasy spell token inside a thin dark bronze-iron circular rim, rich painterly brushwork, warm rim light, strong readable silhouette, three-quarter view from slightly above, the whole torch centred and filling the circle; inside the ring behind the subject is a dark moody painterly textured atmospheric backdrop in deep dark slate-charcoal mist with subtle cool cyan glow, never plain white or flat grey; outside the circular rim is a pure flat solid light-grey (#D9D9D9) background edge to edge for clean cutout. Avoid: plain white or flat light-grey interior background, text, letters, numbers, watermark, signature, logo, extra frame or ornate border pattern, cropped subject, photo, 3D render, blurry, hands, people.
```

---

## Part 3 — 1 Prop Cutout Fix (No Regeneration Needed)

- **`web/art/tokens/props/shackles-wall.webp`** (and its 1024px master in `zkMenno/DungeonTracker-art` `art/props` `tokens/props/shackles-wall.png`):
  - Currently 100% opaque with a solid light-grey background below the stone wall.
  - Fix by running border flood-fill background removal on the bottom/side light-grey area, keeping the stone top + iron shackles opaque, and re-exporting both the 1024px RGBA PNG master and 256px RGBA WebP.

---

## Pass 2 Processing & Shipping Checklist

1. Generate the **37 NPC tokens** and **16 Spell tokens** in batches of 4–5 (`AspectRatio: "1:1"`).
2. Remove the `#D9D9D9` exterior background cleanly (corner-seeded flood-fill + 1px anti-aliased edge feathering) → `1024×1024` lossless RGBA PNG + `256×256` RGBA WebP.
3. Also fix the cutout on `shackles-wall` (prop).
4. Visually QA all 54 updated assets on a dark-background contact sheet — verify **zero** plain white/grey interior backgrounds and **zero** opaque corner artifacts.
5. Push updated high-res masters + WebPs to `zkMenno/DungeonTracker-art` (`art/npcs`, `art/spells`, `art/props`) and WebP archive branches in `zkMenno/DungeonTracker` (`art/npc-tokens-webp`, `art/spell-tokens-webp`, `art/props-tokens-webp`).
6. Update `web/art/tokens/{npcs,spells,props}/` + rebuild `index.json` hashes on a branch from `origin/staging`, run `npm run check` and `tools/verify.sh e2e-boardart`, squash-merge to `staging`, and fast-forward `main` when ready.
