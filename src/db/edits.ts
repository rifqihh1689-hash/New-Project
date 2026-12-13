/**
 * Ubah/hapus data yang ada lewat usulan Claude (agenda, tugas, sesi latihan terjadwal, jaga).
 * Hanya dijalankan setelah pengguna menyetujui usulannya, dan selalu disertai snapshot untuk Urungkan.
 */
import type { ImportItem } from '../domain/importer'
import { plannedId } from '../domain/trainingSchedule'
import { addDays } from '../domain/time'
import type { CalendarEvent, PlannedWorkout, Proposal, Task } from '../types'
import { setJaga, saveEvent } from './calendar'
import { deleteTask, updateTask } from './daily'
import { db } from './db'
import { restoreSnapshots, snapshotDates } from './harian'
import { deletePlanned, savePlanned } from './schedule'

export type EditItem = Extract<ImportItem, { kind: 'ubah' | 'hapus' }>
export type EditRevert = NonNullable<Proposal['revert']>

export const isEditItem = (it: ImportItem): it is EditItem => it.kind === 'ubah' || it.kind === 'hapus'

/** Tujuan baru sesi latihan bila tanggalnya dipindah (id sesi = tanggal + jenis). */
const movedPlannedId = (p: PlannedWorkout, it: EditItem) =>
  it.kind === 'ubah' && it.changes.date && it.changes.date !== p.date ? plannedId(it.changes.date, p.kind) : null

/** Keadaan baris-baris yang akan disentuh, diambil sebelum diterapkan. */
export async function snapshotEdits(items: EditItem[]): Promise<EditRevert> {
  const rev: EditRevert = { events: [], tasks: [], planned: [], days: [] }
  const ids = (target: EditItem['target']) => [...new Set(items.filter((it) => it.target === target).map((it) => it.id))]
  for (const id of ids('agenda')) rev.events.push({ id, row: (await db.events.get(id)) ?? null })
  for (const id of ids('tugas')) rev.tasks.push({ id, row: (await db.tasks.get(id)) ?? null })
  const planned = new Set<string>()
  for (const it of items.filter((x) => x.target === 'sesi')) {
    planned.add(it.id)
    const p = await db.plannedWorkouts.get(it.id)
    const moved = p && movedPlannedId(p, it)
    if (moved) planned.add(moved)
  }
  for (const id of planned) rev.planned.push({ id, row: (await db.plannedWorkouts.get(id)) ?? null })
  const jaga = ids('jaga')
  if (jaga.length) rev.days = await snapshotDates(jaga.flatMap((d) => [d, addDays(d, 1)]))
  return rev
}

/** Menerapkan item ubah/hapus. Baris yang sudah tidak ada dilewati (mis. dihapus di perangkat lain). */
export async function applyEdits(items: EditItem[]): Promise<{ changed: number; deleted: number; skipped: number }> {
  const out = { changed: 0, deleted: 0, skipped: 0 }
  for (const it of items) {
    if (it.target === 'jaga') {
      const day = await db.days.where('date').equals(it.id).first()
      if (day?.type !== 'jaga') {
        out.skipped++
        continue
      }
      await setJaga(it.id, false)
      out.deleted++
      continue
    }
    if (it.target === 'agenda') {
      const ev = await db.events.get(it.id)
      if (!ev) {
        out.skipped++
        continue
      }
      if (it.kind === 'hapus') {
        await db.events.delete(it.id)
        out.deleted++
      } else {
        const c = it.changes
        await saveEvent({
          id: ev.id,
          title: c.title ?? ev.title,
          date: c.date ?? ev.date,
          start: c.start !== undefined ? c.start : ev.start,
          end: c.end !== undefined ? c.end : c.start === null ? null : ev.end,
          roleId: c.roleId !== undefined ? c.roleId : ev.roleId,
        })
        out.changed++
      }
      continue
    }
    if (it.target === 'tugas') {
      const task = await db.tasks.get(it.id)
      if (!task) {
        out.skipped++
        continue
      }
      if (it.kind === 'hapus') {
        await deleteTask(it.id)
        out.deleted++
      } else {
        const c = it.changes
        const changes: Partial<Task> = {}
        if (c.title !== undefined) changes.title = c.title
        if (c.date) changes.date = c.date
        if (c.roleId) changes.roleId = c.roleId
        if (c.important !== undefined) changes.important = c.important
        await updateTask(it.id, changes)
        out.changed++
      }
      continue
    }
    const p = await db.plannedWorkouts.get(it.id)
    if (!p) {
      out.skipped++
      continue
    }
    if (it.kind === 'hapus') {
      await deletePlanned(it.id)
      out.deleted++
    } else {
      const c = it.changes
      await savePlanned({
        id: p.id,
        date: c.date ?? p.date,
        kind: p.kind,
        start: c.start ?? p.start,
        minutes: c.minutes ?? p.minutes,
        day: p.day,
        run: p.run,
        source: p.source === 'auto' ? 'claude' : p.source,
      })
      out.changed++
    }
  }
  return out
}

/** Urungkan: setiap baris kembali seperti sebelum usulan disetujui. */
export async function restoreEdits(rev: EditRevert): Promise<void> {
  const put = async <T extends { id: string }>(
    table: { put(r: T): unknown; delete(id: string): unknown },
    rows: { id: string; row: T | null }[],
  ) => {
    for (const { id, row } of rows) await (row ? table.put(row) : table.delete(id))
  }
  await db.transaction('rw', db.events, db.tasks, db.plannedWorkouts, async () => {
    await put<CalendarEvent>(db.events, rev.events)
    await put<Task>(db.tasks, rev.tasks)
    await put<PlannedWorkout>(db.plannedWorkouts, rev.planned)
  })
  if (rev.days.length) await restoreSnapshots(rev.days)
}
