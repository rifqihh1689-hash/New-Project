import { ritmeSleepWindow } from './checkin'
import { suggestDayType } from './dayType'
import { carryType } from './jaga'
import { effectiveRitme, slotOrder } from './ritme'
import { addDays, dayKey, wibMinutes } from './time'
import type { Chapter, Day, DayType, ISODate, RitmeSlot } from '../types'

export type Reminder = 'pagi' | 'malam'

/** Jarak antar pemeriksaan (cron Worker). Pengingat dikirim sekali, di jendela pertama setelah jam targetnya. */
export const REMINDER_WINDOW_MIN = 15

export interface ReminderInput {
  days: Pick<Day, 'date' | 'type' | 'jagaShift' | 'sleepNight' | 'checkedInAt'>[]
  ritme: Partial<Record<DayType, RitmeSlot[]>>
  chapters: Pick<Chapter, 'name' | 'masuk' | 'pulang' | 'start' | 'end'>[]
}

/**
 * Pengingat yang jatuh tempo sekarang, atau `null`.
 * - Malam: 30 menit sebelum jam tidur di ritme, bila hari itu belum check-in.
 * - Pagi: 1 jam setelah bangun (butir ritme pertama sebelum 06.00), bila jam tidur semalam belum diisi.
 * Diam saat jaga dan pasca-jaga: jam tidurnya tidak menentu.
 */
export function dueReminder(now: number, input: ReminderInput): Reminder | null {
  const today: ISODate = dayKey(now)
  const day = input.days.find((d) => d.date === today)
  const prev = input.days.find((d) => d.date === addDays(today, -1))
  const type = day?.type ?? suggestDayType(today, prev?.type ? carryType({ type: prev.type, jagaShift: prev.jagaShift }) : null)
  if (type === 'jaga' || type === 'pasca') return null
  const chapter = input.chapters.filter((c) => c.start <= today && c.end >= today).sort((a, b) => b.start.localeCompare(a.start))[0] ?? null
  const window = ritmeSleepWindow(effectiveRitme(type, input.ritme, chapter, { date: today }))
  if (!window) return null
  const nowMin = wibMinutes(now)
  const within = (target: number) => {
    const t = (target + 1440) % 1440
    const diff = (nowMin - t + 1440) % 1440
    return diff < REMINDER_WINDOW_MIN
  }
  if (!day?.checkedInAt && within(window.bed - 30)) return 'malam'
  if (day?.sleepNight == null && within(window.wake + 60)) return 'pagi'
  return null
}

/** Pengingat jadwal dikirim sekian menit sebelum butirnya mulai. */
export const SCHEDULE_LEAD_MIN = 30

/** Sumber jadwal yang diingatkan (pilihan pengguna): sesi latihan, tugas berjam, agenda. */
const REMINDED = { latihan: '#/latihan', tugas: '#/tugas', agenda: '#/kalender' } as const
type RemindedSource = keyof typeof REMINDED

export interface ScheduleEntry {
  time: string
  until?: string | null
  title: string
  source: string
  done?: boolean
  id?: string
}

/** Isi notifikasi (JSON di push terenkripsi); dibaca `push-sw.js`. */
export interface ScheduleNotice {
  title: string
  body: string
  tag: string
  url: string
}

/**
 * Pengingat jadwal yang jatuh tempo di jendela cron ini: butir latihan / tugas berjam / agenda yang
 * belum selesai dan mulai {@link SCHEDULE_LEAD_MIN} menit lagi. Beberapa butir bersamaan digabung jadi satu.
 * Diam saat jaga dan pasca-jaga. `nowMin` = jam dinding WIB (menit), urutan hari dimulai 03.00.
 */
export function dueScheduleNotice(nowMin: number, dayType: DayType, items: ScheduleEntry[]): ScheduleNotice | null {
  if (dayType === 'jaga' || dayType === 'pasca') return null
  const now = nowMin < 180 ? nowMin + 1440 : nowMin
  const due = items.filter((i) => {
    if (!(i.source in REMINDED) || i.done) return false
    const diff = now - (slotOrder(i.time) - SCHEDULE_LEAD_MIN)
    return diff >= 0 && diff < REMINDER_WINDOW_MIN
  })
  if (!due.length) return null
  if (due.length === 1) {
    const [i] = due
    return {
      title: `${i.time} ${i.title}`,
      body: `Mulai ${SCHEDULE_LEAD_MIN} menit lagi${i.until ? `, sampai ${i.until}` : ''}.`,
      tag: `levelo-${i.source}-${i.id ?? i.time}`,
      url: REMINDED[i.source as RemindedSource],
    }
  }
  return {
    title: `${due.length} jadwal ${SCHEDULE_LEAD_MIN} menit lagi`,
    body: due.map((i) => `${i.time} ${i.title}`).join('\n'),
    tag: `levelo-jadwal-${due[0].time}`,
    url: '#/kalender',
  }
}
