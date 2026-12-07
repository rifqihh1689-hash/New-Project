import { useEffect, useRef, useState } from 'react'
import { fullMotion } from '../lib/motion'

const DURATION = 650
const easeOut = (t: number) => 1 - (1 - t) ** 3
/** Hanya sekian digit paling kanan yang "berputar"; sisanya diam supaya murah di perangkat lemah. */
const MOVING_DIGITS = 3

/** Teks akhir yang sudah pernah beranimasi di sesi ini: dibuka lagi (pindah halaman) langsung tampil tanpa animasi. */
const animated = new Set<string>()
const remember = (text: string) => {
  if (animated.size > 300) animated.clear()
  animated.add(text)
}

interface Shown {
  target: number
  text: string
  progress: number
}

/**
 * Menghitung menuju `value`. React hanya dirender ulang saat teks yang tampil benar-benar berubah
 * (bukan tiap frame), dan tanpa animasi bila nilai itu sudah pernah ditampilkan di sesi ini.
 */
function useCountUp(value: number, format: (n: number) => string): Shown {
  const finalText = Number.isFinite(value) ? format(value) : String(value)
  const skip = !Number.isFinite(value) || !fullMotion() || animated.has(finalText)
  const [state, setState] = useState<Shown>(() => ({ target: value, text: skip ? finalText : format(value * 0.9), progress: skip ? 1 : 0 }))
  const shown = useRef(skip ? value : value * 0.9)
  const fmt = useRef(format)
  useEffect(() => {
    fmt.current = format
  })
  useEffect(() => {
    if (skip) {
      shown.current = value
      return
    }
    const from = shown.current
    const frame = { id: 0 }
    const start = performance.now()
    let last = ''
    const tick = (now: number) => {
      const t = from === value ? 1 : Math.min(1, (now - start) / DURATION)
      const current = t >= 1 ? value : from + (value - from) * easeOut(t)
      shown.current = current
      const text = fmt.current(current)
      if (t >= 1) remember(text)
      if (text !== last || t >= 1) {
        last = text
        setState({ target: value, text, progress: t })
      }
      if (t < 1) frame.id = requestAnimationFrame(tick)
    }
    frame.id = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame.id)
  }, [value, skip])
  if (skip) return { target: value, text: finalText, progress: 1 }
  if (state.target !== value) return { target: value, text: state.text, progress: 0 }
  return state
}

/**
 * Angka besar yang bergulir ke nilainya. Digit di depan yang sudah sama dengan nilai akhir diam;
 * hanya beberapa digit paling kanan yang masih bergeser sedikit dan memudar sampai selesai.
 */
export function RollingNumber({ value, format, className }: { value: number; format: (n: number) => string; className?: string }) {
  const { text, progress } = useCountUp(value, format)
  const finalText = Number.isFinite(value) ? format(value) : String(value)
  if (progress >= 1) return <span className={`tabular-nums ${className ?? ''}`}>{finalText}</span>
  const chars = Array.from(text)
  const digitAt = chars.flatMap((c, i) => (/\d/.test(c) ? [i] : []))
  const firstMoving = digitAt[Math.max(0, digitAt.length - MOVING_DIGITS)] ?? chars.length
  const motion = 1 - progress
  return (
    <span className={`inline-block tabular-nums ${className ?? ''}`}>
      <span className="sr-only">{finalText}</span>
      <span aria-hidden="true">
        {chars.map((ch, i) =>
          i >= firstMoving && /\d/.test(ch) ? (
            <span
              key={i}
              className="inline-block"
              style={{ transform: `translateY(${(motion * -0.1).toFixed(3)}em)`, opacity: 0.5 + 0.5 * progress }}
            >
              {ch}
            </span>
          ) : (
            ch
          ),
        )}
      </span>
    </span>
  )
}
