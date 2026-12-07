import { X } from 'lucide-react'
import { useState } from 'react'

const key = (today: string) => `qawwam:mood-care:${today}`

/**
 * Muncul bila suasana hati "berat" tiga malam berturut-turut. Tidak mengubah XP; hanya mengingatkan
 * bahwa target boleh dikurangi dan ada tempat bercerita. Ditutup = tidak muncul lagi hari itu.
 */
export function MoodCareCard({ today, run }: { today: string; run: number }) {
  const [hidden, setHidden] = useState(() => localStorage.getItem(key(today)) === '1')
  if (run < 3 || hidden) return null
  const close = () => {
    localStorage.setItem(key(today), '1')
    setHidden(true)
  }
  return (
    <section className="card relative mb-3.5 border-tentir" aria-label="Beberapa hari ini berat">
      <button
        type="button"
        onClick={close}
        className="absolute top-3 right-3 rounded-full p-1 text-faint hover:bg-surface-2"
        aria-label="Tutup"
      >
        <X size={16} aria-hidden="true" />
      </button>
      <h2 className="pr-8 text-[15px] font-semibold">Beberapa hari ini berat</h2>
      <p className="mt-1 text-[13.5px] leading-relaxed text-muted">
        {run} malam berturut-turut kamu menandai hari yang berat. Besok boleh dibuat lebih ringan: pilih satu hal terpenting saja. Kalau
        mau, ceritakan ke seseorang yang kamu percaya.
      </p>
      <p className="mt-2 text-[13px] text-muted">
        Kalau terasa sangat berat atau muncul pikiran menyakiti diri, hubungi{' '}
        <a href="tel:119" className="font-semibold text-text underline underline-offset-2">
          119 ext. 8
        </a>{' '}
        (layanan kesehatan jiwa, 24 jam) atau IGD terdekat.
      </p>
    </section>
  )
}
