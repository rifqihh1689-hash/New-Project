import { clockNow, sleepHoursFromMarks } from '../domain/checkpoint'
import { addDays } from '../domain/time'
import { privateId } from '../lib/id'
import type { DayMarks, ISODate, PlannedWorkout } from '../types'
import { setMarks, setSleep } from './daily'
import { db } from './db'
import { savePlanned } from './schedule'

/** Keadaan sebelum ketukan, untuk Urungkan. */
export interface MarkUndo {
  date: ISODate
  marks: DayMarks | undefined
  /** Hanya diisi bila ketukan mengubah jam tidur malam. */
  sleepNight?: { was: number | null; nap: number }
}

const marksOf = async (date: ISODate) => (await db.days.get(privateId.day(date)))?.marks

/** Simpan satu jam nyata (bawaan: sekarang, WIB) dan kembalikan cara mengurungkannya. */
export async function markNow(date: ISODate, key: keyof DayMarks, clock: string = clockNow()): Promise<MarkUndo> {
  const undo: MarkUndo = { date, marks: await marksOf(date) }
  await setMarks(date, { [key]: clock })
  return undo
}

export async function undoMark({ date, marks, sleepNight }: MarkUndo): Promise<void> {
  const all: (keyof DayMarks)[] = ['pulang', 'tentirSelesai', 'tidur', 'bangun']
  await setMarks(date, Object.fromEntries(all.map((k) => [k, marks?.[k] ?? null])))
  if (sleepNight) await setSleep(date, sleepNight.was, sleepNight.nap)
}

export interface WakeResult {
  undo: MarkUndo
  /** Jam tidur malam dari dua ketukan; null bila jam tidur kemarin tidak ada atau tak masuk akal. */
  hours: number | null
  /** `true` = jam tidur malam hari ini terisi dari ketukan; `false` = sudah ada isian manual, tidak ditimpa. */
  applied: boolean
  sleepNight: number | null
}

/**
 * Bangun: simpan jam bangun, hitung tidur malam dari jam tidur kemarin, dan isi `sleepNight` hari ini
 * lewat jalur yang sama dengan isian manual. Yang sudah diisi manual tidak ditimpa.
 */
export async function markWake(date: ISODate, clock: string = clockNow()): Promise<WakeResult> {
  const [today, yesterday] = await Promise.all([db.days.get(privateId.day(date)), db.days.get(privateId.day(addDays(date, -1)))])
  const undo: MarkUndo = { date, marks: today?.marks }
  // Bangun sebelum 03.00 masih hari Levelo yang sama dengan jam tidurnya.
  const tidurToday = today?.marks?.tidur
  const sameDay = !!tidurToday && clock < '03.00' && !yesterday?.marks?.tidur
  const tidur = sameDay ? tidurToday : yesterday?.marks?.tidur
  await setMarks(date, { bangun: clock })
  const hours = tidur ? sleepHoursFromMarks(tidur, clock, sameDay) : null
  if (hours == null) return { undo, hours: null, applied: false, sleepNight: today?.sleepNight ?? null }
  if (today?.sleepNight != null) return { undo, hours, applied: false, sleepNight: today.sleepNight }
  await setSleep(date, hours, today?.nap ?? 0)
  undo.sleepNight = { was: null, nap: today?.nap ?? 0 }
  return { undo, hours, applied: true, sleepNight: hours }
}

/** Terapkan jam latihan yang diusulkan; mengembalikan sesi lama untuk Urungkan. */
export async function applyPlannedStart(p: PlannedWorkout, start: string): Promise<PlannedWorkout> {
  await savePlanned({ id: p.id, date: p.date, kind: p.kind, start, minutes: p.minutes, day: p.day, run: p.run, source: 'manual' })
  return p
}

export async function undoPlannedStart(old: PlannedWorkout): Promise<void> {
  await savePlanned({
    id: old.id,
    date: old.date,
    kind: old.kind,
    start: old.start,
    minutes: old.minutes,
    day: old.day,
    run: old.run,
    source: old.source,
  })
}
