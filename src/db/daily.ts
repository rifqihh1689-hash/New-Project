import { autoDayType, isAllowedOnDayType } from '../domain/dayType'
import { chapterOn, normalizeClock, slotOrder } from '../domain/ritme'
import { applyMinutes } from '../domain/habitGrid'
import { detectPatientIdentity } from '../domain/phi'
import { addDays, weekStart } from '../domain/time'
import { carryType, type JagaShift } from '../domain/jaga'
import { computeDay, isLocked } from '../domain/xp'
import { computeResults, dailyRows, toDayInput, type DailyRow } from '../domain/dayRows'
import { createId, privateId } from '../lib/id'
import type { Day, DayMarks, DayResult, DayType, Habit, ISODate, Task, WorkEnd, XpRules, XpSize } from '../types'
import { db } from './db'
import { bulkChange, bulkRemove, bulkRestore } from './bulk'
import { DEFAULT_ROLE_ID } from './defaults'
import { loadHabits, loadProfile, loadRoles, rulesOf } from './structure'

// ---------- Hari ----------

export function newDay(date: ISODate): Day {
  return { id: privateId.day(date), date, type: null, sleepNight: null, nap: 0, workEnd: null, note: '', updatedAt: Date.now() }
}

async function putDay(date: ISODate, change: (day: Day) => Partial<Day>): Promise<void> {
  await db.transaction('rw', db.days, async () => {
    const day = (await db.days.get(privateId.day(date))) ?? newDay(date)
    // Hari beku tetap bisa diberi catatan, tapi hasil XP-nya tidak dihitung ulang.
    await db.days.put({ ...day, ...change(day), id: day.id, date, updatedAt: Date.now() })
  })
}

/** Catat energi hari ini (1–5); `null` menghapus. Mengembalikan nilai sebelumnya untuk Urungkan. */
export async function setEnergy(date: ISODate, energy: Day['energy'] | null): Promise<Day['energy'] | null> {
  let prev: Day['energy'] | null = null
  await putDay(date, (day) => {
    prev = day.energy ?? null
    return { energy: energy ?? undefined }
  })
  return prev
}

/**
 * Memilih tipe hari. Saat pasca-jaga, tugas yang belum selesai dan bukan pemulihan pindah ke besok.
 * Mengembalikan ID tugas yang dipindah (untuk tombol Urungkan).
 */
export async function setDayType(
  date: ISODate,
  type: DayType | null,
  jagaShift?: JagaShift | null,
  /** Diisi otomatis (bukan pilihan pengguna). */
  auto = false,
): Promise<string[]> {
  let moved: string[] = []
  const roles = await loadRoles()
  const recovery = new Set(roles.filter((r) => r.recovery).map((r) => r.id))
  await db.transaction('rw', db.days, db.tasks, async () => {
    // Shift hanya berarti di hari jaga: pindah ke tipe lain menghapusnya; memilih Jaga tanpa shift tidak menebak.
    await putDay(date, (day) => ({
      type,
      typeAuto: auto,
      jagaShift: type === 'jaga' ? (jagaShift === undefined ? day.jagaShift : (jagaShift ?? undefined)) : undefined,
    }))
    if (type !== 'pasca') return
    const tasks = await db.tasks.where('date').equals(date).toArray()
    const toMove = tasks.filter((t) => !t.done && !isAllowedOnDayType('pasca', { recovery: recovery.has(t.roleId) }))
    const tomorrow = addDays(date, 1)
    const now = Date.now()
    await db.tasks.bulkPut(toMove.map((t) => ({ ...t, date: tomorrow, updatedAt: now })))
    moved = toMove.map((t) => t.id)
  })
  return moved
}

/**
 * Mengisi tipe hari otomatis untuk hari-hari yang masih bisa diisi mundur (tanpa pilihan, tanpa hasil beku):
 * stase pada hari kerja selama ada stase berjalan, libur pada hari Minggu. Pilihan pengguna, termasuk membatalkan
 * pilihan, tidak pernah ditimpa. Mengembalikan tanggal yang diisi.
 */
export async function autoFillDayTypes(today: ISODate): Promise<ISODate[]> {
  const rules = rulesOf(await loadProfile())
  const from = addDays(today, -rules.backfillDays)
  const [chapters, days] = await Promise.all([db.chapters.toArray(), db.days.where('date').between(from, today, true, true).toArray()])
  const byDate = new Map(days.map((d) => [d.date, d]))
  const filled: ISODate[] = []
  for (let date = from; date <= today; date = addDays(date, 1)) {
    const day = byDate.get(date)
    if (day?.type || day?.typeAuto !== undefined || day?.frozen) continue
    const type = autoDayType(date, !!chapterOn(chapters, date))
    if (!type) continue
    await setDayType(date, type, undefined, true)
    filled.push(date)
  }
  return filled
}

export const setSleep = (date: ISODate, sleepNight: number | null, nap: number) =>
  putDay(date, () => ({ sleepNight: sleepNight == null ? null : clampHours(sleepNight), nap: clampHours(nap) }))

/** Suasana hati dan catatan dari check-in malam; `mood` null menghapus. */
export const setMood = (date: ISODate, mood: Day['mood'] | null, note?: string) =>
  putDay(date, (day) => ({ mood: mood ?? undefined, moodNote: note === undefined ? day.moodNote : note.trim() || undefined }))

/** Tandai check-in malam selesai (atau batalkan dengan `false`). */
export const setCheckedIn = (date: ISODate, done = true) => putDay(date, () => ({ checkedInAt: done ? Date.now() : undefined }))

export const setWorkEnd = (date: ISODate, workEnd: WorkEnd | null) => putDay(date, () => ({ workEnd }))

/** Ketukan checkpoint harian: simpan/hapus (`null`) jam nyata. Tidak menyentuh XP, habit, atau tipe hari. */
export const setMarks = (date: ISODate, change: { [K in keyof DayMarks]?: string | null }) =>
  putDay(date, (day) => {
    const marks: DayMarks = { ...day.marks }
    for (const [k, v] of Object.entries(change) as [keyof DayMarks, string | null | undefined][]) {
      if (v == null) delete marks[k]
      else marks[k] = v
    }
    return { marks: Object.keys(marks).length ? marks : undefined }
  })

const clampHours = (h: number) => Math.round(Math.min(Math.max(h, 0), 16) * 4) / 4

// ---------- Tugas ----------

export interface TaskDraft {
  title: string
  roleId?: string | null
  date: ISODate
  important?: boolean
  size?: XpSize
  due?: ISODate | null
  source?: Task['source']
  start?: string | null
  end?: string | null
}

export class PatientIdentityError extends Error {
  constructor(reason: string) {
    super(`Terdeteksi pola mirip identitas pasien (${reason}). Hapus dulu sebelum menyimpan.`)
  }
}

/** Menolak teks yang mirip identitas pasien. Dipakai di semua kolom teks. */
export function assertNoPatientIdentity(...texts: string[]): void {
  for (const t of texts) {
    const reason = detectPatientIdentity(t)
    if (reason) throw new PatientIdentityError(reason)
  }
}

/** Jam tugas yang rapi: jam selesai hanya bila ada jam mulai dan lebih lambat. Kosong = tanpa jam. */
export function taskClock(start: string | null | undefined, end: string | null | undefined): Pick<Task, 'start' | 'end'> {
  const s = start ? normalizeClock(start) : null
  if (!s) return { start: null, end: null }
  const e = end ? normalizeClock(end) : null
  return { start: s, end: e && slotOrder(e) > slotOrder(s) ? e : null }
}

export async function addTask(draft: TaskDraft): Promise<Task> {
  const title = draft.title.trim()
  if (!title) throw new Error('Judul tugas kosong.')
  assertNoPatientIdentity(title)
  const now = Date.now()
  const task: Task = {
    id: createId('tsk'),
    title,
    roleId: draft.roleId || DEFAULT_ROLE_ID,
    date: draft.date,
    due: draft.due ?? null,
    important: !!draft.important,
    size: draft.size ?? 'sedang',
    subtasks: [],
    done: false,
    doneAt: null,
    source: draft.source ?? 'manual',
    ...taskClock(draft.start, draft.end),
    createdAt: now,
    updatedAt: now,
  }
  await db.tasks.add(task)
  return task
}

export async function updateTask(id: string, changes: Partial<Omit<Task, 'id' | 'createdAt'>>): Promise<void> {
  if (changes.title !== undefined) {
    changes.title = changes.title.trim()
    if (!changes.title) throw new Error('Judul tugas kosong.')
    assertNoPatientIdentity(changes.title)
  }
  if (changes.start !== undefined || changes.end !== undefined) {
    const current = await db.tasks.get(id)
    Object.assign(
      changes,
      taskClock(changes.start !== undefined ? changes.start : current?.start, changes.end !== undefined ? changes.end : current?.end),
    )
  }
  if (changes.subtasks) {
    changes.subtasks = changes.subtasks.map((st) => ({ ...st, title: st.title.trim() })).filter((st) => st.title)
    assertNoPatientIdentity(...changes.subtasks.map((st) => st.title))
  }
  await db.tasks.update(id, { ...changes, updatedAt: Date.now() })
}

/** Centang/batal satu subtugas tanpa membuka editor. */
export async function toggleSubtask(task: Task, subtaskId: string): Promise<void> {
  const subtasks = task.subtasks.map((st) => (st.id === subtaskId ? { ...st, done: !st.done } : st))
  await db.tasks.update(task.id, { subtasks, updatedAt: Date.now() })
}

export async function toggleTask(task: Task): Promise<void> {
  const done = !task.done
  await db.tasks.update(task.id, { done, doneAt: done ? Date.now() : null, updatedAt: Date.now() })
}

export async function deleteTask(id: string): Promise<Task | undefined> {
  const task = await db.tasks.get(id)
  await db.tasks.delete(id)
  return task
}

export async function restoreTask(task: Task): Promise<void> {
  await db.tasks.put(task)
}

export async function moveTasks(ids: string[], date: ISODate): Promise<void> {
  const now = Date.now()
  await db.transaction('rw', db.tasks, async () => {
    for (const id of ids) await db.tasks.update(id, { date, updatedAt: now })
  })
}

/** "Tutup hari": pindahkan tugas yang belum selesai ke besok. */
export async function moveUndoneToTomorrow(date: ISODate): Promise<string[]> {
  const ids = (await db.tasks.where('date').equals(date).toArray()).filter((t) => !t.done).map((t) => t.id)
  await moveTasks(ids, addDays(date, 1))
  return ids
}

// ---------- Habit & mutaba'ah ----------

export async function setHabitDone(habitId: string, date: ISODate, done: boolean): Promise<void> {
  const id = privateId.habitLog(habitId, date)
  await db.transaction('rw', db.habitLogs, async () => {
    const prev = await db.habitLogs.get(id)
    await db.habitLogs.put({ ...prev, id, habitId, date, done, updatedAt: Date.now() })
  })
}

/** Menambah (atau mengurangi) menit habit hari itu; selesai otomatis bila mencapai target. */
export async function addHabitMinutes(habit: Pick<Habit, 'id' | 'minutes'>, date: ISODate, delta: number): Promise<void> {
  const id = privateId.habitLog(habit.id, date)
  await db.transaction('rw', db.habitLogs, async () => {
    const prev = await db.habitLogs.get(id)
    const next = applyMinutes(prev?.minutes ?? 0, delta, habit.minutes)
    await db.habitLogs.put({ ...prev, id, habitId: habit.id, date, ...next, updatedAt: Date.now() })
  })
}

export async function setMutabaahDone(itemId: string, date: ISODate, done: boolean): Promise<void> {
  await db.mutabaahLogs.put({ id: privateId.mutabaahLog(itemId, date), itemId, date, done, updatedAt: Date.now() })
}

// ---------- Hitung hari ----------

export { computeResults, dailyRows, sortTasks, toDayInput, weeklyFirstDone, withWorkEndRule, type DailyRow } from '../domain/dayRows'

export interface DaySnapshot {
  date: ISODate
  day: Day | null
  prevType: DayType | null
  rows: DailyRow[]
  result: DayResult
  frozen: boolean
}

/** Data satu hari lengkap dengan hasil XP-nya (hasil beku bila hari sudah terkunci). */
export async function loadDaySnapshot(date: ISODate, today: ISODate): Promise<DaySnapshot & { rules: XpRules }> {
  const [day, prev, tasks, habits, logs, roles, profile, sessions] = await Promise.all([
    db.days.get(privateId.day(date)),
    db.days.get(privateId.day(addDays(date, -1))),
    db.tasks.where('date').equals(date).toArray(),
    loadHabits(),
    db.habitLogs
      .where('date')
      .between(weekStart(date), addDays(weekStart(date), 6), true, true)
      .toArray(),
    loadRoles(),
    loadProfile(),
    db.tentirSessions.where('date').equals(date).toArray(),
  ])
  const rules = rulesOf(profile)
  const rows = dailyRows(date, day?.type ?? null, tasks, habits, logs, roles, sessions, rules.workEndLimit, day?.jagaShift ?? null)
  const prevType = carryType(prev)
  const result = day?.frozen ?? computeDay(toDayInput(day ?? null, prevType, rows), rules, { final: isLocked(date, today, rules) })
  return { date, day: day ?? null, prevType, rows, result, frozen: !!day?.frozen, rules }
}

/**
 * Semua hasil harian untuk XP total & streak. Hari beku memakai hasil bekunya;
 * hari lain dihitung dari data saat ini.
 */
export async function loadAllResults(
  today: ISODate,
): Promise<{ results: Map<ISODate, DayResult>; firstDate: ISODate | null; rules: XpRules }> {
  const [days, tasks, habits, logs, roles, profile, sessions] = await Promise.all([
    db.days.toArray(),
    db.tasks.toArray(),
    loadHabits(),
    db.habitLogs.toArray(),
    loadRoles(),
    loadProfile(),
    db.tentirSessions.toArray(),
  ])
  const rules = rulesOf(profile)
  const results = computeResults({ days, tasks, habits, logs, roles, sessions }, today, rules)
  const dates = [...results.keys()].sort()
  return { results, firstDate: dates[0] ?? null, rules }
}

/** Membekukan hari yang lewat jendela isi mundur (dijalankan saat app dibuka & ganti hari). */
export async function freezeLockedDays(today: ISODate): Promise<number> {
  const { results, rules } = await loadAllResults(today)
  const toFreeze = (await db.days.toArray()).filter((d) => d.type && !d.frozen && isLocked(d.date, today, rules) && results.has(d.date))
  if (!toFreeze.length) return 0
  await db.days.bulkPut(toFreeze.map((d) => ({ ...d, frozen: results.get(d.date)!, updatedAt: Date.now() })))
  return toFreeze.length
}

// ---------- Aksi massal (mode Pilih) ----------

export const deleteTasks = (ids: Iterable<string>) => bulkRemove(db.tasks, ids)
export const restoreTasks = (rows: Task[]) => bulkRestore(db.tasks, rows)

/** Tandai banyak tugas selesai/belum; mengembalikan keadaan lama untuk Urungkan (`restoreTasks`). */
export async function setTasksDone(ids: Iterable<string>, done: boolean): Promise<Task[]> {
  const now = Date.now()
  return db.transaction('rw', db.tasks, async () => {
    const rows = (await db.tasks.bulkGet([...ids])).filter((t): t is Task => !!t)
    await db.tasks.bulkPut(rows.map((t) => (t.done === done ? t : { ...t, done, doneAt: done ? now : null, updatedAt: now })))
    return rows
  })
}

/** Pindahkan banyak tugas ke tanggal lain; mengembalikan keadaan lama untuk Urungkan (`restoreTasks`). */
export const moveTasksTo = (ids: Iterable<string>, date: ISODate) => bulkChange(db.tasks, ids, { date })
