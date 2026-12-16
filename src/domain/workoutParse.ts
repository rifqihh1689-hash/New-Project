/**
 * Mengurai catatan latihan beban yang ditempel (tanpa API, deterministik) dan mencocokkan nama gerakan.
 *
 * Contoh: "lying leg curl 54 kg 8 reps 2 set. leg extension 68 kg 8 reps 2 set. leg raises 8 reps body weight 3 set"
 *  - dipisah per baris, titik, koma, atau titik koma (titik/koma di antara angka = desimal, tidak memisah);
 *  - bagian tanpa nama gerakan (mis. "8 reps" setelah koma) menempel ke gerakan sebelumnya;
 *  - kg (koma/titik desimal), reps, set (bawaan 1), "3x8" = 3 set × 8 rep, "body weight"/"bb" = 0 kg.
 */
import type { Exercise, Muscle } from '../types'
import { EXERCISE_CATALOG, MUSCLE_LABELS, type CatalogItem } from './exerciseCatalog'

export interface ParsedLine {
  /** Potongan asli, untuk ditampilkan bila perlu. */
  raw: string
  name: string
  /** null = belum ada angka beban (perlu diisi di pratinjau). */
  kg: number | null
  reps: number | null
  sets: number
  bodyweight: boolean
  perSide: boolean
  warmup: boolean
}

const NUM = String.raw`\d+(?:[.,]\d+)?`
const toNum = (s: string) => Number(s.replace(',', '.'))

const RE_KG = new RegExp(String.raw`(${NUM})\s*(?:kg|kgs|kilo)\b`, 'i')
const RE_REPS = /(\d+)\s*(?:reps?|repetisi|kali)\b/i
const RE_SETS = /(\d+)\s*(?:sets?|seri)\b/i
const RE_SETSXREPS = /\b(\d+)\s*[x×]\s*(\d+)\b/i
const RE_X_SETS = /[x×]\s*(\d+)\s*(?:sets?|seri)\b/i
const RE_BW = /\b(?:body\s*weight|bodyweight|bw|bb|berat\s*badan)\b/i
const RE_WARMUP = /\b(?:warm\s*-?\s*up|pemanasan)\b/i
const RE_SIDE = /\b(?:single|per\s*sisi|per\s*side|each\s*(?:side|leg|arm)|unilateral|one[- ](?:arm|leg)|satu\s*kaki)\b/i

/** Pisah catatan jadi potongan: baris, titik koma, serta titik/koma yang bukan desimal. */
function splitSegments(text: string): string[] {
  return (
    text
      // Titik/koma memisah kecuali di antara dua angka (desimal: 54,5 / 52.5).
      .split(/[\n\r;]+|(?<!\d)[.,]|[.,](?!\d)/)
      .map((s) => s.trim())
      .filter(Boolean)
  )
}

/** Potongan hanya berisi angka/satuan tanpa nama gerakan (mis. "8 reps", "x 3 set", "body weight"). */
function hasName(segment: string): boolean {
  const lead = segment.match(/^[^\d]*/)?.[0] ?? ''
  const words = lead
    .replace(RE_BW, ' ')
    .replace(/\b(?:x|kg|reps?|sets?|set|dan|lalu|terus)\b/gi, ' ')
    .match(/[a-z]{2,}/gi)
  return !!words?.length
}

const stripUnits = (s: string) =>
  s
    .replace(new RegExp(NUM + String.raw`\s*(?:kg|kgs|kilo|reps?|repetisi|kali|sets?|seri)\b`, 'gi'), ' ')
    .replace(RE_SETSXREPS, ' ')
    .replace(RE_BW, ' ')
    .replace(RE_WARMUP, ' ')
    .replace(/\b[x×]\b/gi, ' ')
    .replace(/\d+(?:[.,]\d+)?/g, ' ')

const cleanName = (s: string) =>
  stripUnits(s)
    .replace(/[:\-–—@()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

export function parseWorkoutText(text: string): ParsedLine[] {
  // Gabungkan potongan tanpa nama ke potongan sebelumnya.
  const merged: string[] = []
  for (const seg of splitSegments(text)) {
    if (merged.length && !hasName(seg)) merged[merged.length - 1] += ` ${seg}`
    else merged.push(seg)
  }
  const out: ParsedLine[] = []
  for (const raw of merged) {
    const name = cleanName(raw)
    if (!name) continue
    const bodyweight = RE_BW.test(raw)
    const kgM = raw.match(RE_KG)
    let reps = raw.match(RE_REPS)?.[1]
    let sets = raw.match(RE_X_SETS)?.[1] ?? raw.match(RE_SETS)?.[1]
    // "3x8" = 3 set × 8 rep, bila rep/set belum disebut dengan kata.
    const sx = raw.match(RE_SETSXREPS)
    if (sx && !reps && !sets) {
      sets = sx[1]
      reps = sx[2]
    } else if (sx && !sets && reps === undefined) {
      reps = sx[2]
    }
    out.push({
      raw,
      name,
      kg: bodyweight ? 0 : kgM ? toNum(kgM[1]) : null,
      reps: reps ? Number(reps) : null,
      sets: Math.min(20, Math.max(1, Number(sets) || 1)),
      bodyweight,
      perSide: RE_SIDE.test(raw),
      warmup: RE_WARMUP.test(raw),
    })
  }
  return out
}

// ---------- Mencocokkan nama gerakan ----------

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

/** Singular sederhana: "raises" → "raise", "curls" → "curl" (bukan "press"). */
const singular = (w: string) => (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w)
const key = (s: string) => norm(s).split(' ').map(singular).join(' ')

/** Alias umum (nama gym, bahasa Indonesia) → nama gerakan di pustaka/bawaan. Kunci sudah dinormalkan lewat `key`. */
const RAW_ALIASES: Record<string, string> = {
  'lying leg curl': 'Leg curl',
  'seated leg curl': 'Leg curl',
  'hamstring curl': 'Leg curl',
  'leg curl': 'Leg curl',
  'leg extension': 'Leg extension',
  'knee extension': 'Leg extension',
  'quad extension': 'Leg extension',
  'leg press': 'Leg press',
  'single leg press': 'Leg press',
  'one leg press': 'Leg press',
  'calf raise': 'Calf raise',
  'standing calf raise': 'Calf raise',
  'seated calf raise': 'Calf raise',
  'calf press': 'Calf raise',
  betis: 'Calf raise',
  'leg raise': 'Hanging leg raise (beban)',
  'hanging leg raise': 'Hanging leg raise (beban)',
  'captain chair leg raise': 'Hanging leg raise (beban)',
  'knee raise': 'Hanging leg raise (beban)',
  'hip thrust': 'Hip thrust',
  'barbell hip thrust': 'Hip thrust',
  rdl: 'Romanian deadlift',
  'romanian deadlift': 'Romanian deadlift',
  'stiff leg deadlift': 'Romanian deadlift',
  'bulgarian split squat': 'Bulgarian split squat',
  'split squat': 'Bulgarian split squat',
  lunge: 'Walking lunge',
  'walking lunge': 'Walking lunge',
  squat: 'Squat',
  'back squat': 'Squat',
  'barbell squat': 'Squat',
  deadlift: 'Deadlift',
  'conventional deadlift': 'Deadlift',
  'bench press': 'Bench press',
  bench: 'Bench press',
  'flat bench press': 'Bench press',
  'barbell bench press': 'Bench press',
  'incline bench': 'Incline bench press',
  'incline press': 'Incline bench press',
  'incline bench press': 'Incline bench press',
  'dumbbell press': 'Dumbbell bench press',
  'db bench press': 'Dumbbell bench press',
  'overhead press': 'Overhead press',
  ohp: 'Overhead press',
  'shoulder press': 'Overhead press',
  'military press': 'Overhead press',
  'barbell row': 'Barbell row',
  'bent over row': 'Barbell row',
  'pull up': 'Pull-up / lat pulldown',
  pullup: 'Pull-up / lat pulldown',
  'lat pulldown': 'Pull-up / lat pulldown',
  pulldown: 'Pull-up / lat pulldown',
  'cable row': 'Seated cable row',
  'seated row': 'Seated cable row',
  'seated cable row': 'Seated cable row',
  'tricep pushdown': 'Triceps pushdown',
  'triceps pushdown': 'Triceps pushdown',
  'tricep extension': 'Overhead triceps extension',
  'overhead tricep extension': 'Overhead triceps extension',
  'bicep curl': 'Barbell curl',
  'biceps curl': 'Barbell curl',
  'barbell curl': 'Barbell curl',
  'hammer curl': 'Hammer curl',
  'lateral raise': 'Lateral raise',
  'side raise': 'Lateral raise',
  'face pull': 'Face pull',
  'rear delt fly': 'Rear delt fly',
  fly: 'Cable / dumbbell fly',
  'chest fly': 'Cable / dumbbell fly',
  'cable fly': 'Cable / dumbbell fly',
  'cable crunch': 'Cable crunch',
}

const ALIASES: Record<string, string> = Object.fromEntries(Object.entries(RAW_ALIASES).map(([k, v]) => [key(k), v]))

/** Alias yang menyiratkan latihan satu sisi. */
const PER_SIDE_ALIASES = new Set(['single leg press', 'one leg press', 'bulgarian split squat', 'split squat'].map(key))

function dice(a: string, b: string): number {
  const grams = (s: string) => {
    const t = ` ${s} `
    const g = new Map<string, number>()
    for (let i = 0; i < t.length - 1; i++) g.set(t.slice(i, i + 2), (g.get(t.slice(i, i + 2)) ?? 0) + 1)
    return g
  }
  if (!a || !b) return 0
  const ga = grams(a)
  const gb = grams(b)
  let hit = 0
  for (const [k, n] of ga) hit += Math.min(n, gb.get(k) ?? 0)
  return (2 * hit) / (a.length + b.length)
}

export type MatchKind = 'exact' | 'alias' | 'fuzzy' | 'katalog' | 'none'

export interface ExerciseMatch {
  kind: MatchKind
  /** Gerakan milik pengguna yang cocok (exact/alias/fuzzy). */
  exercise: Exercise | null
  /** Item katalog bila namanya dikenal tapi belum ada di daftar gerakan pengguna. */
  catalog: CatalogItem | null
  /** Nama bawaan untuk gerakan baru (nama katalog, atau yang diketik). */
  suggestedName: string
  suggestedMuscle: Muscle
  /** Alias menyiratkan satu sisi (mis. single leg press). */
  perSide: boolean
  /** 0–1, untuk fuzzy. */
  score: number
}

const FUZZY_OK = 0.72

const MUSCLE_HINTS: [RegExp, Muscle][] = [
  [/leg|squat|calf|lunge|glute|hip|hamstring|quad|deadlift|betis|kaki/i, 'kaki'],
  [/crunch|plank|abs|core|sit.?up|raise.*leg|perut/i, 'inti'],
  [/bicep|curl(?!.*leg)|biceps/i, 'bisep'],
  [/tricep|pushdown|dip|skull/i, 'trisep'],
  [/shoulder|lateral|delt|ohp|overhead|face pull|bahu/i, 'bahu'],
  [/row|pull|lat|chin|punggung|back/i, 'punggung'],
  [/bench|chest|fly|push.?up|press|dada/i, 'dada'],
]

/** Tebakan otot dari nama (pengguna tetap bisa mengganti di pratinjau). */
export function guessMuscle(name: string): Muscle {
  return MUSCLE_HINTS.find(([re]) => re.test(name))?.[1] ?? 'dada'
}

export const muscleOptions = (Object.keys(MUSCLE_LABELS) as Muscle[]).map((m) => ({ value: m, label: MUSCLE_LABELS[m] }))

const nameKey = (e: Pick<Exercise, 'name'>) => key(e.name)

/** Cocokkan nama dari catatan ke gerakan pengguna: persis → alias → mirip (fuzzy) → katalog → baru. */
export function matchExercise(rawName: string, exercises: Exercise[]): ExerciseMatch {
  const k = key(rawName)
  const active = exercises.filter((e) => !e.archived)
  const pool = active.length ? active : exercises
  const byName = (name: string) => pool.find((e) => nameKey(e) === key(name))
  const catalogOf = (name: string) => EXERCISE_CATALOG.find((c) => key(c.name) === key(name)) ?? null
  const base = (over: Partial<ExerciseMatch>): ExerciseMatch => ({
    kind: 'none',
    exercise: null,
    catalog: null,
    suggestedName: rawName.trim(),
    suggestedMuscle: guessMuscle(rawName),
    perSide: false,
    score: 0,
    ...over,
  })

  const exact = byName(rawName)
  if (exact) return base({ kind: 'exact', exercise: exact, suggestedName: exact.name, score: 1 })

  const aliasTarget = ALIASES[k]
  const perSide = PER_SIDE_ALIASES.has(k)
  if (aliasTarget) {
    const ex = byName(aliasTarget)
    if (ex) return base({ kind: 'alias', exercise: ex, suggestedName: ex.name, perSide, score: 1 })
    const cat = catalogOf(aliasTarget)
    if (cat) return base({ kind: 'katalog', catalog: cat, suggestedName: cat.name, suggestedMuscle: cat.muscle, perSide, score: 1 })
  }

  let best: { ex: Exercise; score: number } | null = null
  for (const e of pool) {
    const s = dice(k, nameKey(e))
    if (!best || s > best.score) best = { ex: e, score: s }
  }
  if (best && best.score >= FUZZY_OK)
    return base({ kind: 'fuzzy', exercise: best.ex, suggestedName: best.ex.name, perSide, score: best.score })

  const cat = EXERCISE_CATALOG.map((c) => ({ c, s: dice(k, key(c.name)) })).sort((a, b) => b.s - a.s)[0]
  if (cat && cat.s >= FUZZY_OK)
    return base({ kind: 'katalog', catalog: cat.c, suggestedName: cat.c.name, suggestedMuscle: cat.c.muscle, perSide, score: cat.s })
  return base({ perSide, score: best?.score ?? 0 })
}
