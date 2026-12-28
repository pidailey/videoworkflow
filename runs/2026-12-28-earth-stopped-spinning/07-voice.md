# 07-voice — Earth stops spinning

- **Run:** `2026-12-28-earth-stopped-spinning` (v6, claimed revision `33`, format: `short` 9:16)
- **Assigned agent:** Gemini
- **Voice:** **Charon** (deep American male storyteller, `en-US`, single narrator, 1 generation call — no quota errors or retries)
- **Audio location (Google Drive only; never pushed to GitHub):** [earth_stopped_spinning_charon.wav](https://drive.google.com/file/d/12AfYEkabhBZCKSt3k4GHYXzSP3d7Bs5m/view?usp=drivesdk)
- **Artifact registration:** `id: narration`, `type: narration`, `verified: true` via `scripts/workflow.py artifact add/verify`

## Technical & Waveform Verification

- **Format:** WAV, `pcm_s16le`, `24,000 Hz`, mono (1 channel), `16-bit`, `bit_rate: 384,005 bps`
- **Duration:** `65.800 s` (`1,579,200` frames)
- **File size:** `3,158,444` bytes
- **SHA-256:** `955a3bc1ff0ee31e2ea364ce649613f7726a747e458be5e2e0998507ef289d1e`
- **Peak & tail check:** Peak `0.8726` (no clipping); max sample jump `1.1367`; tail decays cleanly down to `rms 0.0021`, `peak 0.0085` at `65.75 s` — **no trailing full-scale static burst detected**, no destructive trim needed.
- **Probe note:** `ffprobe -v error -show_streams -show_format -of json` ran in the paired local VM on the exact SHA-256-matched WAV bytes (`955a3bc1...`) because the remote controller sandbox did not have `ffprobe` installed.

## Exact Transcript (Unchanged from `05-critic.md` Approved Script)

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

*(Overall pace: `126` words / `65.80 s` = **`114.9 wpm`** including dramatic storytelling pauses.)*

## Take Deviations & Measured Pause Map (for `08-motion`)

- **No spoken word changes:** Approved `04-script.md` / `05-critic.md` text delivered verbatim with zero direction notes read aloud.
- **Runtime note:** Actual Charon storytelling take (`65.80 s`) runs longer than the earlier `~50 s` rough estimate due to deliberate dramatic pauses (`0.5–1.2 s` breaths between beats). Keep natural audio speed; let `08-motion` align beat cuts to the measured pauses below rather than time-stretching the voice.
- **Major detected pauses (`≥ 0.4 s`, `rms < 0.015`):**
  - `1.70–2.50 s` (`0.80 s`) — mid-hook breath (`B01`: *"Earth stops spinning."* | *"But you keep moving."*)
  - `4.20–4.90 s` (`0.70 s`) — end of `B01` → `B02`
  - `11.60–12.50 s` (`0.90 s`) — end of `B02` → `B03`
  - `20.10–21.00 s` (`0.90 s`) — end of `B03` → `B04`
  - `27.00–27.70 s` (`0.70 s`) — end of `B04` → `B05`
  - `31.00–31.70 s` (`0.70 s`) — end of `B05` → `B06`
  - `37.20–38.40 s` (`1.20 s`) — major pivot breath before `B07` (*"Now slow Earth gradually."*)
  - `42.60–43.30 s` (`0.70 s`) — end of `B07` → `B08`
  - `50.40–51.30 s` (`0.90 s`) — end of `B08` → `B09`
  - `58.20–59.20 s` (`1.00 s`) — end of `B09` → `B10`
  - `63.30–64.30 s` (`1.00 s`) — pause before loop line (*"Decide before..."*)

## Handoff

- Voice: Charon (`en-US`, `65.80 s`, `114.9 wpm` natural pace with deliberate dramatic pauses; WAV verified on Google Drive at [earth_stopped_spinning_charon.wav](https://drive.google.com/file/d/12AfYEkabhBZCKSt3k4GHYXzSP3d7Bs5m/view?usp=drivesdk), SHA-256 `955a3bc1ff0ee31e2ea364ce649613f7726a747e458be5e2e0998507ef289d1e`). Align `B01`–`B10` cuts to the measured pauses above—especially `1.70–2.50 s` (globe lock → keep moving), `37.20–38.40 s` (`1.20 s` pivot into `B07` gradual stop), `50.40–51.30 s` (`B09` `MODELED` oblate globe), and `63.30–64.30 s` (`B10` loop bridge into `B01`).
- Deviations: Take is `65.80 s` vs earlier `~50 s` estimate; do **not** speed up or stretch audio. Zero script deviations, zero clipping, clean tail fade.
- Art lock: Preserve `pidailey-ink-v1` palette, single lower Open Sans ExtraBold caption line (`baseline 0.766 / letterHeight 0.025`), solid **oblate** globe on `B09` (move only water, `MODELED` legible), and `B10` → `B01` frame match.
- Next: Ready for **Muse/Subhajit** (`08-motion`).
