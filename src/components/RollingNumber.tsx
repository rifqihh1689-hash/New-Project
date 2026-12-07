import { useEffect, useRef, useState } from 'react'

const DURATION = 900
const easeOut = (t: number) => 1 - (1 - t) ** 3

const reducedMotion = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

/**
 * Nilai yang "menghitung" menuju `value`: saat pertama muncul dari 90% nilainya (lebar teks tidak
 * melompat), saat berubah dari nilai sebelumnya. Mengembalikan nilai sekarang dan progres 0–1.
 */
function useCountUp(value: number, ms = DURATION): { current: number; progress: number } {
  const skip = !Number.isFinite(value) || reducedMotion()
  const [state, setState] = useState(() => ({ target: value, current: value * 0.9, progress: 0 }))
  const shown = useRef(state.current)
  useEffect(() => {
    if (skip) return
    const from = shown.current
    const frame = { id: 0 }
    const start = performance.now()
    const tick = (now: number) => {
      const t = from === value ? 1 : Math.min(1, (now - start) / ms)
      const current = t >= 1 ? value : from + (value - from) * easeOut(t)
      shown.current = current
      setState({ target: value, current, progress: t })
      if (t < 1) frame.id = requestAnimationFrame(tick)
    }
    frame.id = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame.id)
  }, [value, ms, skip])
  // Gerakan dimatikan, atau nilai baru belum sempat dianimasikan: tampilkan yang aman.
  if (skip) return { current: value, progress: 1 }
  if (state.target !== value) return { current: state.current, progress: 0 }
  return state
}

/**
 * Angka besar yang bergulir ke nilainya. Digit di depan yang sudah sama dengan nilai akhir diam;
 * digit sesudahnya masih "berputar" (sedikit buram dan bergeser) sampai animasi selesai.
 */
export function RollingNumber({ value, format, className }: { value: number; format: (n: number) => string; className?: string }) {
  const { current, progress } = useCountUp(value)
  const finalText = format(value)
  const text = progress >= 1 ? finalText : format(current)
  // Karakter sebelum posisi ini sudah sama dengan teks akhir dan diam; sisanya masih bergulir.
  let settled = 0
  if (text.length === finalText.length) while (settled < text.length && text[settled] === finalText[settled]) settled++
  if (progress >= 1) return <span className={`tabular-nums ${className ?? ''}`}>{finalText}</span>
  const motion = 1 - progress
  return (
    <span className={`inline-block tabular-nums ${className ?? ''}`}>
      <span className="sr-only">{finalText}</span>
      <span aria-hidden="true">
        {Array.from(text).map((ch, i) => (
          <span
            key={i}
            className="inline-block whitespace-pre"
            style={
              i >= settled && /\d/.test(ch)
                ? {
                    filter: `blur(${(motion * 2.2).toFixed(2)}px)`,
                    transform: `translateY(${(motion * -0.12).toFixed(3)}em)`,
                    opacity: 0.55 + 0.45 * progress,
                  }
                : undefined
            }
          >
            {ch}
          </span>
        ))}
      </span>
    </span>
  )
}
