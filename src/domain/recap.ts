/** Rekap sesi beban: pratinjau hasil tempel catatan → entri sesi (murni, tanpa database). */
import { createId } from '../lib/id'
import type { Exercise, Muscle, StrengthEntry } from '../types'
import { groupOf } from './exerciseCatalog'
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
export function buildRecap(rows: PreviewRow[], exercises: Exercise[], now = Date.now()): BuiltRecap {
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
