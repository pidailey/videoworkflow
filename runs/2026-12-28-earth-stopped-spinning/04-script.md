# 04-script — Earth stops spinning (rev 2)

- **Run:** `2026-12-28-earth-stopped-spinning` (v6, revision `24`, format: `short` 9:16)
- **Assigned agent:** Gemini
- **Inputs verified:** `05-critic.md` (`FIX 72/100`), `03-hooks.md` (owner-selected Hook #2, heuristic `91/100`), `02-research.md` (NASA/Space.com, WorldAtlas, Esri ArcUser model, Maptive)
- **Creative direction:** `default` (`pidailey-ink-v1`, style `style-8eac53b09642abad`, motion `motion-0708975ed38fb9b0`, palette `#101010 / #501030 / #901030 / #705050 / #B09070 / #F0F0F0`, Open Sans ExtraBold single lower caption `baseline 0.766 / letterHeight 0.025`, beat guidance `1.967s`, original drawn assets only)
- **Target runtime:** ~50 s (10 beats, 126 spoken words at ~2.52 words/sec natural pace with breathing room)
- **Emotional arc:** Surprise → curiosity → grounded explanation (contrast sudden momentum with gradual change)

## Spoken Script (Read-Aloud Master)

> Earth stops spinning. But you keep moving.
>
> At the equator, the ground carries you east at about 1,670 kilometers per hour.
>
> In a thought experiment, the rock brakes instantly. Air, water, and anything loose keep going.
>
> Near the equator, supersonic winds rip east. Oceans surge over land.
>
> Near the poles, the sideways jolt barely registers.
>
> And you wouldn't float away. Spin offsets only about 0.3 percent of gravity.
>
> Now slow Earth gradually. Nothing flies sideways.
>
> But we still orbit the Sun, so you'd get about six months of daylight, then six of night, with sunrise in the west.
>
> If the solid bulge stayed put, one model shows the oceans draining into two polar seas.
>
> Which is worse: the sudden brake, or the endless day? Decide before...

*(Loop bridge back into Beat B01: "...Earth stops spinning. But you keep moving.")*

## Beat Sheet (Stable IDs, Action Words & Visible Consequences)

Every beat uses the `pidailey-ink` dark canvas (`#101010`), single lower caption line (`#F0F0F0`), and `1.967s` rhythmic pulse. Transitions use cuts/jumps matching `motion-0708975ed38fb9b0`.

| Beat ID | Approx. Window | Exact Spoken Line (Action Words in *Italics*) | On-Screen Text (Single Lower Line) | Visible Consequence (Original Ink Art) |
| :--- | :--- | :--- | :--- | :--- |
| `B01` | 0.0–3.0 s | Earth *stops* spinning. But you *keep moving*. | `BUT YOU KEEP MOVING` | Ink globe abruptly locks in place at 0–1 s with a hard cut; unanchored equator figure and burgundy (`#901030`) wind streak keep sliding east past a fixed equatorial marker. |
| `B02` | 3.0–7.9 s | At the equator, the ground *carries* you east at about 1,670 kilometers per hour. | `~1,670 KM/H EAST` | Camera pushes in on a spinning ring labeled equator; speedometer ink arc ticks to `1,670 km/h`. |
| `B03` | 7.9–13.8 s | In a thought experiment, the rock *brakes* instantly. Air, water, and anything loose *keep going*. | `THOUGHT EXPERIMENT` | Clean cutaway brake ring clamps solid rock (`#705050`) to a halt while translucent ink layers for atmosphere (`#901030`) and ocean (`#501030`) peel east across the paused silhouette. |
| `B04` | 13.8–18.7 s | Near the equator, supersonic winds *rip* east. Oceans *surge* over land. | `EQUATOR: AIR + OCEANS` | Heavy burgundy air ribbons shear sideways past simplified equatorial ink trees/buildings; dark ocean wave crest sweeps east across a stationary coastline. |
| `B05` | 18.7–22.6 s | Near the poles, the sideways jolt *barely registers*. | `POLES ≈ 0 KM/H` | Quick jump to a three-figure latitude diagram (equator, mid-latitude, pole). Eastward arrows shrink steeply toward the pole; pole figure only blinks. |
| `B06` | 22.6–28.5 s | And you wouldn't *float away*. Spin *offsets* only about 0.3 percent of gravity. | `GRAVITY STAYS ON` | Equator figure drops firmly onto the ink line; tiny `0.3%` wedge peels off a solid downward gravity arrow. (No `17×` gauge.) |
| `B07` | 28.5–32.5 s | Now *slow* Earth gradually. Nothing *flies* sideways. | `GRADUAL STOP` | Crisp flash/split clears flying debris; smooth slowing dial settles beside grounded buildings still upright. |
| `B08` | 32.5–39.4 s | But we still *orbit* the Sun, so you'd *get* about six months of daylight, then six of night, with sunrise in the west. | `~6 MO DAY / ~6 MO NIGHT` | Top-down orbital loop (`#B09070` Sun arc). Earth glides around without rotating; one hemisphere shifts from daylight to `#101010` night while a tiny compass ticks `W` for sunrise. |
| `B09` | 39.4–45.3 s | If the solid bulge *stayed put*, one model shows the oceans *draining* into two polar seas. | `MODELED: POLAR OCEANS` | Side-view solid oblate ink globe stays **oblate** (do not relax solid rock into a sphere); **only the water layer** drains away from the equatorial band to pool at both poles, revealing a dry equatorial band. **Explicitly labeled `MODELED`.** |
| `B10` | 45.3–50.2 s | Which is worse: the sudden brake, or the endless day? *Decide before*... | `WHICH IS WORSE?` | Split frame holds sudden-wind arrow vs. 6-month Sun dial, then snaps back cleanly to the `B01` locked ink globe frame so narration bridges straight into *"Earth stops spinning. But you keep moving."* |

## Revisions Applied from `05-critic.md`

1. **`B09` science & art fix:** Rewrote line to *"If the solid bulge stayed put, one model shows the oceans draining into two polar seas."* Art direction now keeps the solid globe **oblate** and moves **only the water**. `MODELED` remains visible.
2. **Pacing cut:** Trimmed from ~200 words to 126 spoken words so all 10 beats fit naturally in ~50 s.
3. **`B04` scope:** Added *"Near the equator"* before *"supersonic winds rip east."*
4. **`B06` trim:** Removed the *"17 times faster"* aside from both speech and art.
5. **`B10` loop seam:** Replaced *"while..."* with *"Decide before..."* → *"Earth stops spinning. But you keep moving."*

## Retention & Policy Verification

- **Open curiosity gap:** `B01` contradicts expectations (*ground stops, you don't*), `B06` flips the floating myth, `B07` pivots to gradual stop.
- **Loop ending:** `B10` (*"Decide before..."*) resolves grammatically into `B01` (*"Earth stops spinning. But you keep moving."*).
- **Comment trigger:** `B10` (*"Which is worse: the sudden brake, or the endless day?"*).
- **No measured retention claims or private analytics referenced.**

## Handoff

- Audience: Curious general science Shorts viewers; delivers why inertia pushes air/oceans/loose objects east in a sudden-stop thought experiment, debunks the floating myth, and separates sudden braking from a gradual stop.
- Voice: Measured, intrigued storyteller—not panicked or shouty. Emphasize **stops / keep moving** (`B01`), **rip / surge** (`B04`), **barely registers** (`B05`), **float away / 0.3 percent** (`B06`), **gradually** (`B07`), and **stayed put / draining** (`B09`). Leave a crisp half-beat after `B01`'s first sentence, a breathing pause before *"Now slow Earth gradually"* (`B07`), and let *"Decide before..."* (`B10`) hang slightly upward to loop cleanly into `B01`. Tone moves from surprise (`B01–B04`) → calm myth-busting (`B05–B06`) → wide-scale wonder (`B07–B09`) → direct question (`B10`).
- Art: Original `pidailey-ink` drawn assets only on `#101010` background (`#501030 / #901030 / #705050 / #B09070 / #F0F0F0`); single lower caption line (`baseline 0.766`, `letterHeight 0.025`, Open Sans ExtraBold); keep solid globe **oblate** on `B09` moving **only water** with `MODELED` clearly legible; match `B10`'s closing frame directly to `B01`'s opening globe.
- Next: Return to **Claude** (`05-critic`) for rescoring.
