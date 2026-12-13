import { useLiveQuery } from 'dexie-react-hooks'
import { editExtraRefs, parseImport, type EditRefs, type ImportRow } from '../domain/importer'
import { createId } from '../lib/id'
import type { ISODate, Proposal, Role } from '../types'
import { db } from './db'
import { isEditItem, restoreEdits, snapshotEdits } from './edits'
import { snapshotDates, restoreSnapshots } from './harian'
import { applyImport, summaryText } from './importer'
import { loadMoneyRefs, type MoneyRefs } from './money'
import { loadHabits, loadRoles } from './structure'

export async function loadProposals(): Promise<Proposal[]> {
  return (await db.proposals.toArray()).sort((a, b) => b.createdAt - a.createdAt)
}

/** Data terkini yang boleh diubah/dihapus lewat usulan (agenda, tugas, sesi latihan, jaga). */
export async function loadEditRefs(): Promise<EditRefs> {
  const [events, tasks, planned, jagaDays, cards, notes, transactions, sessions, habits] = await Promise.all([
    db.events.toArray(),
    db.tasks.toArray(),
    db.plannedWorkouts.toArray(),
    db.days.where('type').equals('jaga').toArray(),
    db.flashcards.toArray(),
    db.notes.toArray(),
    db.transactions.toArray(),
    db.tentirSessions.toArray(),
    loadHabits(),
  ])
  return {
    events,
    tasks,
    planned,
    jaga: jagaDays.map((d) => ({ date: d.date, shift: d.jagaShift ?? null })),
    ...editExtraRefs({ cards, notes, transactions, sessions, habits }),
  }
}

export const useEditRefs = () => useLiveQuery(loadEditRefs, [])

/** Baris pratinjau sebuah usulan (sama dengan pratinjau Impor). */
export function previewProposal(
  p: Pick<Proposal, 'items'>,
  roles: Role[],
  today: ISODate,
  money?: MoneyRefs,
  records?: EditRefs,
): ImportRow[] {
  return parseImport(JSON.stringify(p.items ?? []), { roles, today, ...money, records })
}

/** Usulan yang dibuat di app (mis. tes); connector menulis langsung lewat REST dengan bentuk yang sama. */
export async function addProposal(summary: string, items: Record<string, unknown>[]): Promise<Proposal> {
  const now = Date.now()
  const p: Proposal = {
    id: createId('prp'),
    summary,
    items,
    status: 'menunggu',
    source: 'claude',
    decidedAt: null,
    createdAt: now,
    updatedAt: now,
  }
  await db.proposals.add(p)
  return p
}

/**
 * Menyetujui usulan: item yang dipilih (indeks baris pratinjau) ditulis lewat jalur Impor.
 * Baris galat atau mirip identitas pasien tidak pernah ditulis.
 */
export async function approveProposal(id: string, today: ISODate, selected?: Set<number>): Promise<string> {
  const p = await db.proposals.get(id)
  if (!p || p.status !== 'menunggu') throw new Error('Usulan sudah diputuskan.')
  const rows = previewProposal(p, await loadRoles(), today, await loadMoneyRefs(), await loadEditRefs())
  const items = rows.filter((r, i) => r.item && !r.phi && (!selected || selected.has(i))).map((r) => r.item!)
  const harianDates = items.flatMap((it) => (it.kind === 'harian' ? [it.date] : []))
  const undo = harianDates.length ? await snapshotDates(harianDates) : undefined
  const edits = items.filter(isEditItem)
  const revert = edits.length ? await snapshotEdits(edits) : undefined
  const result = items.length ? summaryText(await applyImport(items)) : 'Tidak ada item yang diterapkan.'
  await db.proposals.update(id, {
    status: 'disetujui',
    decidedAt: Date.now(),
    result,
    ...(undo ? { undo } : {}),
    ...(revert ? { revert } : {}),
    updatedAt: Date.now(),
  })
  return result
}

let applying: Promise<number> | null = null

/**
 * Menerapkan catatan harian dari Claude (`auto`) tanpa menunggu persetujuan. Dipanggil saat app terbuka
 * dan setiap ada usulan baru; aman diulang (nilai yang sama ditulis ulang). Mengembalikan jumlah yang diterapkan.
 */
export function autoApplyProposals(today: ISODate): Promise<number> {
  applying ??= (async () => {
    const pending = (await db.proposals.where('status').equals('menunggu').toArray()).filter((p) => p.auto)
    for (const p of pending) await approveProposal(p.id, today)
    return pending.length
  })().finally(() => {
    applying = null
  })
  return applying
}

/** Mengurungkan catatan harian yang diterapkan otomatis: tanggalnya kembali seperti sebelumnya. */
export async function undoAutoProposal(id: string): Promise<void> {
  const p = await db.proposals.get(id)
  if (!p?.undo || p.undone) return
  await restoreSnapshots(p.undo)
  await db.proposals.update(id, { undone: true, result: `${p.result ?? ''} Diurungkan.`.trim(), updatedAt: Date.now() })
}

/** Mengurungkan ubah/hapus dari usulan yang disetujui: agenda, tugas, sesi latihan, dan jaga kembali seperti semula. */
export async function undoProposalEdits(id: string): Promise<boolean> {
  const p = await db.proposals.get(id)
  if (!p?.revert || p.undone) return false
  await restoreEdits(p.revert)
  await db.proposals.update(id, { undone: true, result: `${p.result ?? ''} Ubah/hapus diurungkan.`.trim(), updatedAt: Date.now() })
  return true
}

export async function rejectProposal(id: string): Promise<void> {
  await db.proposals.update(id, { status: 'ditolak', decidedAt: Date.now(), updatedAt: Date.now() })
}

/** Mengembalikan usulan yang ditolak ke "menunggu" (Urungkan). */
export async function reopenProposal(id: string): Promise<void> {
  await db.proposals.update(id, { status: 'menunggu', decidedAt: null, updatedAt: Date.now() })
}

/** Usulan yang sudah diputuskan diringkas (daftar item dibuang) setelah ini; baris riwayatnya tetap. */
export const COMPACT_AFTER_DAYS = 30

/**
 * Meringkas usulan lama: yang sudah disetujui/ditolak lebih dari `COMPACT_AFTER_DAYS` hari dibuang daftar itemnya
 * (hasilnya sudah ada di data aslinya: tugas, menu, jadwal). Judul, status, tanggal, dan hasil tetap.
 * Yang masih menunggu tidak pernah disentuh. Aman diulang di banyak perangkat. Mengembalikan jumlah yang diringkas.
 */
export async function compactProposals(now: number = Date.now()): Promise<number> {
  const cutoff = now - COMPACT_AFTER_DAYS * 86_400_000
  const old = (await db.proposals.where('status').anyOf('disetujui', 'ditolak').toArray()).filter(
    (p) => p.decidedAt != null && p.decidedAt < cutoff && (p.items.length > 0 || !!p.undo || !!p.revert),
  )
  if (!old.length) return 0
  await db.proposals.bulkPut(old.map((p) => ({ ...p, items: [], undo: undefined, revert: undefined, updatedAt: now })))
  return old.length
}

/** Menghapus satu usulan yang sudah diputuskan dari riwayat; mengembalikan barisnya untuk Urungkan. */
export async function deleteProposal(id: string): Promise<Proposal | undefined> {
  const p = await db.proposals.get(id)
  if (!p || p.status === 'menunggu') return undefined
  await db.proposals.delete(id)
  return p
}

/** Menghapus semua usulan yang ditolak; mengembalikan barisnya untuk Urungkan. */
export async function deleteRejectedProposals(): Promise<Proposal[]> {
  const rows = await db.proposals.where('status').equals('ditolak').toArray()
  await db.proposals.bulkDelete(rows.map((p) => p.id))
  return rows
}

export const restoreProposals = (rows: Proposal[]) => db.proposals.bulkPut(rows)

// ---------- Aksi massal (mode Pilih) ----------

/** Hapus banyak usulan yang sudah diputuskan (yang masih menunggu tidak disentuh). */
export async function deleteProposals(ids: Iterable<string>): Promise<Proposal[]> {
  const rows = (await db.proposals.bulkGet([...ids])).filter((p): p is Proposal => !!p && p.status !== 'menunggu')
  await db.proposals.bulkDelete(rows.map((p) => p.id))
  return rows
}

/**
 * Setujui banyak usulan sekaligus (semua item per usulan; baris galat/identitas pasien tetap dilewati).
 * Usulan yang memuat item hapus tidak ikut: dihitung di `review` supaya ditinjau satu per satu.
 */
export async function approveMany(ids: Iterable<string>, today: ISODate): Promise<{ done: number; failed: number; review: number }> {
  const list = [...ids]
  const rows = await db.proposals.bulkGet(list)
  const needsReview = new Set<string>()
  const [roles, money, records] = await Promise.all([loadRoles(), loadMoneyRefs(), loadEditRefs()])
  for (const p of rows)
    if (p && previewProposal(p, roles, today, money, records).some((r) => r.item?.kind === 'hapus')) needsReview.add(p.id)
  let done = 0
  let failed = 0
  for (const id of list) {
    if (needsReview.has(id)) continue
    try {
      await approveProposal(id, today)
      done++
    } catch {
      failed++
    }
  }
  return { done, failed, review: needsReview.size }
}

/** Tolak banyak usulan; mengembalikan id yang benar-benar ditolak (Urungkan = `reopenProposal` tiap id). */
export async function rejectMany(ids: Iterable<string>): Promise<string[]> {
  const rows = (await db.proposals.bulkGet([...ids])).filter((p): p is Proposal => !!p && p.status === 'menunggu')
  for (const p of rows) await rejectProposal(p.id)
  return rows.map((p) => p.id)
}
