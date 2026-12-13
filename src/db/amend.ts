import { AMEND_TABLES, amendBlocked, amendRowId, type AmendTable } from '../domain/amend'
import type { ImportItem } from '../domain/importer'
import { addDays, dayKey } from '../domain/time'
import type { Habit, ISODate, PlannedWorkout, Task, TentirSession } from '../types'
import { deleteEvent, saveEvent, setJaga } from './calendar'
import { saveCard } from './cards'
import { assertNoPatientIdentity } from './daily'
import { db } from './db'
import { deleteTransaction, saveTransaction } from './money'
import { deleteNote, saveNote } from './notes'
import { deletePlanned, savePlanned } from './schedule'
import { saveHabit } from './structure'
import { deleteSession, restoreSession, saveSession } from './tentir'

type AmendItem = Extract<ImportItem, { kind: 'ubah' | 'hapus' }>
type Row = Record<string, unknown>

export interface AmendResult {
  ubah: number
  hapus: number
  /** Alasan item yang dilewati (baris tidak ada, diblokir, atau gagal). */
  skipped: string[]
  /** Mengembalikan semua yang diubah/dihapus oleh panggilan ini. */
  undo: () => Promise<void>
}

const str = (v: unknown) => (v == null ? undefined : String(v))

/** Menerapkan satu ubah/hapus; mengembalikan fungsi pengurung (undo) untuknya. */
async function applyOne(item: AmendItem, row: Row): Promise<() => Promise<void>> {
  const id = String(row.id)
  const ch = item.kind === 'ubah' ? item.changes : {}
  const hapus = item.kind === 'hapus'
  const put = (table: string, before: Row) => async () => void (await db.table(table).put(before))
  switch (item.table) {
    case 'tugas': {
      if (hapus) {
        await db.tasks.delete(id)
        return put('tasks', row)
      }
      if (typeof ch.title === 'string') assertNoPatientIdentity(ch.title)
      const done = 'done' in ch ? Boolean(ch.done) : (row as unknown as Task).done
      await db.tasks.update(id, {
        ...ch,
        ...('done' in ch ? { done, doneAt: done ? Date.now() : null } : {}),
        updatedAt: Date.now(),
      })
      return put('tasks', row)
    }
    case 'agenda': {
      if (hapus) {
        await deleteEvent(id)
        return put('events', row)
      }
      await saveEvent({
        id,
        title: String(ch.title ?? row.title),
        date: String(ch.date ?? row.date),
        start: 'start' in ch ? (ch.start as string | null) : str(row.start),
        end: 'end' in ch ? (ch.end as string | null) : str(row.end),
        roleId: 'roleId' in ch ? (ch.roleId as string | null) : (row.roleId as string | null | undefined),
      })
      return put('events', row)
    }
    case 'sesi_latihan': {
      if (hapus) {
        await deletePlanned(id)
        return put('plannedWorkouts', row)
      }
      const p = row as unknown as PlannedWorkout
      const saved = await savePlanned({
        id,
        date: String(ch.date ?? p.date),
        kind: p.kind,
        start: String(ch.start ?? p.start),
        minutes: Number(ch.minutes ?? p.minutes),
        day: p.day,
        run: p.run,
        source: 'claude',
      })
      return async () => {
        if (saved.id !== id) await db.plannedWorkouts.delete(saved.id)
        await db.plannedWorkouts.put(p)
      }
    }
    case 'kartu': {
      if (hapus) {
        await db.flashcards.delete(id)
        return put('flashcards', row)
      }
      await saveCard(
        {
          id,
          front: String(ch.front ?? row.front),
          back: String(ch.back ?? row.back),
          system: 'system' in ch ? (ch.system as string) : str(row.system),
        },
        dayKey(),
      )
      return put('flashcards', row)
    }
    case 'catatan': {
      if (hapus) {
        await deleteNote(id)
        return put('notes', row)
      }
      await saveNote({
        id,
        text: String(ch.text ?? row.text),
        roleId: 'roleId' in ch ? (ch.roleId as string | null) : ((row.roleId as string | null | undefined) ?? null),
        color: (row.color as string | null | undefined) ?? null,
        pinned: 'pinned' in ch ? Boolean(ch.pinned) : Boolean(row.pinned),
      })
      return put('notes', row)
    }
    case 'transaksi': {
      if (hapus) {
        await deleteTransaction(id)
        return put('transactions', row)
      }
      await saveTransaction({
        id,
        type: row.type as 'income' | 'expense',
        amount: Number(ch.amount ?? row.amount),
        date: String(ch.date ?? row.date),
        categoryId: String(ch.categoryId ?? row.categoryId),
        note: 'note' in ch ? String(ch.note) : String(row.note ?? ''),
      })
      return put('transactions', row)
    }
    case 'sesi_tentir': {
      const before = row as unknown as TentirSession
      const beforeTx = before.transactionId ? await db.transactions.get(before.transactionId) : undefined
      if (hapus) {
        const removed = await deleteSession(id)
        return async () => {
          if (removed) await restoreSession(removed)
        }
      }
      await saveSession({ ...before, ...ch })
      const after = await db.tentirSessions.get(id)
      return async () => {
        if (after?.transactionId && after.transactionId !== before.transactionId) await db.transactions.delete(after.transactionId)
        await restoreSession({ session: before, tx: beforeTx })
      }
    }
    case 'habit': {
      await saveHabit({ ...(row as unknown as Habit), ...ch } as Habit)
      return put('habits', row)
    }
    case 'jaga': {
      const date = String(row.date) as ISODate
      const dates = [date, addDays(date, 1)]
      const [days, tasks] = await Promise.all([
        db.days.bulkGet(dates.map((d) => `#day:${d}`)),
        db.tasks.where('date').anyOf(dates).toArray(),
      ])
      await (hapus ? setJaga(date, false) : setJaga(date, true, (ch.shift as 'pagi' | 'malam' | null) ?? null))
      return async () => {
        for (const [i, d] of dates.entries()) {
          if (days[i]) await db.days.put(days[i]!)
          else await db.days.delete(`#day:${d}`)
        }
        await db.tasks.bulkPut(tasks)
      }
    }
  }
}

/** Menerapkan item ubah/hapus yang disetujui. Baris yang sudah tidak ada atau diblokir dilewati, bukan menggagalkan semuanya. */
export async function applyAmend(items: AmendItem[]): Promise<AmendResult> {
  const result: AmendResult = { ubah: 0, hapus: 0, skipped: [], undo: async () => {} }
  const undos: (() => Promise<void>)[] = []
  for (const item of items) {
    const spec = AMEND_TABLES[item.table as AmendTable]
    const name = item.label ?? `${spec.label} ${item.id}`
    try {
      const row = (await db.table(spec.dexie).get(amendRowId(item.table, item.id))) as Row | undefined
      if (!row) {
        result.skipped.push(`${name}: sudah tidak ada`)
        continue
      }
      const blocked = amendBlocked(item.table, row)
      if (blocked) {
        result.skipped.push(`${name}: ${blocked}`)
        continue
      }
      undos.push(await applyOne(item, row))
      result[item.kind]++
    } catch (e) {
      result.skipped.push(`${name}: ${(e as Error).message}`)
    }
  }
  result.undo = async () => {
    for (const u of undos.reverse()) await u()
  }
  return result
}

let lastUndo: (() => Promise<void>) | null = null

/** Pengurung hasil ubah/hapus terakhir (sekali pakai), untuk tombol Urungkan setelah menyetujui usulan. */
export function takeAmendUndo(): (() => Promise<void>) | null {
  const u = lastUndo
  lastUndo = null
  return u
}

export function rememberAmendUndo(undo: (() => Promise<void>) | null): void {
  lastUndo = undo
}
