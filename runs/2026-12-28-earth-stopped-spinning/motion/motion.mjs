// 08-motion — "What if Earth stopped spinning?" (pidailey-ink-v1, Short 540x960 design)
// Binds approved art/plan.json layers to measured narration word times
// (motion/alignment.json, faster-whisper on the verified Charon WAV, 65.80s).
// 09 renders via: const film = await buildFilm(); renderCodeAnimation({ ...film.render, audioSpec, outputMp4Path })
import { scene } from '../../../codevideo/motion/scene.mjs'
import { camera } from '../../../codevideo/motion/stage.mjs'
import { clamp, ease, pulse, spring, radians } from '../../../codevideo/motion/curves.mjs'
import alignment from './alignment.json' with { type: 'json' }

const planPath = new URL('../art/plan.json', import.meta.url).pathname
const INK = '#F0F0F0'
const BURGUNDY = '#901030'
const DEEP = '#501030'
const TAN = '#B09070'

// Draw a declared sprite rotated/scaled about its pivot point (x, y).
function placed(ctx, sprite, id, x, y, w, h, { angle = 0, alpha = 1 } = {}) {
  ctx.save()
  ctx.globalAlpha *= alpha
  ctx.translate(x, y)
  ctx.rotate(radians(angle))
  sprite(id, 0, 0, w, h)
  ctx.restore()
}

function arrow(ctx, x, y, len, color, width = 7) {
  if (len < 14) return
  ctx.save()
  ctx.strokeStyle = color
  ctx.fillStyle = color
  ctx.lineWidth = width
  ctx.lineCap = 'round'
  ctx.beginPath()
  ctx.moveTo(x, y)
  ctx.lineTo(x + len, y)
  ctx.stroke()
  ctx.beginPath()
  ctx.moveTo(x + len, y - width * 1.6)
  ctx.lineTo(x + len + width * 2.4, y)
  ctx.lineTo(x + len, y + width * 1.6)
  ctx.closePath()
  ctx.fill()
  ctx.restore()
}

function label(ctx, text, x, y, size = 34, color = INK, alpha = 1) {
  ctx.save()
  ctx.globalAlpha *= alpha
  ctx.font = `${size}px "Open Sans ExtraBold", sans-serif`
  ctx.textAlign = 'center'
  ctx.lineJoin = 'round'
  ctx.strokeStyle = '#101010'
  ctx.lineWidth = 8
  ctx.strokeText(text, x, y)
  ctx.fillStyle = color
  ctx.fillText(text, x, y)
  ctx.restore()
}

export function paintEpisode(ctx, shot, sprite, beat) {
  const { w, h, t, u, p, cue } = shot
  const layer = camera(shot, { pan: 6 * (0.5 - p), zoom: 0.02 * ease(p) })
  layer(ctx, 0.35, () => sprite('background', 0, 0, w, h))
  const bg = () => {}
  const cx = w / 2
  ctx.save()
  ctx.translate(0, 85) // fill the lower frame; caption band stays clear of faces

  switch (beat.id) {
    case 'b01': {
      // Globe spins, locks hard on "stops" (~0.26-1.06s); figure keeps sliding east.
      bg()
      const lock = ease(u / 0.9)
      const shake = u > 0.9 && u < 1.5 ? Math.sin((u - 0.9) * 40) * 3 * (1 - (u - 0.9) / 0.6) : 0
      layer(ctx, 1, () =>
        placed(ctx, sprite, 'globe', cx + shake, 410, 470, 397, { angle: -14 * (1 - lock) }),
      )
      const slide = ease(clamp((u - 1.2) / 3.2))
      const fx = 120 + 330 * slide
      layer(ctx, 1.15, () => {
        if (u > 2.2) placed(ctx, sprite, 'wind', fx - 260, 560, 330, 330, { alpha: 0.75 * ease((u - 2.2) / 0.5) })
        placed(ctx, sprite, 'figure', fx, 700, 190, 296, { angle: 7 * slide })
      })
      break
    }
    case 'b02': {
      // Push-in on equator; counter climbs to ~1,670 by the contact word.
      bg()
      const zoom = 1 + 0.22 * ease(p)
      layer(ctx, 1, () => placed(ctx, sprite, 'globe', cx, 430, 480 * zoom, 405 * zoom))
      const count = Math.round(1670 * ease(clamp(u / Math.max(cue, 0.01))))
      layer(ctx, 1.2, () => {
        label(ctx, count.toLocaleString('en-US'), cx, 150, 58, TAN)
        arrow(ctx, 90, 205, 300 * ease(clamp(u / Math.max(cue, 0.01))), BURGUNDY, 9)
        placed(ctx, sprite, 'figure', cx - 40 + 26 * Math.sin(t * 2.2), 720, 175, 272, { angle: 10 })
      })
      break
    }
    case 'b03': {
      // Brake clamps rock ~"brakes" (u≈2.1); air/ocean peel east to "going".
      bg()
      layer(ctx, 1, () => placed(ctx, sprite, 'globe', cx - 30, 420, 460, 389))
      const peel = ease(clamp((u - 2.1) / Math.max(cue - 2.1, 0.01)))
      layer(ctx, 1.2, () => {
        placed(ctx, sprite, 'wind', 40 + 300 * peel, 300, 400, 400, { alpha: 0.9 })
        placed(ctx, sprite, 'ocean', cx + 190 * peel, 760, 560, 270, { alpha: 0.95 })
        // brake ring clamp marks
        ctx.save()
        ctx.strokeStyle = TAN
        ctx.lineWidth = 10
        for (const s of [-1, 1]) {
          ctx.beginPath()
          ctx.arc(cx - 30, 420, 238, s > 0 ? -0.5 : Math.PI - 0.5, s > 0 ? 0.5 : Math.PI + 0.5)
          ctx.stroke()
        }
        ctx.restore()
      })
      break
    }
    case 'b04': {
      // Ribbons rip east; ocean surges over land on "surge".
      bg()
      const surge = ease(clamp((u - (cue - 0.7)) / 1.4))
      layer(ctx, 1.1, () => {
        const wx = -160 + ((t * 260) % 520)
        placed(ctx, sprite, 'wind', wx, 330, 460, 460)
        placed(ctx, sprite, 'wind', wx - 520, 330, 460, 460, { alpha: 0.7 })
        placed(ctx, sprite, 'figure', 150 + 8 * Math.sin(t * 9), 690, 185, 288, { angle: 13 })
        placed(ctx, sprite, 'ocean', cx + 120 * surge, 800 - 90 * surge, 640, 308)
      })
      break
    }
    case 'b05': {
      // Latitude arrows shrink equator -> pole; pole figure only blinks.
      bg()
      layer(ctx, 0.9, () => placed(ctx, sprite, 'globe', cx, 460, 430, 363))
      layer(ctx, 1.2, () => {
        const rows = [
          [300, 46],
          [430, 300],
          [560, 170],
        ]
        rows.forEach(([y, len], i) => {
          const grow = ease(clamp((u - i * 0.55) / 0.8))
          arrow(ctx, 80, y, len * grow, i === 0 ? TAN : BURGUNDY, 8)
        })
        const blink = pulse((t % 2.9) / 0.14)
        placed(ctx, sprite, 'figure', cx + 60, 300, 130, 202 * (1 - 0.06 * blink))
      })
      break
    }
    case 'b06': {
      // Grounded figure; big gravity arrow, tiny 0.3% wedge peels at "gravity".
      bg()
      layer(ctx, 0.8, () => placed(ctx, sprite, 'globe', cx, 330, 380, 321, { alpha: 0.85 }))
      const drop = spring(clamp(u / 0.7))
      const wedge = ease(clamp((u - cue) / 0.9))
      layer(ctx, 1.2, () => {
        // gravity arrow (down)
        ctx.save()
        ctx.strokeStyle = INK
        ctx.fillStyle = INK
        ctx.lineWidth = 16
        ctx.lineCap = 'round'
        ctx.beginPath()
        ctx.moveTo(cx + 150, 300)
        ctx.lineTo(cx + 150, 560)
        ctx.stroke()
        ctx.beginPath()
        ctx.moveTo(cx + 118, 548)
        ctx.lineTo(cx + 182, 548)
        ctx.lineTo(cx + 150, 606)
        ctx.closePath()
        ctx.fill()
        // tiny wedge peeling east off the shaft
        ctx.fillStyle = BURGUNDY
        ctx.beginPath()
        const wx = cx + 158 + 90 * wedge
        ctx.moveTo(wx, 330)
        ctx.lineTo(wx + 26, 380)
        ctx.lineTo(wx, 430)
        ctx.closePath()
        ctx.fill()
        ctx.restore()
        if (wedge > 0.1) label(ctx, '0.3%', cx + 205 + 90 * wedge, 320, 30, TAN, wedge)
        placed(ctx, sprite, 'figure', cx - 60, 560 + 150 * drop, 195, 303)
      })
      break
    }
    case 'b07': {
      // Gradual stop: globe rotation eases out, dial settles, figure calm.
      bg()
      const spin = 26 * (1 - ease(clamp(p * 1.15)))
      layer(ctx, 1, () => placed(ctx, sprite, 'globe', cx - 70, 430, 430, 363, { angle: -spin }))
      layer(ctx, 1.2, () => {
        // slowing dial
        const dx = cx + 165
        const dy = 300
        ctx.save()
        ctx.strokeStyle = INK
        ctx.lineWidth = 7
        ctx.beginPath()
        ctx.arc(dx, dy, 62, 0, Math.PI * 2)
        ctx.stroke()
        const needle = -2.2 + 2.2 * ease(clamp(p * 1.2))
        ctx.strokeStyle = BURGUNDY
        ctx.lineWidth = 9
        ctx.lineCap = 'round'
        ctx.beginPath()
        ctx.moveTo(dx, dy)
        ctx.lineTo(dx + 48 * Math.sin(needle), dy - 48 * Math.cos(needle))
        ctx.stroke()
        ctx.restore()
        placed(ctx, sprite, 'figure', cx + 90, 730, 180, 280, { angle: 2 * Math.sin(t * 1.6) })
      })
      break
    }
    case 'b08': {
      // Orbit without rotating: sun-orbit layer revolves slowly; W ticks at "west".
      bg()
      const orbit = -16 + 32 * ease(p)
      layer(ctx, 0.95, () => placed(ctx, sprite, 'sun-orbit', cx, 440, 520, 433, { angle: orbit }))
      layer(ctx, 1.2, () => {
        placed(ctx, sprite, 'figure', cx - 150, 760, 165, 257)
        if (u >= cue - 0.15) label(ctx, 'W', cx + 150, 640, 52, TAN, ease((u - cue + 0.15) / 0.4))
        label(ctx, 'DAY', cx - 150, 190, 30, TAN, 0.9)
        label(ctx, 'NIGHT', cx + 150, 190, 30, INK, 0.9)
      })
      break
    }
    case 'b09': {
      // MODELED polar seas: solid stays oblate; only water drains equator -> poles.
      bg()
      layer(ctx, 1, () => placed(ctx, sprite, 'polar-seas', cx, 440, 480, 405))
      const drain = ease(clamp((u - 1.2) / Math.max(cue - 1.2, 0.01)))
      layer(ctx, 1.15, () => {
        ctx.save()
        // growing polar water caps over the static art
        ctx.fillStyle = DEEP
        for (const s of [-1, 1]) {
          ctx.beginPath()
          ctx.ellipse(cx, 440 + s * (158 - 18 * drain), 118 + 44 * drain, 24 + 18 * drain, 0, 0, Math.PI * 2)
          ctx.fill()
        }
        // dry equatorial band revealed as water leaves
        ctx.fillStyle = TAN
        ctx.globalAlpha = 0.15 + 0.4 * drain
        ctx.fillRect(cx - 205, 440 - 13 - 14 * drain, 105, 26 + 28 * drain)
        ctx.fillRect(cx + 100, 440 - 13 - 14 * drain, 105, 26 + 28 * drain)
        ctx.restore()
        placed(ctx, sprite, 'figure', cx + 175, 760, 165, 257, { angle: -6 })
      })
      break
    }
    case 'b10': {
      // Split sudden vs gradual, snap to b01 opening frame on "decide" for the loop.
      bg()
      const snapAt = cue - 0.36 // "decide" onset, just before contact "before"
      if (u < snapAt) {
        const split = ease(clamp(u / 0.6))
        layer(ctx, 1, () => {
          placed(ctx, sprite, 'wind', -40 + 60 * split, 300, 380, 380)
          placed(ctx, sprite, 'sun-orbit', cx + 120, 560, 360, 300, { angle: 10 * split })
          placed(ctx, sprite, 'figure', cx, 760, 180, 280)
        })
        layer(ctx, 1.25, () => {
          ctx.save()
          ctx.strokeStyle = TAN
          ctx.lineWidth = 5
          ctx.setLineDash([14, 12])
          ctx.beginPath()
          ctx.moveTo(cx, 120)
          ctx.lineTo(cx, 700)
          ctx.stroke()
          ctx.restore()
        })
      } else {
        // Match b01 opening composition exactly (locked globe, figure sliding).
        const v = u - snapAt
        layer(ctx, 1, () => placed(ctx, sprite, 'globe', cx, 410, 470, 397))
        const slide = ease(clamp(v / 1.4))
        layer(ctx, 1.15, () => {
          placed(ctx, sprite, 'wind', 120 + 330 * slide - 260, 560, 330, 330, { alpha: 0.75 })
          placed(ctx, sprite, 'figure', 120 + 330 * slide, 700, 190, 296, { angle: 7 * slide })
        })
      }
      break
    }
    default:
      bg()
  }
  ctx.restore()
}

export async function buildFilm() {
  return scene(planPath, alignment, paintEpisode)
}

export { alignment }
