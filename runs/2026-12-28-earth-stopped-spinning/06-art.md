# 06-art — Earth stops spinning

- Run: `2026-12-28-earth-stopped-spinning`; agent: Muse/Subhajit; claimed revision 29
- Inputs: approved storyline (rev 29), 05-critic PASS 86/100, final script beats B01–B10 unchanged, 01-reference default direction
- Style: pidailey-ink-v1, presets style `style-8eac53b09642abad` / motion `motion-0708975ed38fb9b0`, captionPreset `style-8eac53b09642abad`
- Palette: `#101010 / #501030 / #901030 / #705050 / #B09070 / #F0F0F0`; single lower caption line, baseline 0.766, letterHeight 0.025, protected lower band; no logo/caption burned into art layers (renderer adds them)
- Checker: `node codevideo/check.mjs runs/2026-12-28-earth-stopped-spinning/art/plan.json` → style pidailey-ink-v1, format short, 10 beats. All 8 SVGs XML-valid; thumbnail rendered and visually inspected (1080×1920).

## Character sheet
Small round-headed ink figure in a burgundy coat, long scarf trailing east, wide eyes; slides, leans, blinks, stands firm.
Original silhouette: oversized round paper-white head, triangular burgundy coat, stick limbs with sand shoes, scarf as the eastward-motion tell. Expressive range: wide-eyed slide (B01), brace (B03–B04), blink (B05), grounded grin (B06), calm stand (B07), camera look (B10). Pivot at feet `[0.5, 1]`.

## Environment sheet
Dark ink void with an oblate Earth, equator ring, burgundy air ribbons, ocean crest, Sun orbit arc and polar seas; caption-safe lower band.
Depth planes: far = background stars / sun-orbit; subject = globe, figure, polar-seas; prop = ocean; fx = wind ribbons. Recurring props: equator ring with east arrow, pause bars on locked globe, MODELED polar-seas globe (solid stays oblate, only water moves).

## Storyboard (plan.json beats b01–b10 = script B01–B10)
| Beat | Purpose / composition | Action | Transition |
|---|---|---|---|
| B01 | Hook: locked globe centre, figure sliding east past fixed marker | Globe locks on "stops"; figure/scarf keep moving | Hard cut in, action in first second |
| B02 | Scale: push-in on equator ring, speed arc | Ring spins, ticks climb to ~1,670 km/h | Cut |
| B03 | Mechanism: cutaway brake ring on rock | Air/ocean layers peel east off paused rock | Cut |
| B04 | Consequence: low coastline, ribbons + crest east | Supersonic ribbons rip; ocean surges over land | Jump |
| B05 | Contrast: latitude diagram equator→pole | East arrows shrink; pole figure blinks | Jump |
| B06 | Myth-bust: grounded figure, big gravity arrow | Tiny 0.3% wedge peels off solid arrow (simple graphic) | Cut |
| B07 | Pivot: slowing dial, upright buildings | Dial settles; nothing flies sideways | Flash/split clear |
| B08 | Wonder: top-down Sun orbit, non-rotating Earth | Hemisphere day→night, W sunrise tick; let voice extend beat | Cut |
| B09 | Model: oblate globe, MODELED legible | Only water drains equator→poles, dry band revealed | Cut |
| B10 | Loop: split wind vs Sun dial → B01 frame | Split holds, snaps to locked-globe opening | Snap/loop |

Typography: on-screen lines exactly as script beat sheet, one lower line, Open Sans ExtraBold, no box, no duplicate headings. Thumbnail base `art/thumbnail.svg`: "EARTH STOPS. YOU DON'T." over locked oblate globe, equator east-arrow, figure sliding with wind ribbons; registered as artifact `thumbnail` at its repo path and verified.

## Assets (original, code-drawn SVG under art/)
- `plan.json` — presets, captionPreset, palette, character, environment, caption geometry, 8 assets with planes/pivots, 10 beats with first/action words, captions, composition, change, reaction, layers
- `background.svg` (far), `globe.svg` (subject), `figure.svg` (subject), `wind.svg` (fx), `ocean.svg` (prop), `sun-orbit.svg` (far), `polar-seas.svg` (subject), `thumbnail.svg` (thumbnail base)

## Handoff
- Character: Small round-headed ink figure in a burgundy coat, long scarf trailing east, wide eyes; slides, leans, blinks, stands firm.
- Environment: Dark ink void with an oblate Earth, equator ring, burgundy air ribbons, ocean crest, Sun orbit arc and polar seas; caption-safe lower band.
- Voice next: keep script text/beat IDs exact; B08 may extend with natural timing, B06 graphic stays simple.
- Motion later: use plan.json layers/pivots/reactions; B10 closing frame matches B01 opening; B09 solid globe stays oblate, only water moves, MODELED legible.
