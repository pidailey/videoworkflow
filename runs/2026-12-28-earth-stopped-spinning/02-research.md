# 02-research — 2026-12-28-earth-stopped-spinning

- **Run:** `2026-12-28-earth-stopped-spinning` (v6, revision `15`, format: `short`, vertical `9:16`)
- **Assigned agent:** Gemini (`manual_assignments["02-research"]`, source head `3e6faed`)
- **Inputs verified:** `runs/2026-12-28-earth-stopped-spinning/01-reference.md` (`done`, `Muse/Subhajit`)
- **Creative direction:** `default` (`pidailey-ink-v1`, style `style-8eac53b09642abad`, motion `motion-0708975ed38fb9b0`, palette `#101010 / #501030 / #901030 / #705050 / #B09070 / #F0F0F0`, Open Sans ExtraBold baseline `0.766` / letterHeight `0.025`, beat `1.967s`, zoom `0.0655`, pan `[-0.0361, -0.0297]`, cuts `20` / flash `2` / jump `4`)
- **Outlier ratios:** NOT MEASURED (no channel-median baseline dataset collected for this run)

## Verified Core Facts & Guardrails

- **Equatorial rotational speed:** Earth's equatorial circumference is roughly **40,070 km (24,898 mi)** (NASA figures via [Space.com](https://www.space.com/33527-how-fast-is-earth-moving.html)). Dividing by 24 hours gives **~1,670 km/h (1,037 mph)** eastward at the equator, falling with latitude to near zero at the poles (`v = v_eq × cos(lat)`).
- **Two distinct scenarios — never conflate them:**
  1. **Sudden stop (thought experiment only — no known natural force could cause it):** Solid Earth halts, but the atmosphere, oceans, and unanchored objects retain eastward momentum up to **~1,670 km/h** at the equator (supersonic winds faster than the speed of sound, massive eastward ocean surges). At the poles, linear rotational speed is near zero, so the lateral jolt would be minimal. [Space.com](https://www.space.com/33527-how-fast-is-earth-moving.html) · [WorldAtlas](https://space.worldatlas.com/space/what-if-earth-stopped-spinning.html)
  2. **Gradual stop:** Nothing is flung sideways. Because Earth still completes one orbit around the Sun every **365.25 days** (at **~107,226 km/h / 66,627 mph**), the solar day stretches toward a full year (~6 months of daylight and ~6 months of night at most latitudes, with the Sun rising in the west). [Space.com](https://www.space.com/33527-how-fast-is-earth-moving.html) · [WorldAtlas](https://space.worldatlas.com/space/what-if-earth-stopped-spinning.html)
- **Gravity does NOT switch off:** Equatorial spin currently cancels only **~0.3% of gravity**. Earth would need to spin ~17× faster (~28,437 km/h at the equator) to fling unanchored objects into space. Nothing flies off into space if rotation stops. [Maptive](https://www.maptive.com/what-would-happen-if-the-earth-stopped-rotating/)
- **Poleward ocean migration (MODELED, not a live prediction):** Witold Fraczek's Esri ArcUser model (*"If the Earth Stood Still: Modeling the Absence of Centrifugal Force"*) illustrates that without centrifugal force maintaining Earth's equatorial bulge, oceans would gradually migrate toward the poles into two polar oceans separated by an equatorial supercontinent. Flag this on screen/in narration as a **modeled scenario**, not a guaranteed future coastline. [Esri ArcUser](https://www.esri.com/about/newsroom/arcuser/what-would-happen-if-earth-stopped-spinning)
- **Weather & magnetic field:** Without rotation, the Coriolis effect disappears — shutting down trade winds, jet streams, and rotating hurricanes. Long-term loss of spin-structured flow in the liquid outer core would weaken/collapse the magnetosphere, exposing the surface to solar wind and coronal mass ejections. [WorldAtlas](https://space.worldatlas.com/space/what-if-earth-stopped-spinning.html) · [Space.com](https://www.space.com/33527-how-fast-is-earth-moving.html) · [Maptive](https://www.maptive.com/what-would-happen-if-the-earth-stopped-rotating/)

## Ranked Short Angles (≤5)

1. **(Recommended) "Earth Stops. The Air Doesn't." (Sudden vs. Gradual Split)** — Low risk | Outlier ratio: NOT MEASURED
   - *Core story:* Open directly on the thought experiment ("Earth stops. The air doesn't."), show why eastward momentum hits ~1,670 km/h at the equator (but ~0 at the poles), clarify that gravity never switches off, then contrast that instant-halt chaos with a gradual stop (6-month day/night and modeled polar oceans).
   - *Visible event to animate:* Earth mid-spin suddenly brakes while air streams and ocean ribbons streak east past a fixed `pidailey-ink` character; then a clean split-screen snaps to a slow-stop globe where water drains toward both poles.
   - *Evidence:* [Space.com](https://www.space.com/33527-how-fast-is-earth-moving.html), [Esri ArcUser](https://www.esri.com/about/newsroom/arcuser/what-would-happen-if-earth-stopped-spinning), [WorldAtlas](https://space.worldatlas.com/space/what-if-earth-stopped-spinning.html).

2. **"Where You'd Be Safest If Earth Hit the Brakes"** — Low risk | Outlier ratio: NOT MEASURED
   - *Core story:* Rotational speed drops from ~1,670 km/h at the equator to ~0 km/h at the poles — turning latitude into a survival dial during a sudden-stop thought experiment.
   - *Visible event to animate:* Three tiny characters placed at the equator, 45° latitude, and the North Pole as a big speed gauge spins down from redline to zero when the planet brakes.
   - *Evidence:* [Space.com](https://www.space.com/33527-how-fast-is-earth-moving.html), [WorldAtlas](https://space.worldatlas.com/space/what-if-earth-stopped-spinning.html).

3. **"Two Polar Oceans, One Giant Equator Continent (Modeled)"** — Low risk | Outlier ratio: NOT MEASURED
   - *Core story:* If Earth slowed gradually, centrifugal force vanishes, the equatorial bulge relaxes, and Esri's classic model shows water pooling at both poles while the equatorial seafloor turns dry.
   - *Visible event to animate:* Side-view bulging blue ocean shell flattens into a sphere, draining downward and upward off the equator to reveal an ink-drawn supercontinent band (explicitly labeled *Model*).
   - *Evidence:* [Esri ArcUser](https://www.esri.com/about/newsroom/arcuser/what-would-happen-if-earth-stopped-spinning).

4. **"One Day Would Last a Whole Year"** — Low risk | Outlier ratio: NOT MEASURED
   - *Core story:* Stopping rotation doesn't stop Earth's ~107,226 km/h orbit around the Sun — so a single day-night cycle stretches to 365 days (~6 months day, ~6 months night, Sun rising in the west).
   - *Visible event to animate:* A calendar rips away while the Sun barely creeps across a frozen horizon, flipping between scorching red daylight and deep-ink night.
   - *Evidence:* [Space.com](https://www.space.com/33527-how-fast-is-earth-moving.html), [WorldAtlas](https://space.worldatlas.com/space/what-if-earth-stopped-spinning.html).

5. **"Why Stopping Spin Won't Fling You Into Space"** — Medium risk | Outlier ratio: NOT MEASURED
   - *Core story:* Myth-busting angle: spin cancels only ~0.3% of gravity at the equator; you'd have to spin ~17× faster (~28,437 km/h) to lift off, and stopping actually leaves gravity slightly stronger while momentum kills sideways.
   - *Visible event to animate:* A viewer character braces to float upward, drops firmly onto the ground, then immediately gets hit sideways by rushing wind lines.
   - *Evidence:* [Maptive](https://www.maptive.com/what-would-happen-if-the-earth-stopped-rotating/), [Space.com](https://www.space.com/33527-how-fast-is-earth-moving.html).

## Handoff

- **Decision:** Recommend Angle 1 (*"Earth Stops. The Air Doesn't."*) | **Reason:** Directly matches the `01-reference.md` hook seed, delivers instant 1–3s kinetic visual payoff for `pidailey-ink`, keeps sudden vs. gradual stops scientifically distinct, and stays low risk.
- **Audience:** Curious general YouTube Shorts viewers who enjoy fast, accurate "what-if" science explainers.
- **Creative direction:** `default` (`pidailey-ink-v1`, style `style-8eac53b09642abad`, motion `motion-0708975ed38fb9b0`); original code-drawn art only, one lower caption line.
- **Controller note:** Report saved at `runs/2026-12-28-earth-stopped-spinning/02-research.md`; `state.json` was not hand-edited (controller `claim`/`complete` and owner `topic` gate approval remain pending).
- **Next step:** Owner topic approval gate, then `03-hooks` is recorded as assigned to **ChatGPT**.
