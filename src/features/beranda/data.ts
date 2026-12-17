import { useLiveQuery } from 'dexie-react-hooks'
import { suggestDayType } from '../../domain/dayType'
import { computeStreak, consistency, dayStatus, levelFromXp } from '../../domain/progress'
import { tokensLeft } from '../../domain/rewards'
import { sortEvents } from '../../domain/calendar'
import { napToNextTier, sleepTotal } from '../../domain/sleep'
import { addDays, addMonths, monthOf, weekDates, weekStart } from '../../domain/time'
import { effectiveRitme, workEndTime } from '../../domain/ritme'
import { proteinTarget, resolveNutrition, slotsFor } from '../../domain/menu'
import { loadMenus } from '../../db/menu'
import { previousMonday, reviewWindow, reviewXpTotal } from '../../domain/weekly'
import { savingPlan } from '../../domain/money'
import { docStats, nextDeadline } from '../../domain/ppds'
import { energyReport } from '../../domain/energy'
import { cashPlan } from '../../domain/cashflow'
import { DEFAULT_STUDY_WEEKLY, systemStats, weakestSystem, weekProgress } from '../../domain/study'
import { diffDays } from '../../domain/time'
import { lowMoodRun } from '../../domain/checkin'
import { chapterWithMarks } from '../../domain/checkpoint'
import { privateId } from '../../lib/id'
import { db } from '../../db/db'
import { loadAllResults, loadDaySnapshot } from '../../db/daily'
import { loadDaySchedule } from '../../db/schedule'
import { currentPhase, loadMutabaah, loadPhases, loadProfile, loadRoles } from '../../db/structure'
import type { DayType, ISODate } from '../../types'

/** Semua data Beranda dalam satu kueri reaktif: berubah di perangkat mana pun → Beranda ikut. */
export async function loadBeranda(today: ISODate) {
  const week = weekDates(today)
  const month = monthOf(today)
  const [snap, roles, phases, profile, mutItems, mutLogs, all, weekDays, tentir, txs, budgets, debts, savings, mainQuests, chapters] =
    await Promise.all([
      loadDaySnapshot(today, today),
      loadRoles(),
      loadPhases(),
      loadProfile(),
      loadMutabaah(),
      db.mutabaahLogs.where('date').between(addDays(today, -29), today, true, true).toArray(),
      loadAllResults(today),
      db.days.where('date').between(week[0], week[6], true, true).toArray(),
      db.tentirSessions.where('date').between(week[0], week[6], true, true).toArray(),
      db.transactions.where('date').between(`${month}-01`, `${month}-31`, true, true).toArray(),
      db.budgets.where('month').equals(month).toArray(),
      db.debts.toArray(),
      db.savings.toArray(),
      db.mainQuests.where('status').equals('aktif').toArray(),
      db.chapters.where('end').aboveOrEqual(today).toArray(),
    ])
  const [
    reviews,
    lastReview,
    menus,
    todayMeals,
    claimCount,
    pendingProposals,
    agenda,
    lastMonthReview,
    recentDays,
    strength,
    studyLogs,
    cards,
    docs,
    pastTxs,
    unpaidTentir,
    scheduleData,
    autoLogs,
  ] = await Promise.all([
    db.reviews.where('period').equals('minggu').toArray(),
    db.reviews.get(privateId.weeklyReview(previousMonday(weekStart(today)))),
    loadMenus(),
    db.mealPlans.where('date').equals(today).toArray(),
    db.claims.count(),
    db.proposals
      .where('status')
      .equals('menunggu')
      .filter((p) => !p.auto)
      .count(),
    db.events.where('date').equals(today).toArray(),
    // Prioritas bulan ini ditulis di Muhasabah bulanan bulan lalu.
    db.reviews.get(privateId.monthlyReview(addMonths(monthOf(today), -1))),
    db.days.where('date').between(addDays(today, -27), today, true, true).toArray(),
    db.workouts.where('kind').equals('beban').toArray(),
    db.studyLogs.toArray(),
    db.flashcards.where('due').belowOrEqual(today).count(),
    db.ppdsDocs.toArray(),
    db.transactions
      .where('date')
      .between(`${addMonths(month, -3)}-01`, `${month}-31`, true, true)
      .toArray(),
    db.tentirSessions
      .where('date')
      .between(`${month}-01`, `${month}-31`, true, true)
      .filter((x) => !x.paid)
      .toArray(),
    loadDaySchedule(today),
    // Catatan harian dari Claude dalam 24 jam terakhir (bisa diurungkan dari Beranda).
    db.proposals
      .where('status')
      .equals('disetujui')
      .filter((p) => !!p.auto && !p.undone && (p.decidedAt ?? 0) > Date.now() - 86_400_000)
      .toArray(),
  ])
  const nutrition = resolveNutrition(profile.nutrition)
  const menuById = new Map(menus.map((m) => [m.id, m]))
  const meals = slotsFor(nutrition.mealsPerDay).map((slot) => {
    const id = todayMeals.find((e) => e.slot === slot)?.menuId
    return { slot, menu: id ? (menuById.get(id) ?? null) : null }
  })

  const { results, firstDate, rules } = all
  const totalXp = [...results.values()].reduce((sum, r) => sum + r.xp, 0) + reviewXpTotal(reviews, rules)
  const level = levelFromXp(totalXp, rules)
  const streak = computeStreak(today, firstDate, (d) => dayStatus(results.get(d)))
  const total = sleepTotal(snap.day?.sleepNight ?? null, snap.day?.nap ?? 0, rules)

  const mutDone = new Map<string, Set<string>>()
  for (const log of mutLogs) if (log.done) (mutDone.get(log.itemId) ?? mutDone.set(log.itemId, new Set()).get(log.itemId)!).add(log.date)
  const mutabaah = mutItems
    .filter((m) => !m.archived)
    .map((m) => {
      const dates = mutDone.get(m.id) ?? new Set<string>()
      return { item: m, done: dates.has(today), week: consistency(dates, today, 7).done, month: consistency(dates, today, 30).done }
    })

  const phase = currentPhase(phases, today)
  const suggested = suggestDayType(today, snap.prevType) as DayType
  const ritmeType = snap.day?.type ?? suggested
  const chapter = chapters.filter((c) => c.start <= today).sort((a, b) => b.start.localeCompare(a.start))[0] ?? null
  const weekTypes = new Map(weekDays.map((d) => [d.date, d.type]))
  const expense = txs.filter((t) => t.type === 'expense').reduce((s, t) => s + t.amount, 0)
  const income = txs.filter((t) => t.type === 'income').reduce((s, t) => s + t.amount, 0)
  const budget = budgets.reduce((s, b) => s + b.amount, 0)
  const debtLeft = debts.reduce((s, d) => s + d.initial - d.payments.reduce((p, x) => p + x.amount, 0), 0)
  const debtInitial = debts.reduce((s, d) => s + d.initial, 0)
  const bridge = savings.filter((s) => s.kind === 'jembatan')
  const lastStrength = strength.reduce<string | null>((a, w) => (w.date <= today && (!a || w.date > a) ? w.date : a), null)
  const milestone =
    phases
      .filter((p) => !p.archived)
      .flatMap((p) => [
        p.start && p.start > today ? { name: `${p.name} mulai`, date: p.start } : null,
        p.end && p.end > today ? { name: p.id === phase?.id ? `${p.name} selesai` : p.name, date: p.end } : null,
      ])
      .filter((x): x is { name: string; date: string } => !!x)
      .sort((a, b) => a.date.localeCompare(b.date))[0] ?? null
  const studyTarget = profile.study
  const weakest = weakestSystem(systemStats(studyLogs))
  const studyWeek = weekProgress(studyLogs, today, studyTarget?.weeklyQuestions ?? DEFAULT_STUDY_WEEKLY)
  // Tanggal UKMPPD dari Belajar ikut jadi tanggal penting bila lebih dekat dari yang di fase hidup.
  const exam = studyTarget?.examDate && studyTarget.examDate > today ? { name: 'UKMPPD', date: studyTarget.examDate } : null
  const energy = energyReport(recentDays, today)
  const cashPlanNow = cashPlan({
    txs: pastTxs,
    today,
    debts,
    budget: budgets.reduce((a, b) => a + b.amount, 0),
    incomeExpected: unpaidTentir.reduce((a, x) => a + x.fee, 0),
    saving: null,
  })
  const hasMoneyData = pastTxs.length > 0 || debts.length > 0
  const dueDoc = nextDeadline(docs)
  const questWithNext = [...mainQuests].filter((q) => q.next.trim()).sort((a, b) => a.progress - b.progress)[0]
  const insightBase = {
    ppds: {
      questCount: mainQuests.length,
      quest: questWithNext ? { name: questWithNext.name, next: questWithNext.next } : null,
      docs: { total: docs.length, ready: docs.filter((d) => d.status === 'siap').length, overdue: docStats(docs, today).overdue },
      nextDoc: dueDoc ? { name: (dueDoc as (typeof docs)[number]).name, due: dueDoc.due! } : null,
    },
    study: {
      weekDone: studyWeek.done,
      weekTarget: studyWeek.target,
      behind: studyWeek.behind,
      perDayLeft: studyWeek.perDayLeft,
      weakest: weakest && weakest.accuracy != null ? { system: weakest.system, accuracy: weakest.accuracy } : null,
      examDateSet: !!studyTarget?.examDate,
      cardsDue: cards,
    },
    energy: { lowRun: energy.lowRun, pattern: energy.pattern },
    cash: hasMoneyData ? { net: cashPlanNow.thisMonth.net } : null,
    sleep: [0, 1, 2].map((n) => {
      const d = recentDays.find((x) => x.date === addDays(today, -n))
      return d ? sleepTotal(d.sleepNight, d.nap, rules) : null
    }),
    daysSinceStrength: lastStrength ? diffDays(today, lastStrength) : null,
    nextChapter: chapters.filter((c) => c.start > today).sort((a, b) => a.start.localeCompare(b.start))[0] ?? null,
    milestone: exam && (!milestone || exam.date <= milestone.date) ? exam : milestone,
    reviewOpen: reviewWindow(previousMonday(weekStart(today)), today) === 'buka' && !lastReview?.completedAt,
    savings: savings.map((s) => {
      const plan = savingPlan(s, today)
      return {
        name: s.name,
        kind: s.kind,
        saved: plan.done,
        target: plan.target,
        perMonth: plan.perMonth,
        depositedThisMonth: s.deposits.some((d) => monthOf(d.date) === month),
      }
    }),
  }
  const tentirIncome = txs.filter((t) => t.type === 'income' && t.tentirSessionId).reduce((s, t) => s + t.amount, 0)

  return {
    today,
    snap,
    rules,
    roles,
    phases: phases.filter((p) => !p.archived),
    phase,
    chapter,
    chapterWeek: chapter ? Math.floor((Date.parse(today) - Date.parse(weekStart(chapter.start))) / (7 * 86_400_000)) + 1 : null,
    profile,
    suggested,
    ritme: effectiveRitme(ritmeType, profile.ritme, chapterWithMarks(chapter, ritmeType, snap.day?.marks), {
      shift: snap.day?.jagaShift ?? null,
      date: today,
    }),
    /** Hari pertama yang punya data (untuk tahu apakah "kemarin" sudah termasuk masa pakai). */
    firstDate,
    /** Hari kemarin (untuk memasangkan jam tidur dengan jam bangun pagi ini). */
    yesterday: recentDays.find((d) => d.date === addDays(today, -1)) ?? null,
    /** Bahan jadwal terpadu hari ini (ritme + tentir + agenda + latihan + tidur); jam sekarang ditambahkan komponen. */
    scheduleInput: scheduleData.input,
    pulang: workEndTime(effectiveRitme('stase', profile.ritme, chapter)),
    sleep: { total, next: napToNextTier(total, rules) },
    totalXp,
    level,
    tokens: tokensLeft(level.level, claimCount),
    pendingProposals,
    agenda: sortEvents(agenda),
    streak,
    mutabaah,
    week: week.map((date) => ({ date, type: weekTypes.get(date) ?? null })),
    tentir: {
      sessions: tentir.sort((a, b) => a.date.localeCompare(b.date) || (a.start ?? '').localeCompare(b.start ?? '')),
      hours: tentir.reduce((s, t) => s + t.hours, 0),
      today: tentir.some((t) => t.date === today),
      capacity: profile.tentirCapacity,
    },
    money: { income, expense, budget, debtLeft, debtInitial, hasDebt: debts.length > 0, bridge, tentirIncome },
    mainQuests: mainQuests.slice(0, 3),
    priorities: (lastReview?.priorities ?? []).filter((p) => p.trim()),
    monthPriorities: (lastMonthReview?.priorities ?? []).filter((p) => p.trim()),
    meals,
    proteinTarget: proteinTarget(nutrition),
    insightBase,
    energy,
    /** Malam berturut-turut dengan suasana hati "berat". */
    moodRun: lowMoodRun(recentDays, today),
    autoLogs: autoLogs.map((p) => ({ id: p.id, summary: p.summary, result: p.result ?? '' })),
  }
}

export type BerandaData = Awaited<ReturnType<typeof loadBeranda>>

export function useBeranda(today: ISODate): BerandaData | undefined {
  return useLiveQuery(() => loadBeranda(today), [today])
}
