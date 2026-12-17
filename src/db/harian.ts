import type { ImportItem } from '../domain/importer'
import { buildRecap, previewFromParsed } from '../domain/recap'
import { parseWorkoutText } from '../domain/workoutParse'
import { privateId } from '../lib/id'
import type { ISODate, Proposal, StrengthEntry } from '../types'
import { markWake } from './checkpoint'
import { db } from './db'
import { setHabitDone, setMarks, setMood, setMutabaahDone, setSleep } from './daily'
import { loadHabits, loadMutabaah } from './structure'
import { loadExercises, saveRecap, saveWorkout } from './training'

type Harian = Extract<ImportItem, { kind: 'harian' }>

/** Keadaan satu tanggal sebelum catatan harian diterapkan, untuk Urungkan. */
export type HarianUndo = NonNullable<Proposal['undo']>[number]

export async function snapshotDates(dates: ISODate[]): Promise<HarianUndo[]> {
  return Promise.all(
    [...new Set(dates)].map(async (date) => ({
      date,
      day: (await db.days.get(privateId.day(date))) ?? null,
      habitLogs: await db.habitLogs.where('date').equals(date).toArray(),
      mutabaahLogs: await db.mutabaahLogs.where('date').equals(date).toArray(),
      tasks: await db.tasks.where('date').equals(date).toArray(),
      workoutIds: await db.workouts.where('date').equals(date).primaryKeys(),
    })),
  )
}

/** Mengembalikan tanggal-tanggal ke keadaan sebelum catatan harian diterapkan. */
export async function restoreSnapshots(snaps: HarianUndo[]): Promise<void> {
  await db.transaction('rw', [db.days, db.habitLogs, db.mutabaahLogs, db.tasks, db.workouts], async () => {
    for (const s of snaps) {
      if (s.day) await db.days.put({ ...s.day, updatedAt: Date.now() })
      else await db.days.delete(privateId.day(s.date))
      await db.habitLogs.where('date').equals(s.date).delete()
      await db.mutabaahLogs.where('date').equals(s.date).delete()
      await db.habitLogs.bulkPut(s.habitLogs)
      await db.mutabaahLogs.bulkPut(s.mutabaahLogs)
      // Snapshot lama (sebelum tugas & latihan ikut dicatat) tidak membawa dua kolom ini: dibiarkan.
      if (s.tasks) await db.tasks.bulkPut(s.tasks.map((t) => ({ ...t, updatedAt: Date.now() })))
      if (s.workoutIds) {
        const keep = new Set(s.workoutIds)
        const added = (await db.workouts.where('date').equals(s.date).primaryKeys()).filter((id) => !keep.has(id))
        await db.workouts.bulkDelete(added)
      }
    }
  })
}

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()

/** Cocokkan nama: sama persis, lalu satu-satunya yang mengandung/terkandung. */
export function matchName<T extends { name: string }>(name: string, list: T[]): T | null {
  const n = norm(name)
  if (!n) return null
  const exact = list.find((x) => norm(x.name) === n)
  if (exact) return exact
  const part = list.filter((x) => norm(x.name).includes(n) || n.includes(norm(x.name)))
  return part.length === 1 ? part[0] : null
}

/** Menerapkan satu catatan harian. Mengembalikan nama yang tidak dikenali. */
export async function applyHarian(item: Harian): Promise<string[]> {
  const unknown: string[] = []
  if (item.sleepNight != null || item.nap != null) {
    const day = await db.days.get(privateId.day(item.date))
    await setSleep(item.date, item.sleepNight ?? day?.sleepNight ?? null, item.nap ?? day?.nap ?? 0)
  }
  if (item.habits?.length) {
    const habits = (await loadHabits()).filter((h) => h.active && h.kind === 'normal')
    for (const name of item.habits) {
      const h = matchName(name, habits)
      if (h) await setHabitDone(h.id, item.date, true)
      else unknown.push(name)
    }
  }
  if (item.mutabaah?.length) {
    const items = (await loadMutabaah()).filter((m) => !m.archived)
    for (const name of item.mutabaah) {
      const m = matchName(name, items)
      if (m) await setMutabaahDone(m.id, item.date, true)
      else unknown.push(name)
    }
  }
  if (item.mood || item.note) {
    const day = await db.days.get(privateId.day(item.date))
    await setMood(item.date, item.mood ?? day?.mood ?? null, item.note)
  }
  if (item.marks) {
    const { bangun, ...rest } = item.marks
    if (Object.keys(rest).length) await setMarks(item.date, rest)
    // Bangun: jam tidur malam dihitung dari jam tidur kemarin, bila belum diisi (jalur yang sama dengan tombol Bangun).
    if (bangun) await markWake(item.date, bangun)
  }
  if (item.tasksDone?.length) {
    const tasks = (await db.tasks.where('date').equals(item.date).toArray()).map((t) => ({ ...t, name: t.title }))
    for (const name of item.tasksDone) {
      const t = matchName(name, tasks)
      if (!t) unknown.push(name)
      else if (!t.done) await db.tasks.update(t.id, { done: true, doneAt: Date.now(), updatedAt: Date.now() })
    }
  }
  if (item.run || item.strength) {
    // Catatan yang sama bisa diterapkan di dua perangkat sebelum sinkron: sesi yang isinya sama tidak dicatat dua kali.
    const existing = await db.workouts.where('date').equals(item.date).toArray()
    if (item.run && !existing.some((w) => w.kind === 'lari' && w.run?.km === item.run!.km && w.run?.sec === item.run!.sec))
      await saveWorkout({ date: item.date, kind: 'lari', entries: [], run: item.run, note: '' })
    if (item.strength) {
      const exercises = await loadExercises()
      const built = buildRecap(previewFromParsed(parseWorkoutText(item.strength.text), exercises), exercises)
      const same = (e: StrengthEntry[]) => JSON.stringify(e.map((x) => x.sets)) === JSON.stringify(built.entries.map((x) => x.sets))
      if (built.entries.length && !existing.some((w) => w.kind === 'beban' && same(w.entries)))
        await saveRecap({ date: item.date, day: item.strength.day, entries: built.entries, created: built.created })
    }
  }
  return unknown
}
