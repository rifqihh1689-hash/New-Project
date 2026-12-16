import type { CalendarEvent, Chapter, DayMarks, DayType, PlannedWorkout, RitmeSlot, TentirSession } from '../types'
import { isNapSlot, napMinutes } from './schedule'
import { slotOrder } from './ritme'
import { formatClock, sessionEnd } from './tentir'
import { parseClock, wibMinutes } from './time'

/** Jam dinding WIB sebagai `HH.MM`. */
export const clockNow = (nowMs: number = Date.now()): string => formatClock(wibMinutes(nowMs))

/**
 * Stase dengan jam pulang nyata hari ini. Dipakai `effectiveRitme`, jadi qailulah & blok belajar
 * ikut bergeser lewat mekanisme yang sama dengan jam pulang stase di Setelan. Hanya hari stase.
 */
export function chapterWithMarks(
  chapter: Pick<Chapter, 'name' | 'masuk' | 'pulang'> | null,
  type: DayType | null,
  marks: DayMarks | undefined,
): Pick<Chapter, 'name' | 'masuk' | 'pulang'> | null {
  if (type !== 'stase' || !marks?.pulang || parseClock(marks.pulang) == null) return chapter
  return { name: chapter?.name ?? 'Stase', masuk: chapter?.masuk, pulang: marks.pulang }
}

/** Blok belajar di ritme (bukan slot kerja). */
export const isStudySlot = (s: RitmeSlot) => !s.work && /blok belajar/i.test(s.title)

/**
 * Jam tidur malam dari dua ketukan: `tidur` di hari Levelo D, `bangun` di D (bila sebelum 03.00) atau
 * D+1. Dibulatkan ke 15 menit; `null` bila tidak masuk akal (≤ 0 atau > 16 jam).
 */
export function sleepHoursFromMarks(tidur: string, bangun: string, sameDay: boolean): number | null {
  const t = parseClock(tidur)
  const b = parseClock(bangun)
  if (t == null || b == null) return null
  const start = slotOrder(tidur)
  const end = sameDay ? slotOrder(bangun) : b + 1440
  const hours = (end - start) / 60
  if (!(hours > 0 && hours <= 16)) return null
  return Math.round(hours * 4) / 4
}

export interface CheckpointItem {
  key: 'qailulah' | 'belajar' | 'latihan'
  title: string
  /** Jam sebelum jam pulang nyata (null bila belum ada). */
  from: string | null
  /** Jam yang diusulkan. */
  to: string
  minutes: number
  /** Hanya latihan yang menunggu "Terapkan"; qailulah & blok belajar sudah mengikuti jam pulang. */
  needsApply: boolean
  warn?: string
}

export interface CheckpointProposal {
  items: CheckpointItem[]
  /** Hal yang perlu diputuskan pengguna (bentrok, terlalu dekat tidur); tidak pernah digeser otomatis. */
  warnings: string[]
}

export interface ProposalInput {
  type: DayType
  /** Jam pulang nyata (`HH.MM`). */
  pulang: string
  /** Ritme sebelum & sesudah jam pulang nyata. */
  before: RitmeSlot[]
  after: RitmeSlot[]
  sessions: Pick<TentirSession, 'date' | 'start' | 'hours' | 'student'>[]
  events: Pick<CalendarEvent, 'date' | 'start' | 'end' | 'title'>[]
  /** Sesi latihan terjadwal hari ini yang belum dikerjakan. */
  planned: PlannedWorkout | null
  /** Jam tidur paling lambat (`HH.MM`) dari jam bangun; null bila tidak diketahui. */
  bedtime: string | null
}

interface Span {
  start: number
  end: number
  label: string
}
const overlaps = (a: Span, b: Span) => a.start < b.end && b.start < a.end
const STEP = 15
/** Jeda setelah pulang sebelum latihan diusulkan. */
const REST = 30
/** Latihan harus selesai paling lambat sejam sebelum jam tidur. */
const BEFORE_SLEEP = 60

/**
 * Usulan jam sore setelah "Selesai stase". Qailulah & blok belajar sudah bergeser mengikuti jam pulang
 * (lewat ritme); di sini hanya dihitung jamnya, peringatannya, dan jam latihan yang muat. Jam tidur paling
 * lambat tidak berubah (dari jam bangun). Latihan tidak pernah diusulkan di hari jaga atau pasca-jaga.
 * Bentrok jadi peringatan, bukan geseran otomatis.
 */
export function proposeAfterStase(input: ProposalInput): CheckpointProposal {
  const items: CheckpointItem[] = []
  const warnings: string[] = []
  const pulang = parseClock(input.pulang) ?? 0
  const bedtime = input.bedtime ? slotOrder(input.bedtime) : null

  const timed: Span[] = [
    ...input.sessions
      .filter((s) => s.start && parseClock(s.start) != null)
      .map((s) => ({ start: slotOrder(s.start!), end: sessionEnd(s)!, label: `Tentir ${s.student} ${s.start}` })),
    ...input.events
      .filter((e) => e.start && parseClock(e.start) != null)
      .map((e) => {
        const start = slotOrder(e.start!)
        const end = e.end && parseClock(e.end) != null ? slotOrder(e.end) : start + 60
        return { start, end: end > start ? end : start + 60, label: `${e.title} ${e.start}` }
      }),
  ]

  const blocks: { key: 'qailulah' | 'belajar'; title: string; slot: RitmeSlot | undefined; was: RitmeSlot | undefined }[] = [
    { key: 'qailulah', title: 'Qailulah', slot: input.after.find(isNapSlot), was: input.before.find(isNapSlot) },
    { key: 'belajar', title: 'Blok belajar', slot: input.after.find((s) => isStudySlot(s)), was: input.before.find((s) => isStudySlot(s)) },
  ]
  const placed: Span[] = []
  for (const b of blocks) {
    if (!b.slot) continue
    const minutes = napMinutes(b.slot)
    const span: Span = { start: slotOrder(b.slot.time), end: slotOrder(b.slot.time) + minutes, label: `${b.title} ${b.slot.time}` }
    const item: CheckpointItem = {
      key: b.key,
      title: b.title,
      from: b.was?.time ?? null,
      to: b.slot.time,
      minutes,
      needsApply: false,
    }
    const hit = [...timed, ...placed].find((o) => overlaps(span, o))
    if (hit) item.warn = `Bertabrakan dengan ${hit.label}.`
    else if (bedtime != null && span.end > bedtime - BEFORE_SLEEP) item.warn = `Selesai kurang dari sejam sebelum tidur (${input.bedtime}).`
    if (item.warn) warnings.push(`${b.title} ${item.to}: ${item.warn}`)
    placed.push(span)
    items.push(item)
  }

  const p = input.planned
  if (p && (input.type === 'stase' || input.type === 'libur')) {
    const minutes = p.minutes
    const busy = [...timed, ...placed]
    const latest = bedtime != null ? bedtime - BEFORE_SLEEP - minutes : 22 * 60
    const fits = (start: number) => {
      const span: Span = { start, end: start + minutes, label: '' }
      return start >= pulang && start <= latest && !busy.some((o) => overlaps(span, o))
    }
    const current = parseClock(p.start)
    let start: number | null = current != null && fits(slotOrder(p.start)) ? slotOrder(p.start) : null
    if (start == null)
      for (let t = Math.ceil((pulang + REST) / STEP) * STEP; t <= latest; t += STEP)
        if (fits(t)) {
          start = t
          break
        }
    if (start == null) {
      const item: CheckpointItem = {
        key: 'latihan',
        title: 'Latihan',
        from: p.start,
        to: p.start,
        minutes,
        needsApply: false,
        warn: 'Tidak ada jam yang muat sebelum tidur: pindahkan ke besok atau ringankan.',
      }
      warnings.push(`Latihan ${p.start}: ${item.warn}`)
      items.push(item)
    } else {
      const to = formatClock(start)
      items.push({ key: 'latihan', title: 'Latihan', from: p.start, to, minutes, needsApply: to !== p.start })
    }
  }
  return { items, warnings }
}

/** Sesi tentir yang paling dekat dan belum lewat (menit dinding WIB); bila semuanya sudah lewat, yang terakhir. */
export function nearestSession<T extends Pick<TentirSession, 'start' | 'hours'>>(sessions: T[], nowMinutes: number): T | null {
  const sorted = [...sessions].sort((a, b) => (a.start ?? '99.99').localeCompare(b.start ?? '99.99'))
  return sorted.find((s) => (sessionEnd(s) ?? Infinity) >= nowMinutes) ?? sorted[sorted.length - 1] ?? null
}
