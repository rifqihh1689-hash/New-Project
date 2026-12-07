import type { ImportItem } from '../domain/importer'
import { privateId } from '../lib/id'
import type { ISODate, Proposal } from '../types'
import { db } from './db'
import { setHabitDone, setMood, setMutabaahDone, setSleep } from './daily'
import { loadHabits, loadMutabaah } from './structure'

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
    })),
  )
}

/** Mengembalikan tanggal-tanggal ke keadaan sebelum catatan harian diterapkan. */
export async function restoreSnapshots(snaps: HarianUndo[]): Promise<void> {
  await db.transaction('rw', db.days, db.habitLogs, db.mutabaahLogs, async () => {
    for (const s of snaps) {
      if (s.day) await db.days.put({ ...s.day, updatedAt: Date.now() })
      else await db.days.delete(privateId.day(s.date))
      await db.habitLogs.where('date').equals(s.date).delete()
      await db.mutabaahLogs.where('date').equals(s.date).delete()
      await db.habitLogs.bulkPut(s.habitLogs)
      await db.mutabaahLogs.bulkPut(s.mutabaahLogs)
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
  return unknown
}
