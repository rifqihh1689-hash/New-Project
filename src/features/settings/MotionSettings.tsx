import { useState } from 'react'
import { readMotion, setMotion, type MotionMode } from '../../lib/motion'

const OPTIONS: { value: MotionMode; label: string; hint: string }[] = [
  { value: 'penuh', label: 'Penuh', hint: 'Angka bergulir, grafik tumbuh, kartu masuk.' },
  { value: 'ringan', label: 'Ringan', hint: 'Hanya kartu masuk. Angka dan grafik langsung tampil.' },
  { value: 'mati', label: 'Mati', hint: 'Tanpa animasi. Paling hemat baterai.' },
]

/** Pilihan animasi per perangkat; berguna bila HP terasa berat atau hangat. */
export function MotionSettings() {
  const [mode, setMode] = useState<MotionMode>(readMotion)
  const pick = (m: MotionMode) => {
    setMotion(m)
    setMode(m)
  }
  return (
    <section className="card">
      <h2 className="card-title">Animasi</h2>
      <div role="radiogroup" aria-label="Animasi" className="flex rounded-full bg-surface-2 p-[3px]">
        {OPTIONS.map((o) => (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={mode === o.value}
            onClick={() => pick(o.value)}
            className={`flex-1 rounded-full px-3 py-1.5 text-[13px] ${mode === o.value ? 'bg-surface text-text shadow-sm' : 'text-muted'}`}
          >
            {o.label}
          </button>
        ))}
      </div>
      <p className="mt-2 text-xs text-faint">{OPTIONS.find((o) => o.value === mode)?.hint} Berlaku di perangkat ini saja.</p>
    </section>
  )
}
