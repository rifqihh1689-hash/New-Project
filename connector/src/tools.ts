/**
 * Alat (tools) connector Levelo untuk Claude. Semua perhitungan memakai kode domain app yang sama
 * (src/domain, src/db/defaults), jadi XP, level, resep latihan, dan pratinjau usulan identik dengan app.
 * Hanya `propose` yang menulis, dan itu pun ke tabel `proposals` (disetujui pengguna di app).
 */
import {
  DEFAULT_EXERCISES,
  DEFAULT_HABITS,
  DEFAULT_MUTABAAH,
  DEFAULT_PHASES,
  DEFAULT_PROFILE,
  DEFAULT_RITME,
  DEFAULT_ROLES,
  mergeWithDefaults,
} from '../../src/db/defaults'
import { computeResults, dailyRows } from '../../src/domain/dayRows'
import { inDay, muscleOf, nextDay, SPLITS } from '../../src/domain/exerciseCatalog'
import { IMPORT_ITEM_GUIDE } from '../../src/domain/importGuide'
import { describeItem, editExtraRefs, itemLabel, parseImport, type EditRefs } from '../../src/domain/importer'
import { categoriesFor, categoryLookup, mergeCategories, summarize as summarizeMoney } from '../../src/domain/money'
import { currentPhase } from '../../src/domain/phase'
import { detectPatientIdentity } from '../../src/domain/phi'
import { computeStreak, dayStatus, levelFromXp } from '../../src/domain/progress'
import { bridgeStatus, tokensLeft } from '../../src/domain/rewards'
import { resolveRules } from '../../src/domain/rules'
import { chapterWithMarks } from '../../src/domain/checkpoint'
import { carryType } from '../../src/domain/jaga'
import { chapterOn, effectiveRitme } from '../../src/domain/ritme'
import { daySchedule, plannedTitle } from '../../src/domain/schedule'
import { resolveDayTypes, resolveTrainingSchedule } from '../../src/domain/trainingSchedule'
import { sleepTotal } from '../../src/domain/sleep'
import { dayTentir, DEFAULT_TENTIR_RATE, summarize as summarizeTentir } from '../../src/domain/tentir'
import { addDays, dayKey, diffDays, isValidISODate, weekStart, wibMinutes } from '../../src/domain/time'
import {
  DEFAULT_TARGETS,
  estimate5k,
  exerciseHistory,
  planRunWeek,
  prescribe,
  projectTarget,
  readiness,
  runsOf,
  weeklyKm,
} from '../../src/domain/training'
import { reviewXpTotal } from '../../src/domain/weekly'
import { createId } from '../../src/lib/id'
import type {
  CalendarEvent,
  Category,
  Chapter,
  Claim,
  Day,
  Debt,
  Exercise,
  Flashcard,
  Habit,
  HabitLog,
  MainQuest,
  MutabaahItem,
  MutabaahLog,
  Note,
  Phase,
  PlannedWorkout,
  Profile,
  Proposal,
  Review,
  Role,
  Saving,
  Task,
  TentirSession,
  Transaction,
  Workout,
} from '../../src/types'
import type { Store } from './dexie'

export class ToolError extends Error {}

export interface ToolDef {
  name: string
  title: string
  description: string
  inputSchema: Record<string, unknown>
  readOnly: boolean
  run(args: Record<string, unknown>, ctx: ToolContext): Promise<unknown>
}

export interface ToolContext {
  store: Store
  /** Waktu sekarang (ms); bisa diganti di tes. */
  now: number
}

// ---------- Muat data dengan bawaan ----------

async function loadBase(store: Store) {
  const [profiles, roles, habits, phases, mutabaah] = await Promise.all([
    store.all<Profile>('profile'),
    store.all<Role>('lifeRoles'),
    store.all<Habit>('habits'),
    store.all<Phase>('phases'),
    store.all<MutabaahItem>('mutabaah'),
  ])
  const stored = profiles.find((p) => p.id === DEFAULT_PROFILE.id)
  const profile: Profile = { ...DEFAULT_PROFILE, ...stored, ritme: { ...DEFAULT_RITME, ...stored?.ritme } }
  return {
    profile,
    rules: resolveRules(profile.rules),
    roles: mergeWithDefaults(DEFAULT_ROLES, roles),
    habits: mergeWithDefaults(DEFAULT_HABITS, habits),
    phases: mergeWithDefaults(DEFAULT_PHASES, phases),
    mutabaah: mergeWithDefaults(DEFAULT_MUTABAAH, mutabaah),
  }
}

async function loadDays(store: Store) {
  const [days, tasks, logs, sessions, reviews] = await Promise.all([
    store.all<Day>('days'),
    store.all<Task>('tasks'),
    store.all<HabitLog>('habitLogs'),
    store.all<TentirSession>('tentirSessions'),
    store.all<Review>('reviews'),
  ])
  return { days, tasks, logs, sessions, reviews }
}

const round1 = (n: number) => Math.round(n * 10) / 10

function dateArg(args: Record<string, unknown>, key: string, fallback: string): string {
  const v = args[key]
  if (v == null || v === '') return fallback
  if (!isValidISODate(v)) throw new ToolError(`${key} harus tanggal YYYY-MM-DD.`)
  return v
}

function range(args: Record<string, unknown>, today: string, defaultDays: number, maxDays: number) {
  const to = dateArg(args, 'to', today)
  const from = dateArg(args, 'from', addDays(to, -(defaultDays - 1)))
  if (from > to) throw new ToolError('from harus ≤ to.')
  if (diffDays(to, from) >= maxDays) throw new ToolError(`Rentang maksimal ${maxDays} hari.`)
  return { from, to }
}

/** Data terkini untuk item ubah/hapus (sama dengan `loadEditRefs` di app). */
async function loadEditRefs(store: Store): Promise<EditRefs> {
  const [events, tasks, planned, days, cards, notes, transactions, sessions, habits] = await Promise.all([
    store.all<CalendarEvent>('events'),
    store.all<Task>('tasks'),
    store.all<PlannedWorkout>('plannedWorkouts'),
    store.all<Day>('days'),
    store.all<Flashcard>('flashcards'),
    store.all<Note>('notes'),
    store.all<Transaction>('transactions'),
    store.all<TentirSession>('tentirSessions'),
    store.all<Habit>('habits'),
  ])
  return {
    events,
    tasks,
    planned,
    jaga: days.filter((d) => d.type === 'jaga').map((d) => ({ date: d.date, shift: d.jagaShift ?? null })),
    ...editExtraRefs({ cards, notes, transactions, sessions, habits: mergeWithDefaults(DEFAULT_HABITS, habits) }),
  }
}

// ---------- Alat ----------

const getOverview: ToolDef = {
  name: 'get_overview',
  title: 'Ringkasan Levelo',
  description:
    "Konteks pengguna saat ini: tanggal hari Levelo (WIB, berganti 03.00), tipe hari ini, fase hidup, stase berjalan & berikutnya, level/XP/streak, peran, habit aktif, mutaba'ah, Main Quest aktif, aturan XP, kuota & tarif tentir, setelan makan, target latihan, dana jembatan, uang (kategori, utang & sisanya, tabungan), jumlah usulan menunggu. Panggil ini dulu sebelum alat lain.",
  inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  readOnly: true,
  async run(_args, { store, now }) {
    const today = dayKey(now)
    const [base, d, chapters, quests, savings, debts, claims, proposals, storedCats] = await Promise.all([
      loadBase(store),
      loadDays(store),
      store.all<Chapter>('chapters'),
      store.all<MainQuest>('mainQuests'),
      store.all<Saving>('savings'),
      store.all<Debt>('debts'),
      store.all<Claim>('claims'),
      store.all<Proposal>('proposals'),
      store.all<Category>('categories'),
    ])
    const categories = mergeCategories(storedCats)
    const results = computeResults({ ...d, habits: base.habits, roles: base.roles }, today, base.rules)
    const totalXp = [...results.values()].reduce((a, r) => a + r.xp, 0) + reviewXpTotal(d.reviews, base.rules)
    const level = levelFromXp(totalXp, base.rules)
    const firstDate = [...results.keys()].sort()[0] ?? null
    const streak = computeStreak(today, firstDate, (x) => dayStatus(results.get(x)))
    const day = d.days.find((x) => x.date === today)
    const phase = currentPhase(base.phases, today)
    const bridge = bridgeStatus(savings)
    return {
      today,
      dayType: day?.type ?? null,
      phase: phase && { name: phase.name, start: phase.start, end: phase.end },
      stase: chapters
        .filter((c) => c.end >= today)
        .sort((a, b) => a.start.localeCompare(b.start))
        .slice(0, 3)
        .map(({ name, start, end, weight, masuk, pulang }) => ({ name, start, end, weight, masuk, pulang })),
      level: {
        level: level.level,
        totalXp,
        xpIntoLevel: level.into,
        xpForNext: level.need,
        rewardTokens: tokensLeft(level.level, claims.length),
      },
      streak,
      roles: base.roles.filter((r) => !r.archived).map((r) => ({ id: r.id, name: r.name, recovery: r.recovery })),
      habits: base.habits
        .filter((h) => h.active)
        .map((h) => ({
          id: h.id,
          name: h.name,
          dayTypes: h.dayTypes,
          weekdays: h.weekdays,
          minutes: h.minutes,
          size: h.size,
          freq: h.freq ?? 'daily',
          roleId: h.roleId,
          note: h.note,
        })),
      mutabaah: base.mutabaah.filter((m) => !m.archived).map((m) => m.name),
      mainQuests: quests.filter((q) => q.status === 'aktif').map(({ name, roleId, next, progress }) => ({ name, roleId, next, progress })),
      xpRules: base.rules,
      ritme: base.profile.ritme,
      tentir: { capacityHoursPerWeek: base.profile.tentirCapacity, ratePerHour: base.profile.tentirRate ?? DEFAULT_TENTIR_RATE },
      nutrition: base.profile.nutrition ?? null,
      trainingTargets: { ...DEFAULT_TARGETS, ...base.profile.trainingTargets },
      bridgeFund: bridge.target == null ? null : { target: bridge.target, saved: bridge.saved },
      debtLeft: debts.reduce((a, x) => a + x.initial - x.payments.reduce((p, y) => p + y.amount, 0), 0),
      // Nama yang dipakai item keuangan di propose (kategori, utang untuk cicilan, tabungan untuk setoran).
      uang: {
        kategoriPengeluaran: categoriesFor('expense', categories).map((c) => c.name),
        kategoriPemasukan: categoriesFor('income', categories).map((c) => c.name),
        utang: debts.map((x) => ({ nama: x.name, sisa: x.initial - x.payments.reduce((p, y) => p + y.amount, 0), target: x.targetDate })),
        tabungan: savings.map((x) => ({
          nama: x.name,
          jenis: x.kind,
          terkumpul: x.deposits.reduce((p, y) => p + y.amount, 0),
          target: x.target,
        })),
      },
      pendingProposals: proposals.filter((p) => p.status === 'menunggu').length,
    }
  },
}

const getSummary: ToolDef = {
  name: 'get_summary',
  title: 'Ringkasan periode',
  description:
    "Ringkasan per hari dan total untuk rentang tanggal (maks. 120 hari; bawaan 7 hari terakhir): tipe hari, total tidur 24 jam, XP, lolos, tugas & habit selesai, mutaba'ah, jam tentir, latihan, lembur, suasana hati dari check-in malam (berat/biasa/baik; bila berat beberapa hari, tanggapi dengan empati dan sarankan meringankan target, bukan menambah); plus total per peran, rata-rata tidur di luar jaga, jam & pemasukan tentir, km lari, pemasukan/pengeluaran per kategori. Cocok untuk Muhasabah mingguan/bulanan.",
  inputSchema: {
    type: 'object',
    properties: {
      from: { type: 'string', description: 'YYYY-MM-DD (bawaan: 6 hari sebelum to)' },
      to: { type: 'string', description: 'YYYY-MM-DD (bawaan: hari ini)' },
    },
    additionalProperties: false,
  },
  readOnly: true,
  async run(args, { store, now }) {
    const today = dayKey(now)
    const { from, to } = range(args, today, 7, 120)
    const [base, d, mutLogs, workouts, txs, storedCats] = await Promise.all([
      loadBase(store),
      loadDays(store),
      store.all<MutabaahLog>('mutabaahLogs'),
      store.all<Workout>('workouts'),
      store.all<Transaction>('transactions'),
      store.all<Category>('categories'),
    ])
    const results = computeResults({ ...d, habits: base.habits, roles: base.roles }, today, base.rules)
    const roleName = new Map(base.roles.map((r) => [r.id, r.name]))
    const byRole: Record<string, { done: number; total: number }> = {}
    const rows = []
    const sleeps: number[] = []
    for (let date = from; date <= to; date = addDays(date, 1)) {
      const day = d.days.find((x) => x.date === date)
      const tasks = d.tasks.filter((t) => t.date === date)
      for (const t of tasks) {
        const k = roleName.get(t.roleId) ?? t.roleId
        byRole[k] ??= { done: 0, total: 0 }
        byRole[k].total++
        if (t.done) byRole[k].done++
      }
      const habitRows = dailyRows(
        date,
        day?.type ?? null,
        [],
        base.habits,
        d.logs.filter((l) => weekStart(l.date) === weekStart(date)),
        base.roles,
        d.sessions,
        base.rules.workEndLimit,
        day?.jagaShift ?? null,
      )
      const sleep = day ? sleepTotal(day.sleepNight, day.nap, base.rules) : null
      if (sleep != null && day?.type !== 'jaga') sleeps.push(sleep)
      const sessions = d.sessions.filter((s) => s.date === date)
      const w = workouts.filter((x) => x.date === date)
      const r = results.get(date)
      if (!day && !tasks.length && !sessions.length && !w.length) continue
      rows.push({
        date,
        type: day?.type ?? null,
        sleepTotal: sleep,
        xp: r?.xp ?? null,
        pass: r?.pass ?? null,
        tasks: `${tasks.filter((t) => t.done).length}/${tasks.length}`,
        habits: `${habitRows.filter((h) => h.done).length}/${habitRows.filter((h) => !h.weekly).length}`,
        mutabaah: mutLogs.filter((m) => m.date === date && m.done).length,
        tentirHours: sessions.length ? dayTentir(sessions, base.rules.workEndLimit).hours : 0,
        workouts: w.map((x) => (x.kind === 'lari' && x.run ? `lari ${x.run.km} km (${x.run.type})` : `beban ${x.entries.length} gerakan`)),
        overtime: day?.workEnd === 'late',
        note: day?.note || undefined,
        mood: day?.mood ? (['berat', 'biasa', 'baik'] as const)[day.mood - 1] : undefined,
        moodNote: day?.moodNote || undefined,
      })
    }
    const inRange = <T extends { date: string }>(list: T[]) => list.filter((x) => x.date >= from && x.date <= to)
    const tentir = summarizeTentir(inRange(d.sessions), base.rules.workEndLimit)
    const runs = runsOf(inRange(workouts))
    const typed = rows.filter((x) => x.type)
    return {
      from,
      to,
      days: rows,
      totals: {
        xp: typed.reduce((a, x) => a + (x.xp ?? 0), 0),
        daysPassed: typed.filter((x) => x.pass).length,
        daysTyped: typed.length,
        jaga: typed.filter((x) => x.type === 'jaga').length,
        avgSleepNonJaga: sleeps.length ? round1(sleeps.reduce((a, b) => a + b, 0) / sleeps.length) : null,
        tasksByRole: byRole,
        tentir: {
          hours: tentir.hours,
          sessions: tentir.count,
          income: tentir.fee,
          paid: tentir.paid,
          perHour: tentir.perHour,
          lateSessions: tentir.late,
        },
        strengthSessions: inRange(workouts).filter((x) => x.kind === 'beban').length,
        runKm: round1(runs.reduce((a, x) => a + x.run.km, 0)),
        overtimeDays: rows.filter((x) => x.overtime).length,
        money: (() => {
          const list = inRange(txs)
          const cats = categoryLookup(mergeCategories(storedCats))
          const sum = summarizeMoney(list)
          const byCategory: Record<string, number> = {}
          for (const t of list)
            if (t.type === 'expense') byCategory[cats(t.categoryId).name] = (byCategory[cats(t.categoryId).name] ?? 0) + t.amount
          return { income: sum.income, expense: sum.expense, balance: sum.balance, expenseByCategory: byCategory }
        })(),
      },
    }
  },
}

const TABLES: Record<string, string | null> = {
  tasks: 'date',
  days: 'date',
  habits: null,
  habitLogs: 'date',
  mutabaah: null,
  mutabaahLogs: 'date',
  events: 'date',
  chapters: 'start',
  mainQuests: null,
  tentirSessions: 'date',
  notes: null,
  flashcards: null,
  books: null,
  transactions: 'date',
  budgets: null,
  savings: null,
  debts: null,
  reviews: 'start',
  proposals: null,
  menus: null,
  mealPlans: 'date',
  exercises: null,
  workouts: 'date',
  rewards: null,
  claims: 'date',
  students: null,
  tentirPackages: null,
  materials: null,
  plannedWorkouts: 'date',
  lifeRoles: null,
  phases: null,
  profile: null,
}

const listRecords: ToolDef = {
  name: 'list_records',
  title: 'Data mentah',
  description:
    'Baris mentah satu tabel Levelo, bisa disaring tanggal (untuk tabel bertanggal). Tabel: ' +
    Object.keys(TABLES).join(', ') +
    ". Catatan: peran, habit, mutaba'ah, fase, gerakan, dan menu bawaan hidup di kode; di sini hanya yang pernah diubah/ditambah (pakai get_overview untuk daftar lengkap).",
  inputSchema: {
    type: 'object',
    properties: {
      table: { type: 'string', enum: Object.keys(TABLES) },
      from: { type: 'string', description: 'YYYY-MM-DD, untuk tabel bertanggal' },
      to: { type: 'string', description: 'YYYY-MM-DD, untuk tabel bertanggal' },
      limit: { type: 'number', description: 'Maks. baris (bawaan 200, maks. 1000)' },
    },
    required: ['table'],
    additionalProperties: false,
  },
  readOnly: true,
  async run(args, { store }) {
    const table = String(args.table ?? '')
    if (!(table in TABLES)) throw new ToolError(`Tabel tidak dikenal: ${table}.`)
    const field = TABLES[table]
    const from = args.from == null ? null : dateArg(args, 'from', '')
    const to = args.to == null ? null : dateArg(args, 'to', '')
    const limit = Math.min(1000, Math.max(1, Number(args.limit) || 200))
    let rows = await store.all<Record<string, unknown>>(table)
    if (field) {
      rows = rows
        .filter((r) => (!from || String(r[field]) >= from) && (!to || String(r[field]) <= to))
        .sort((a, b) => String(a[field]).localeCompare(String(b[field])))
    }
    // Gambar kartu tidak ikut (besar & tak berguna di percakapan); cukup tahu ada atau tidak.
    if (table === 'flashcards')
      rows = rows.map(({ frontImage, backImage, ...rest }) => ({ ...rest, hasImage: !!(frontImage || backImage) }))
    return { table, count: rows.length, rows: rows.slice(-limit) }
  },
}

const getTrainingPlan: ToolDef = {
  name: 'get_training_plan',
  title: 'Rencana latihan',
  description:
    'Program beban (full body / atas-bawah / push-pull-kaki) dan hari berikutnya; resep sesi beban berikutnya per gerakan (double progression, turun 10% setelah 2× gagal, deload saat e1RM stagnan, ringan saat pasca-jaga/kurang tidur), proyeksi bench ke target, rencana lari minggu ini (volume, pace santai/tempo dari perkiraan 5K, minggu pemulihan, 80/20), dan km minggu ini.',
  inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  readOnly: true,
  async run(_args, { store, now }) {
    const today = dayKey(now)
    const [base, days, exercises, workouts, planned] = await Promise.all([
      loadBase(store),
      store.all<Day>('days'),
      store.all<Exercise>('exercises'),
      store.all<Workout>('workouts'),
      store.all<PlannedWorkout>('plannedWorkouts'),
    ])
    const sorted = [...workouts].sort((a, b) => a.date.localeCompare(b.date))
    const day = days.find((x) => x.date === today)
    const ready = readiness(day?.type ?? null, day ? sleepTotal(day.sleepNight, day.nap, base.rules) : null)
    const targets = { ...DEFAULT_TARGETS, ...base.profile.trainingTargets }
    const active = mergeWithDefaults(DEFAULT_EXERCISES, exercises).filter((e) => !e.archived)
    const monday = weekStart(today)
    const jaga = days.filter((x) => x.type === 'jaga' && x.date >= monday && x.date <= addDays(monday, 6)).length
    const runs = runsOf(sorted)
    const bench = exerciseHistory('#ex:bench', sorted)
    const split = base.profile.trainingSplit ?? 'fullbody'
    const programDay = nextDay(split, sorted)
    return {
      today,
      readiness: ready,
      program: { split, nextDay: programDay, days: SPLITS[split].days },
      strength: active.map((ex) => {
        const history = exerciseHistory(ex.id, sorted)
        const last = history[history.length - 1]
        return {
          exercise: ex.name,
          muscle: muscleOf(ex),
          inNextSession: inDay(ex, split, programDay),
          last: last ? { date: last.date, sets: last.entry.sets, e1rm: round1(last.e1rm) } : null,
          next: prescribe(ex, history, ready),
        }
      }),
      benchProjection: { targetKg: targets.benchKg, ...projectTarget(bench, targets.benchKg, today) },
      run: {
        ...planRunWeek(runs, today, jaga, null),
        doneThisWeekKm: weeklyKm(runs, monday),
        est5kSec: estimate5k(runs, today),
        target5kSec: targets.fiveKSec,
      },
      // Sesi minggu ini yang sudah diberi hari & jam (lihat get_schedule untuk jadwal lengkap tiap hari).
      schedule: planned
        .filter((p) => p.date >= monday && p.date <= addDays(monday, 6))
        .sort((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start))
        .map((p) => ({
          date: p.date,
          start: p.start,
          minutes: p.minutes,
          title: plannedTitle(p),
          source: p.source,
          done: sorted.some((w) => w.date === p.date && w.kind === p.kind),
        })),
      scheduleSettings: resolveTrainingSchedule(base.profile.trainingSchedule, split),
    }
  },
}

/** Jadwal terpadu per tanggal, dihitung dengan kode yang sama dengan Beranda & Kalender. */
async function schedules(
  store: Store,
  base: Awaited<ReturnType<typeof loadBase>>,
  from: string,
  to: string,
  nowMinutes: number,
  today: string,
) {
  const [days, chapters, sessions, events, planned, workouts, tasks] = await Promise.all([
    store.all<Day>('days'),
    store.all<Chapter>('chapters'),
    store.all<TentirSession>('tentirSessions'),
    store.all<CalendarEvent>('events'),
    store.all<PlannedWorkout>('plannedWorkouts'),
    store.all<Workout>('workouts'),
    store.all<Task>('tasks'),
  ])
  const dates: string[] = []
  for (let d = from; d <= to; d = addDays(d, 1)) dates.push(d)
  const byDate = new Map(days.map((d) => [d.date, d]))
  // Satu hari ekstra di ujung untuk menentukan jam bangun besok.
  const types = resolveDayTypes(
    [...dates, addDays(to, 1)],
    (d) => byDate.get(d)?.type ?? null,
    carryType(byDate.get(addDays(from, -1))),
    (d) => byDate.get(d)?.jagaShift ?? null,
  )
  const ritmeOf = (i: number) =>
    effectiveRitme(
      types[i].type,
      base.profile.ritme,
      chapterWithMarks(chapterOn(chapters, types[i].date), types[i].type, byDate.get(types[i].date)?.marks),
      {
        shift: byDate.get(types[i].date)?.jagaShift ?? null,
        date: types[i].date,
      },
    )
  const morning = (slots: { time: string }[]) => slots.map((s) => s.time).find((t) => t >= '03.00' && t < '10.00') ?? null
  return dates.map((date, i) => {
    const day = byDate.get(date)
    const ritme = ritmeOf(i)
    const monday = weekStart(date)
    const s = daySchedule({
      date,
      type: types[i].type,
      ritme,
      sessions,
      events,
      planned,
      workouts,
      tasks,
      planActive: planned.some((p) => p.date >= monday && p.date <= addDays(monday, 6)),
      sleep: {
        wake: morning(ritmeOf(i + 1)) ?? morning(ritme),
        target: base.rules.sleepQuestMin,
        napLogged: day?.nap ?? 0,
        ...(date === today ? { nowMinutes } : {}),
      },
      readiness: readiness(day?.type ?? null, day ? sleepTotal(day.sleepNight, day.nap, base.rules) : null),
      lowEnergy: day?.energy != null && day.energy <= 2,
    })
    return {
      date,
      dayType: types[i].type,
      /** false = tipe hari belum dipilih (perkiraan: setelah jaga = pasca, Minggu = libur). */
      dayTypeSet: types[i].typed,
      /** Jam nyata dari checkpoint harian (pulang, selesai tentir, tidur, bangun); jam pulang sudah memajukan/memundurkan qailulah & blok belajar. */
      ...(day?.marks ? { checkpoint: day.marks } : {}),
      items: s.items.map((x) => ({
        time: x.time,
        until: x.until ?? null,
        title: x.title,
        source: x.source,
        ...(x.note ? { note: x.note } : {}),
        ...(x.warn ? { warn: x.warn } : {}),
        ...(x.source === 'latihan' || x.source === 'tugas' ? { done: !!x.done } : {}),
        // id untuk propose "ubah"/"hapus".
        ...(x.source === 'agenda' || x.source === 'tugas'
          ? { id: x.key.slice(1) }
          : x.source === 'latihan' && x.planned
            ? { id: x.planned.id }
            : {}),
      })),
      allDay: s.allDay.map((x) => ({ id: x.id, title: x.title })),
      conflicts: s.conflicts,
      bedtime: s.sleep?.bedtime ?? null,
    }
  })
}

/** Jadwal terpadu hari ini (untuk pengingat cron). */
export async function todaySchedule(store: Store, now: number) {
  const today = dayKey(now)
  const [day] = await schedules(store, await loadBase(store), today, today, wibMinutes(now), today)
  return day
}

const getSchedule: ToolDef = {
  name: 'get_schedule',
  title: 'Jadwal terpadu',
  description:
    'Jadwal terpadu per hari (bawaan: hari ini + 6 hari; maks. 14 hari): ritme tipe hari digabung sesi tentir, agenda, sesi latihan terjadwal, tugas berjam, dan jam tidur paling lambat (dari jam bangun & qailulah). Tiap butir punya jam, sumber (ritme/tentir/agenda/latihan/tugas/tidur), dan peringatan bentrok; agenda (juga yang seharian di allDay), sesi latihan, dan tugas berjam membawa id untuk propose "ubah"/"hapus". Bila pengguna mengetuk checkpoint harian (Selesai stase / Selesai tentir / Mau tidur / Bangun), jam nyatanya ada di `checkpoint`; jam pulang nyata sudah menggeser qailulah & blok belajar di hari itu. Pakai ini untuk mencari jam kosong sebelum mengusulkan sesi latihan, tentir, atau agenda.',
  inputSchema: {
    type: 'object',
    properties: {
      from: { type: 'string', description: 'YYYY-MM-DD (bawaan: hari ini)' },
      to: { type: 'string', description: 'YYYY-MM-DD (bawaan: from + 6 hari)' },
    },
    additionalProperties: false,
  },
  readOnly: true,
  async run(args, { store, now }) {
    const today = dayKey(now)
    const from = dateArg(args, 'from', today)
    const to = dateArg(args, 'to', addDays(from, 6))
    if (from > to) throw new ToolError('from harus ≤ to.')
    if (diffDays(to, from) >= 14) throw new ToolError('Rentang maksimal 14 hari.')
    const base = await loadBase(store)
    return { today, days: await schedules(store, base, from, to, wibMinutes(now), today) }
  },
}

const propose: ToolDef = {
  name: 'propose',
  title: 'Kirim usulan',
  description: `Kirim usulan ke Levelo: jadwal, tugas, habit, menu, dan juga keuangan (pemasukan, pengeluaran, utang baru, cicilan utang, setoran/penarikan tabungan), kartu ulasan UKMPPD, dan katalog buku Perpustakaan (jenis "buku"). Juga mengubah atau menghapus data yang sudah ada: agenda, tugas, sesi latihan terjadwal, jaga, kartu, catatan, transaksi, sesi tentir, dan habit (jenis "ubah"/"hapus", pakai id dari get_schedule atau list_records). TIDAK langsung ditulis: masuk halaman Usulan dan pengguna memilih item mana yang disetujui (item hapus tidak dicentang otomatis); ubah/hapus bisa diurungkan pengguna. Hapus hanya yang diminta pengguna. Satu usulan = satu topik (mis. "Pengeluaran minggu ini"). Tanggal YYYY-MM-DD, jam HH.MM. Dilarang menulis identitas pasien (nama, No. RM, tanggal lahir); item seperti itu ditolak. Untuk cicilan/setoran, nama utang/tabungan harus sama dengan yang ada (lihat "uang" di get_overview). Untuk sesi latihan, cek get_schedule dulu supaya tidak jatuh di hari jaga/pasca-jaga atau menabrak tentir & agenda.

Format item:
${IMPORT_ITEM_GUIDE}

Pakai id peran tanpa "#role:" (mis. "ukmppd", "orto", "koas", "tentir", "pulih", "uang").`,
  inputSchema: {
    type: 'object',
    properties: {
      summary: { type: 'string', description: 'Judul singkat usulan, mis. "Jadwal jaga Desember"' },
      items: { type: 'array', items: { type: 'object' }, minItems: 1, maxItems: 100 },
    },
    required: ['summary', 'items'],
    additionalProperties: false,
  },
  readOnly: false,
  async run(args, { store, now }) {
    const summary = String(args.summary ?? '')
      .trim()
      .slice(0, 200)
    const items = args.items
    if (!summary) throw new ToolError('summary wajib diisi.')
    if (!Array.isArray(items) || !items.length || items.length > 100) throw new ToolError('items harus daftar berisi 1–100 item.')
    if (items.some((i) => !i || typeof i !== 'object' || Array.isArray(i))) throw new ToolError('Setiap item harus objek JSON.')
    const phiSummary = detectPatientIdentity(summary)
    if (phiSummary) throw new ToolError(`summary mirip identitas pasien (${phiSummary}).`)
    const today = dayKey(now)
    const editing = items.some((i) =>
      /^(ubah|edit|ganti|pindah|hapus|delete|remove|batalkan)$/i.test(String((i as { jenis?: unknown }).jenis ?? '').trim()),
    )
    const [{ roles }, storedCats, debts, savings, records] = await Promise.all([
      loadBase(store),
      store.all<Category>('categories'),
      store.all<Debt>('debts'),
      store.all<Saving>('savings'),
      editing ? loadEditRefs(store) : undefined,
    ])
    const categories = mergeCategories(storedCats)
    const rows = parseImport(JSON.stringify(items), {
      roles,
      today,
      categories,
      debts: debts.map((d) => d.name),
      savings: savings.map((s) => s.name),
      records,
    })
    const problems = rows
      .filter((r) => r.error || r.phi)
      .map((r) => `item ${r.line}: ${r.phi ? `mirip identitas pasien (${r.phi})` : r.error}`)
    if (problems.length) throw new ToolError(`Usulan tidak disimpan. Perbaiki lalu kirim ulang:\n${problems.join('\n')}`)
    const harian = rows.filter((r) => r.item?.kind === 'harian').length
    if (harian && harian !== rows.length)
      throw new ToolError(
        'Catatan harian dikirim terpisah dari item lain (satu propose khusus "harian"), karena langsung diterapkan tanpa persetujuan.',
      )
    const auto = harian > 0
    const roleName = (id: string | undefined) => roles.find((r) => r.id === id)?.name ?? 'Koas'
    const categoryName = (id: string) => categoryLookup(categories)(id).name
    const proposal: Proposal = {
      id: createId('prp'),
      summary,
      items: items as Record<string, unknown>[],
      status: 'menunggu',
      source: 'claude',
      decidedAt: null,
      ...(auto ? { auto: true } : {}),
      createdAt: now,
      updatedAt: now,
    }
    await store.put('proposals', [proposal as unknown as Record<string, unknown>])
    if (auto)
      return `Catatan harian "${summary}" terkirim dan langsung tercatat begitu Levelo dibuka/sinkron (bisa diurungkan di Beranda):\n${rows
        .map((r) => `- ${describeItem(r.item!, roleName, categoryName)}`)
        .join('\n')}`
    return `Usulan "${summary}" tersimpan (${rows.length} item). Minta pengguna membuka Levelo → Usulan untuk menyetujui:\n${rows
      .map((r) => `- ${itemLabel(r.item!)}: ${describeItem(r.item!, roleName, categoryName)}`)
      .join('\n')}`
  },
}

export const TOOLS: ToolDef[] = [getOverview, getSummary, listRecords, getTrainingPlan, getSchedule, propose]

export const INSTRUCTIONS = `Levelo adalah app pengatur hidup pribadi seorang koas FK (koas → UKMPPD → PPDS Ortopedi). Data milik pengguna; kamu hanya membaca, dan semua perubahan lewat alat "propose" yang masuk ke halaman Usulan untuk disetujui.
- Hari Levelo memakai WIB dan berganti pukul 03.00. Tipe hari: stase, jaga, pasca (pasca-jaga: hanya pemulihan), libur.
- XP ala MBAPPE OS: Σ XP selesai (maks. 100) × pengali tidur 24 jam; lolos bila ≥ 60% isi hari selesai; jaga/pasca tidak memutus streak. Mutaba'ah tanpa skor.
- Prinsip: hadiah untuk pemulihan, bukan volume; maksimal 3 Main Quest aktif; kuota sampingan (tentir dll.) 9–15 jam/minggu.
- Catatan uang dari percakapan ("tadi beli buku 150rb", "dapat kiriman 1,5jt", "bayar utang kakak 500rb", "nabung 1jt ke dana jembatan") dikirim lewat propose sebagai pemasukan/pengeluaran/cicilan/setoran, juga utang baru. Nama utang & tabungan ada di get_overview → uang.
- Katalog Perpustakaan (buku ajar di Google Drive): propose item jenis "buku" (judul, sistem, stase, jenis_buku, ukuran_mb, drive_id, link); maks. 100 item per usulan, pecah per sistem. Cek list_records table=books dulu; yang sudah ada otomatis dilewati.
- Kartu ulasan UKMPPD (pengulangan berjarak) dibuat lewat propose jenis "kartu" (depan = pertanyaan/konsep, belakang = jawaban + alasan). Satu konsep per kartu, ringkas, mudah dijawab dari ingatan; bisa dari catatan pengguna atau soal yang sering salah.
- Catatan harian dari percakapan ("semalam tidur 23.30–05.00, qailulah 1 jam, tilawah", "hari ini berat", "pulang 15.20", "tentir selesai 21.00", "soal 40 sudah", "lari 3 km 21:40", rekap beban) dikirim lewat propose berisi item jenis "harian" saja: langsung tercatat tanpa persetujuan dan bisa diurungkan pengguna. Pakai nama habit & mutaba'ah persis seperti di get_overview. Jangan menebak tidur atau suasana hati yang tidak disebut pengguna. Dari satu sumber belajar, cakup SEMUA konsep (bukan hanya tabel ringkasan), pecah jadi beberapa usulan (maks. 100 item) per subtopik, dan beri "perlu_gambar" untuk diagnosis visual; kamu tidak bisa mengirim gambar, pengguna melampirkannya di app.
- Jadwal: get_schedule memberi satu linimasa per hari (ritme + tentir + agenda + latihan + jam tidur) beserta bentrok. Program latihan dimasukkan ke jam lewat propose "sesi_latihan"; hormati pemulihan (tidak ada latihan di hari jaga/pasca-jaga, jangan memotong tidur).
- Mengganti/memindah/menghapus data yang sudah ada (agenda, tugas, sesi latihan, jaga, kartu, catatan, transaksi, sesi tentir, habit): propose item "ubah"/"hapus" dengan id dari get_schedule (agenda & latihan) atau list_records (events, tasks, plannedWorkouts, flashcards, notes, transactions, tentirSessions, habits); jaga dihapus per tanggal; habit hanya diubah (nonaktifkan lewat aktif=tidak), tidak dihapus. Tetap masuk Usulan, bisa diurungkan. Hapus hanya yang diminta pengguna; bila ada beberapa yang cocok dan tidak jelas mana, tanyakan dulu.
- JANGAN pernah menulis identitas pasien (nama, No. RM, tanggal lahir, "Tn./Ny. + nama").
Mulai dengan get_overview.`
