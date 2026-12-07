import { addDays, parseClock } from './time'
import type { Day, ISODate, RitmeSlot } from '../types'

/** Berapa malam berturut-turut (sampai hari ini, atau kemarin bila hari ini belum diisi) suasana hati "berat". */
export function lowMoodRun(days: Pick<Day, 'date' | 'mood'>[], today: ISODate): number {
  const byDate = new Map(days.map((d) => [d.date, d.mood]))
  let d = byDate.get(today) != null ? today : addDays(today, -1)
  let n = 0
  while (byDate.get(d) === 1) {
    n++
    d = addDays(d, -1)
  }
  return n
}

/** Jam tidur (dari "Tidur"/"Berhenti kerja") dan jam bangun (butir pertama sebelum 06.00) di ritme, dalam menit. */
export function ritmeSleepWindow(ritme: Pick<RitmeSlot, 'time' | 'title'>[]): { bed: number; wake: number } | null {
  const bedSlot = ritme.find((s) => /^(tidur(?! sore| pulih)|berhenti kerja)/i.test(s.title))
  const wake = ritme
    .map((s) => parseClock(s.time))
    .filter((m): m is number => m != null && m < 6 * 60)
    .sort((a, b) => a - b)[0]
  const bed = bedSlot ? parseClock(bedSlot.time) : null
  return bed == null || wake == null ? null : { bed, wake }
}

/**
 * Perkiraan tidur malam dari ritme: dari jam "Tidur"/"Berhenti kerja" sampai butir pertama sebelum 06.00
 * (mis. qiyamul lail 03.45). Dipakai sebagai isian awal check-in; `null` bila ritme tidak cukup jelas.
 */
export function ritmeNightSleep(ritme: Pick<RitmeSlot, 'time' | 'title'>[]): number | null {
  const w = ritmeSleepWindow(ritme)
  if (!w) return null
  const mins = (w.wake + 24 * 60 - w.bed) % (24 * 60)
  return mins >= 3 * 60 && mins <= 10 * 60 ? Math.round((mins / 60) * 4) / 4 : null
}
