/** Rekap sesi beban: pratinjau hasil tempel catatan → entri sesi (murni, tanpa database). */
import { createId } from '../lib/id'
import type { Exercise, Feel, Muscle, StrengthEntry, StrengthSet, TrainingSplit } from '../types'
import { groupOf } from './exerciseCatalog'
import { isWork, type ExerciseSession, type Prescription } from './training'
import { matchExercise, type MatchKind, type ParsedLine } from './workoutParse'

export const NEW_EXERCISE = '__new'

export interface PreviewRow {
  /** exerciseId, atau NEW_EXERCISE = buat gerakan baru. */
  choice: string
  newName: string
  newMuscle: Muscle
  /** Teks supaya "54,5" bisa diketik; kosong = belum diisi. */
  kg: string
  reps: string
  sets: string
  perSide: boolean
  warmup: boolean
  /** Dibuang dari pratinjau (tidak disimpan). */
  skip: boolean
  matchKind: MatchKind
  /** Teks asli dari catatan. */
  raw: string
}

const kgText = (n: number | null) => (n == null ? '' : String(n).replace('.', ','))

export function previewFromParsed(parsed: ParsedLine[], exercises: Exercise[]): PreviewRow[] {
  return parsed.map((p) => {
    const m = matchExercise(p.name, exercises)
    return {
      choice: m.exercise ? m.exercise.id : NEW_EXERCISE,
      newName: m.suggestedName,
      newMuscle: m.suggestedMuscle,
      kg: kgText(p.kg),
      reps: p.reps == null ? '' : String(p.reps),
      sets: String(p.sets),
      perSide: p.perSide || m.perSide,
      warmup: p.warmup,
      skip: false,
      matchKind: m.exercise ? m.kind : m.kind === 'katalog' ? 'katalog' : 'none',
      raw: p.raw,
    }
  })
}

const num = (s: string) => Number(s.replace(',', '.'))

/** Baris siap simpan: ada gerakan (atau nama baru), rep > 0, kg terisi (0 = body weight), set ≥ 1. */
export function rowProblem(r: PreviewRow): string | null {
  if (r.choice === NEW_EXERCISE && !r.newName.trim()) return 'nama gerakan kosong'
  if (!(num(r.reps) > 0)) return 'rep belum diisi'
  if (r.kg.trim() === '' || !(num(r.kg) >= 0)) return 'beban belum diisi (0 = body weight)'
  if (!(Math.round(num(r.sets)) >= 1)) return 'jumlah set kosong'
  return null
}

export interface BuiltRecap {
  entries: StrengthEntry[]
  /** Gerakan baru yang perlu dibuat sebelum sesi disimpan. */
  created: Exercise[]
}

/** Susun entri sesi dari pratinjau; baris dengan gerakan yang sama digabung (set berurutan). */
export function buildRecap(
  rows: PreviewRow[],
  exercises: Exercise[],
  now = Date.now(),
  /** Program sudah diatur: gerakan baru langsung masuk hari sesi ini. */
  assign?: { split: TrainingSplit; day: string },
): BuiltRecap {
  const created = new Map<string, Exercise>()
  const entries = new Map<string, StrengthEntry>()
  let order = Math.max(0, ...exercises.map((e) => e.order))
  for (const r of rows) {
    if (r.skip || rowProblem(r)) continue
    let id = r.choice
    if (id === NEW_EXERCISE) {
      const name = r.newName.trim()
      const same = [...created.values()].find((e) => e.name.toLowerCase() === name.toLowerCase())
      const existing = exercises.find((e) => e.name.toLowerCase() === name.toLowerCase())
      const ex = same ??
        existing ?? {
          id: createId('exr'),
          name,
          group: groupOf(r.newMuscle),
          muscle: r.newMuscle,
          repMin: 8,
          repMax: 12,
          sets: Math.max(1, Math.round(num(r.sets))),
          increment: r.newMuscle === 'kaki' ? 5 : r.newMuscle === 'dada' || r.newMuscle === 'punggung' ? 2.5 : 1.25,
          archived: false,
          order: ++order,
          createdAt: now,
          updatedAt: now,
          ...(assign ? { program: { [assign.split]: [assign.day] } } : {}),
        }
      if (!same && !existing) created.set(ex.id, ex)
      id = ex.id
    }
    const sets = Array.from({ length: Math.round(num(r.sets)) }, () => ({ kg: num(r.kg), reps: Math.round(num(r.reps)) }))
    const prev = entries.get(id)
    entries.set(id, {
      exerciseId: id,
      sets: [...(prev?.sets ?? []), ...sets],
      ...(prev?.perSide || r.perSide ? { perSide: true } : {}),
    })
  }
  return { entries: [...entries.values()], created: [...created.values()] }
}

// ---------- Rekap manual: set dari resep, "sama seperti terakhir", RIR ----------

/** Satu set di formulir: `done` = benar-benar dikerjakan (hanya set tercentang yang disimpan). */
export interface SetRow {
  kg: number
  reps: number
  done: boolean
  warmup: boolean
}

export type Rir = 0 | 1 | 2 | 3

/** RIR set terakhir → rasa yang dibaca mesin progresi: 0–1 = berat, 2 = pas, 3+ = ringan. */
export const feelFromRir = (rir: Rir): Feel => (rir <= 1 ? 'berat' : rir === 2 ? 'pas' : 'ringan')

/**
 * Set dari resep. Beban dari resep; jumlah set dari resep; rep = rep sesi lalu di beban yang sama
 * (+1 bila aksi "tambah-rep"), terbatas ke rentang rep gerakan; beban naik/baru → mulai dari rep bawah.
 */
export function plannedSets(plan: Prescription, last?: ExerciseSession): SetRow[] {
  if (plan.kg == null || plan.sets <= 0) return []
  const prior = last ? last.entry.sets.filter(isWork) : []
  const sameLoad = prior.length > 0 && last!.workKg === plan.kg
  return Array.from({ length: plan.sets }, (_, i) => {
    let reps = plan.repMin
    if (sameLoad) {
      const was = prior[Math.min(i, prior.length - 1)].reps
      reps = Math.min(plan.repMax, Math.max(plan.repMin, was + (plan.action === 'tambah-rep' && was < plan.repMax ? 1 : 0)))
    }
    return { kg: plan.kg!, reps, done: true, warmup: false }
  })
}

/** "Sama seperti terakhir": semua set sesi terakhir (termasuk pemanasan), semuanya tercentang. */
export function lastSets(last?: ExerciseSession): SetRow[] {
  return last ? last.entry.sets.map((s) => ({ kg: s.kg, reps: s.reps, done: true, warmup: !!s.warmup })) : []
}

export const sameSets = (a: SetRow[], b: SetRow[]) =>
  a.length === b.length && a.every((s, i) => s.kg === b[i].kg && s.reps === b[i].reps && s.done === b[i].done && s.warmup === b[i].warmup)

/** Hanya set tercentang dengan rep > 0 yang disimpan; urutan dipertahankan. */
export function setsToSave(rows: SetRow[]): StrengthSet[] {
  return rows
    .filter((s) => s.done && s.reps > 0 && s.kg >= 0)
    .map((s) => ({ kg: s.kg, reps: s.reps, ...(s.warmup ? { warmup: true } : {}) }))
}

/** Set baru meneruskan beban & rep set sebelumnya (input cepat). */
export function nextSet(prev?: SetRow): SetRow {
  return { kg: prev?.kg ?? 0, reps: prev?.reps ?? 0, done: false, warmup: false }
}

/** Ubah beban satu set; set sesudahnya yang masih sama dengan beban lama ikut berubah (beban terbawa). */
export function carryKg(rows: SetRow[], index: number, kg: number): SetRow[] {
  const old = rows[index].kg
  return rows.map((s, i) => (i === index ? { ...s, kg, done: true } : i > index && s.kg === old && !s.done ? { ...s, kg } : s))
}

export const STEP_KG = 2.5
export const stepKg = (kg: number, dir: 1 | -1) => Math.max(0, Math.round((kg + dir * STEP_KG) * 100) / 100)
