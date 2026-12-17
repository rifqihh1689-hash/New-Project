/**
 * Ubah/hapus data yang ada lewat usulan Claude (agenda, tugas, sesi latihan terjadwal, jaga, kartu, catatan, transaksi, sesi tentir, habit).
 * Hanya dijalankan setelah pengguna menyetujui usulannya, dan selalu disertai snapshot untuk Urungkan.
 */
import type { ImportItem } from '../domain/importer'
import { plannedId } from '../domain/trainingSchedule'
import { addDays, dayKey } from '../domain/time'
import type { CalendarEvent, Flashcard, Habit, Note, PlannedWorkout, Proposal, Task, Transaction } from '../types'
import { setJaga, saveEvent } from './calendar'
import { saveCard } from './cards'
import { deleteTask, updateTask } from './daily'
import { db } from './db'
import { restoreSnapshots, snapshotDates } from './harian'
import { DEFAULT_HABITS } from './defaults'
import { deleteTransaction, saveTransaction } from './money'
import { deleteNote, saveNote } from './notes'
import { deletePlanned, savePlanned } from './schedule'
import { saveHabit } from './structure'
import { deleteSession, saveSession } from './tentir'

export type EditItem = Extract<ImportItem, { kind: 'ubah' | 'hapus' }>
export type EditRevert = NonNullable<Proposal['revert']>

export const isEditItem = (it: ImportItem): it is EditItem => it.kind === 'ubah' || it.kind === 'hapus'

/** Tujuan baru sesi latihan bila tanggalnya dipindah (id sesi = tanggal + jenis). */
const movedPlannedId = (p: PlannedWorkout, it: EditItem) =>
  it.kind === 'ubah' && it.changes.date && it.changes.date !== p.date ? plannedId(it.changes.date, p.kind) : null

const stripped = <T>(row: T | undefined, fn: (r: T) => T): T | null => (row ? fn(row) : null)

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
  const stripImages = ({ frontImage: _f, backImage: _b, imageHint: _h, ...rest }: Flashcard): Flashcard => rest
  const cards = ids('kartu')
  if (cards.length)
    rev.cards = await Promise.all(cards.map(async (id) => ({ id, row: stripped(await db.flashcards.get(id), stripImages) })))
  const notes = ids('catatan')
  if (notes.length) rev.notes = await Promise.all(notes.map(async (id) => ({ id, row: (await db.notes.get(id)) ?? null })))
  const txs = ids('transaksi')
  if (txs.length) rev.transactions = await Promise.all(txs.map(async (id) => ({ id, row: (await db.transactions.get(id)) ?? null })))
  const sess = ids('sesi_tentir')
  if (sess.length)
    rev.sessions = await Promise.all(
      sess.map(async (id) => {
        const row = (await db.tentirSessions.get(id)) ?? null
        const tx = row?.transactionId ? ((await db.transactions.get(row.transactionId)) ?? null) : null
        return { id, row, tx }
      }),
    )
  const habits = ids('habit')
  if (habits.length) rev.habits = await Promise.all(habits.map(async (id) => ({ id, row: (await db.habits.get(id)) ?? null })))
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
        if (c.start !== undefined) changes.start = c.start
        // Jam mulai dikosongkan → jam selesai ikut kosong (diatur updateTask).
        if (c.end !== undefined) changes.end = c.end
        await updateTask(it.id, changes)
        out.changed++
      }
      continue
    }
    if (
      it.target === 'kartu' ||
      it.target === 'catatan' ||
      it.target === 'transaksi' ||
      it.target === 'sesi_tentir' ||
      it.target === 'habit'
    ) {
      const r = await applyExtra(it)
      out[r]++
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

/** Kartu, catatan, transaksi, sesi tentir, habit. Mengembalikan jenis hasilnya. */
async function applyExtra(it: EditItem): Promise<'changed' | 'deleted' | 'skipped'> {
  const del = it.kind === 'hapus'
  const c = it.kind === 'ubah' ? it.changes : {}
  switch (it.target) {
    case 'kartu': {
      const row = await db.flashcards.get(it.id)
      if (!row) return 'skipped'
      if (del) {
        if (row.frontImage || row.backImage) return 'skipped'
        await db.flashcards.delete(it.id)
        return 'deleted'
      }
      await saveCard(
        { id: row.id, front: c.front ?? row.front, back: c.back ?? row.back, system: c.system !== undefined ? c.system : row.system },
        dayKey(),
      )
      return 'changed'
    }
    case 'catatan': {
      const row = await db.notes.get(it.id)
      if (!row) return 'skipped'
      if (del) {
        await deleteNote(it.id)
        return 'deleted'
      }
      await saveNote({
        id: row.id,
        text: c.text ?? row.text,
        roleId: c.roleId !== undefined ? c.roleId : row.roleId,
        color: row.color,
        pinned: c.pinned ?? row.pinned,
      })
      return 'changed'
    }
    case 'transaksi': {
      const row = await db.transactions.get(it.id)
      if (!row || row.tentirSessionId) return 'skipped'
      if (del) {
        await deleteTransaction(it.id)
        return 'deleted'
      }
      await saveTransaction({
        id: row.id,
        type: row.type,
        amount: c.amount ?? row.amount,
        date: c.date ?? row.date,
        categoryId: c.categoryId ?? row.categoryId,
        note: c.note !== undefined ? c.note : row.note,
      })
      return 'changed'
    }
    case 'sesi_tentir': {
      const row = await db.tentirSessions.get(it.id)
      if (!row || row.packageId) return 'skipped'
      if (del) {
        await deleteSession(it.id)
        return 'deleted'
      }
      await saveSession({
        ...row,
        student: c.student ?? row.student,
        topic: c.topic !== undefined ? c.topic : row.topic,
        date: c.date ?? row.date,
        start: c.start !== undefined ? c.start : row.start,
        hours: c.hours ?? row.hours,
        fee: c.fee ?? row.fee,
        paid: c.paid ?? row.paid,
      })
      return 'changed'
    }
    case 'habit': {
      const row = (await db.habits.get(it.id)) ?? DEFAULT_HABITS.find((h) => h.id === it.id)
      if (!row) return 'skipped'
      await saveHabit({
        ...row,
        name: c.name ?? row.name,
        roleId: c.roleId ?? row.roleId,
        size: c.size ?? row.size,
        minutes: c.minutes ?? row.minutes,
        weekdays: c.weekdays ?? row.weekdays,
        dayTypes: c.dayTypes ?? row.dayTypes,
        note: c.note !== undefined ? c.note || undefined : row.note,
        active: c.active ?? row.active,
      })
      return 'changed'
    }
    default:
      return 'skipped'
  }
}

/** Urungkan: setiap baris kembali seperti sebelum usulan disetujui. */
export async function restoreEdits(rev: EditRevert): Promise<void> {
  const put = async <T extends { id: string }>(
    table: { put(r: T): unknown; delete(id: string): unknown },
    rows: { id: string; row: T | null }[],
  ) => {
    for (const { id, row } of rows) await (row ? table.put(row) : table.delete(id))
  }
  await db.transaction(
    'rw',
    [db.events, db.tasks, db.plannedWorkouts, db.flashcards, db.notes, db.transactions, db.tentirSessions, db.habits],
    async () => {
      await put<CalendarEvent>(db.events, rev.events)
      await put<Task>(db.tasks, rev.tasks)
      await put<PlannedWorkout>(db.plannedWorkouts, rev.planned)
      await put<Note>(db.notes, rev.notes ?? [])
      await put<Transaction>(db.transactions, rev.transactions ?? [])
      await put<Habit>(db.habits, rev.habits ?? [])
      // Kartu: gambar yang sudah ada tetap; hanya isi teks yang dikembalikan.
      for (const { id, row } of rev.cards ?? []) {
        const now = await db.flashcards.get(id)
        if (!row) await db.flashcards.delete(id)
        else if (now) await db.flashcards.put({ ...now, front: row.front, back: row.back, system: row.system, updatedAt: row.updatedAt })
        else await db.flashcards.put(row)
      }
      // Sesi tentir: buang transaksi yang kini terkait, lalu pulihkan sesi + transaksi lamanya.
      for (const { id, row, tx } of rev.sessions ?? []) {
        const now = await db.tentirSessions.get(id)
        if (now?.transactionId && now.transactionId !== tx?.id) await db.transactions.delete(now.transactionId)
        if (tx) await db.transactions.put(tx)
        else if (row?.transactionId) await db.transactions.delete(row.transactionId)
        await (row ? db.tentirSessions.put(row) : db.tentirSessions.delete(id))
      }
    },
  )
  if (rev.days.length) await restoreSnapshots(rev.days)
}
