export type MotionMode = 'penuh' | 'ringan' | 'mati'

export const MOTION_KEY = 'qawwam:animasi'
const MODES: MotionMode[] = ['penuh', 'ringan', 'mati']

export function readMotion(): MotionMode {
  try {
    const v = localStorage.getItem(MOTION_KEY)
    return MODES.includes(v as MotionMode) ? (v as MotionMode) : 'penuh'
  } catch {
    return 'penuh'
  }
}

/** Pasang mode animasi ke <html data-motion>, dibaca CSS dan komponen angka. */
export function applyMotion(mode: MotionMode = readMotion()): void {
  document.documentElement.dataset.motion = mode
}

export function setMotion(mode: MotionMode): void {
  try {
    localStorage.setItem(MOTION_KEY, mode)
  } catch {
    // Penyimpanan diblokir: pilihan tetap berlaku sampai halaman ditutup.
  }
  applyMotion(mode)
}

/** Angka bergulir dan grafik beranimasi hanya di mode "penuh" dan bila sistem tidak meminta kurangi gerakan. */
export function fullMotion(): boolean {
  if (typeof document === 'undefined') return false
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return false
  return (document.documentElement.dataset.motion ?? 'penuh') === 'penuh'
}
