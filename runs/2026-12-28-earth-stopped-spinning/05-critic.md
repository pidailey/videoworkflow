# 05-critic — Earth stops spinning

- Run: `2026-12-28-earth-stopped-spinning`; agent: Claude; claimed revision 23
- Verdict: **FIX — 72/100** (heuristic, pass is 80; not measured retention)
- Checked against 02-research and 04-script. Studio analytics not used. Sources not re-fetched.

## Ranked issues
1. **B09, science error.** The cited model keeps the solid Earth's bulge and removes the spin, so water drains to the poles. "Without the equatorial bulge" says the opposite. Art direction "globe relaxes into a sphere" is also wrong: keep the solid globe oblate and move only the water.
2. **All beats, pacing.** The script is about 200 words, not ~140, and will not fit ~51 s at a natural pace.
3. **B04.** "Supersonic" holds near the equator only; say so.
4. **B06.** The "17 times faster" aside slows the middle. Cut it from speech and art.
5. **B10.** Ending "while..." joins awkwardly to the hook. Use "before...".

## Exact line changes / proposed script (~135 words)
- B01: Earth stops spinning. But you keep moving.
- B02: At the equator, the ground carries you east at about 1,670 kilometers per hour.
- B03: In a thought experiment, the rock brakes instantly. Air, water, and anything loose keep going.
- B04: Near the equator, supersonic winds rip east. Oceans surge over land.
- B05: Near the poles, the sideways jolt barely registers.
- B06: And you wouldn't float away. Spin offsets only about 0.3 percent of gravity.
- B07: Now slow Earth gradually. Nothing flies sideways.
- B08: But we still orbit the Sun, so you'd get about six months of daylight, then six of night, with sunrise in the west.
- B09: If the solid bulge stayed put, one model shows the oceans draining into two polar seas.
- B10: Which is worse: the sudden brake, or the endless day? Decide before...

Loop: "Decide before..." then "Earth stops spinning."

## Handoff
- Apply the B09 narration and art fix first.
- Use the shortened lines; keep the B01 hook unchanged.
- Recheck beat timings against about 135 words.
- Keep `MODELED` visible on B09.
- Return to 05-critic for rescoring.
