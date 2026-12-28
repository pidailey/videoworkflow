# 04-script — Earth stops spinning

- **Run:** `2026-12-28-earth-stopped-spinning` (v6, claimed revision `20`, format: `short` 9:16)
- **Assigned agent:** Gemini
- **Inputs verified:** `03-hooks.md` (owner-selected Hook #2, heuristic `91/100`), `02-research.md` (NASA/Space.com, WorldAtlas, Esri ArcUser model, Maptive)
- **Creative direction:** `default` (`pidailey-ink-v1`, style `style-8eac53b09642abad`, motion `motion-0708975ed38fb9b0`, palette `#101010 / #501030 / #901030 / #705050 / #B09070 / #F0F0F0`, Open Sans ExtraBold single lower caption `baseline 0.766 / letterHeight 0.025`, beat guidance `1.967s`, original drawn assets only)
- **Target runtime:** ~51 s (10 beats, ~140 spoken words at natural explanatory pace with deliberate breathing room)
- **Emotional arc:** Surprise → curiosity → grounded explanation (contrast sudden momentum with gradual change)

## Spoken Script (Read-Aloud Master)

> Earth stops spinning. But you keep moving.
>
> At the equator, solid ground carries everything east at about 1,670 kilometers per hour. If a thought-experiment brake froze the rock overnight, the air, oceans, and anything unanchored wouldn't get the memo.
>
> Supersonic winds would slam east past fixed coastlines. Oceans would surge across the land. Meanwhile, near the poles, where spin speed is almost zero, the sideways jolt barely registers.
>
> And no—you wouldn't float into space. Gravity doesn't switch off. Spin cancels only about 0.3 percent of it; Earth would need to spin 17 times faster to lift you.
>
> Now switch scenarios. If Earth slowed *gradually* instead, nothing flies sideways. Because we still orbit the Sun every 365 days, one day stretches into six months of daylight, then six months of night—with the Sun rising in the west.
>
> Without the equatorial bulge, models even show the oceans migrating poleward into two polar seas.
>
> At your latitude, which would hit harder—the sudden brake or the endless year-long day? Comment below, and picture the ground freezing beneath you while...

*(Loop bridge back into Beat B01: "...Earth stops spinning. But you keep moving.")*

## Beat Sheet (Stable IDs, Action Words & Visible Consequences)

Every beat uses the `pidailey-ink` dark canvas (`#101010`), single lower caption line (`#F0F0F0`), and `1.967s` rhythmic pulse. Transitions use cuts/jumps matching `motion-0708975ed38fb9b0`.

| Beat ID | Approx. Window | Exact Spoken Line (Action Words in *Italics*) | On-Screen Text (Single Lower Line) | Visible Consequence (Original Ink Art) |
| :--- | :--- | :--- | :--- | :--- |
| `B01` | 0.0–3.0 s | Earth *stops* spinning. But you *keep moving*. | `BUT YOU KEEP MOVING` | Ink globe abruptly locks in place at 0–1 s with a hard cut; unanchored equator figure and burgundy (`#901030`) wind streak keep sliding east past a fixed equatorial marker. |
| `B02` | 3.0–7.9 s | At the equator, solid ground *carries* everything east at about 1,670 kilometers per hour. | `~1,670 KM/H EAST` | Camera pushes in (zoom `0.0655` feel) on a spinning ring labeled equator; speedometer ink arc ticks to `1,670 km/h` (`1,037 mph` implied visually via scale, not overcrowded). |
| `B03` | 7.9–12.8 s | If a thought-experiment brake *froze* the rock overnight, the air, oceans, and anything unanchored wouldn't get the memo. | `THOUGHT EXPERIMENT` | Clean cutaway brake ring clamps solid rock (`#705050`) to a halt while translucent ink layers for atmosphere (`#901030`) and ocean (`#501030`) peel east across the paused silhouette. |
| `B04` | 12.8–17.7 s | Supersonic winds would *slam* east past fixed coastlines. Oceans would *surge* across the land. | `AIR + OCEANS KEEP GOING` | Heavy burgundy air ribbons shear sideways past simplified ink trees/buildings; dark ocean wave crest sweeps east across a stationary shore line. |
| `B05` | 17.7–23.6 s | Meanwhile, near the poles, where spin speed is almost zero, the sideways jolt *barely registers*. | `POLES ≈ 0 KM/H` | Quick jump to a three-figure latitude diagram (equator, mid-latitude, pole). Eastward arrows shrink steeply toward the pole (`v = v_eq × cos(lat)` visual intuition); pole figure only blinks. |
| `B06` | 23.6–29.5 s | And no—you wouldn't *float* into space. Gravity doesn't *switch off*. Spin *cancels* only about 0.3 percent of it; Earth would need to *spin* 17 times faster to lift you. | `GRAVITY STAYS ON` | Equator figure briefly checks upward, drops firmly onto the ink line; tiny `0.3%` wedge peels off a solid downward gravity arrow, contrasted with a ghosted `17×` redline gauge. |
| `B07` | 29.5–33.5 s | Now *switch* scenarios. If Earth *slowed gradually* instead, nothing flies sideways. | `GRADUAL STOP` | Crisp flash/split transition clears flying debris. Left side holds a cracked "sudden" icon paused; right side shows a smooth slowing dial with grounded buildings still upright. |
| `B08` | 33.5–40.4 s | Because we still *orbit* the Sun every 365 days, one day *stretches* into six months of daylight, then six months of night—with the Sun *rising* in the west. | `~6 MO DAY / ~6 MO NIGHT` | Top-down orbital loop (`365 days`, warm `#B09070` Sun arc). Earth glides around without rotating; one hemisphere shifts from harsh warm daylight to deep `#101010` night while a tiny compass ticks `W` for sunrise. |
| `B09` | 40.4–45.3 s | Without the equatorial bulge, models even show the oceans *migrating* poleward into two polar seas. | `MODELED: POLAR OCEANS` | Side-view slightly oblate ink globe relaxes into a sphere; water level drains away from the middle band to pool at north and south poles, revealing a dry equatorial band. **Explicitly labeled `MODELED`.** |
| `B10` | 45.3–51.2 s | At your latitude, which would *hit* harder—the sudden brake or the endless year-long day? Comment below, and picture the ground *freezing* beneath you while... | `WHICH HITS HARDER?` | Split frame holds sudden-wind arrow vs. 6-month Sun dial for the viewer prompt, then snaps back cleanly to the `B01` locked ink globe frame so narration bridges straight into *"Earth stops spinning. But you keep moving."* |

## Retention & Policy Verification

- **Open curiosity gap:** `B01` contradicts expectations (*ground stops, you don't*) and withholds the mechanism until `B02–B04`; `B06` flips the space-floating myth; `B07` resets curiosity for the second scenario (*gradual stop*).
- **Loop ending:** `B10` ends on an incomplete rhythmic breath (*"...freezing beneath you while..."*) that resolves grammatically and visually into `B01` (*"Earth stops spinning. But you keep moving."*).
- **Comment trigger:** `B10` asks a latitude-specific choice question (*sudden brake vs. endless year-long day*).
- **Scientific guardrails verified:**
  - Sudden stop framed strictly as a **thought experiment** (`B03`).
  - Latitude dependence explicit (`B05`) — does not imply everyone feels ~1,670 km/h.
  - Gravity stays on (`B06`, `~0.3%`, `17×` faster to lift off).
  - Sudden and gradual scenarios explicitly separated (`B07`).
  - Orbital period (`365 days`) drives `~6 months` day/night with Sun rising in the west (`B08`).
  - Poleward ocean migration explicitly labeled **`MODELED`** (`B09`, Witold Fraczek / Esri ArcUser model).
  - No measured retention claims or unverified private analytics referenced.

## Handoff

- Audience: Curious general science Shorts viewers; delivers why inertia pushes air/oceans/unanchored objects east in a sudden-stop thought experiment, debunks the zero-gravity myth, and separates sudden braking from a gradual stop.
- Voice: Measured, intrigued storyteller—not panicked or shouty. Emphasize **stops / keep moving** (`B01`), **slam / surge** (`B04`), **barely registers** (`B05`), **no / switch off / 17 times** (`B06`), **gradually** (`B07`), and **migrating / modeled** (`B09`). Leave a crisp half-beat after `B01`'s first sentence, a breathing pause before *"Now switch scenarios"* (`B07`), and let `B10` trail slightly upward so it loops cleanly into `B01`. Shift tone from surprise/energy (`B01–B04`) → calm myth-busting (`B05–B06`) → wide-scale wonder (`B07–B09`) → direct viewer question (`B10`).
- Art: Original `pidailey-ink` vector/drawn assets only on `#101010` background with `#501030 / #901030 / #705050 / #B09070 / #F0F0F0`; single lower caption line (`baseline 0.766`, `letterHeight 0.025`, Open Sans ExtraBold); keep `MODELED` clearly legible on `B09` and match `B10`'s closing frame directly to `B01`'s opening globe.
- Next: Ready for **Claude** (`05-critic`) to review scientific fidelity, pacing, loop seam, and caption load against `02-research.md` and `03-hooks.md`.
