import { describe, expect, it } from 'vitest'
import { DEFAULT_EXERCISES } from '../db/defaults'
import type { Exercise } from '../types'
import { guessMuscle, matchExercise, parseWorkoutText } from './workoutParse'

const SAMPLE =
  'lying leg curl 54 kg 8 reps 2 set. leg extension 68 kg 8 reps 2 set. single leg press 54 kg 8 reps. calf raises 82 kg 8 reps x 3 set. leg raises 8 reps body weight 3 set'

const ex = (id: string, name: string, muscle: Exercise['muscle'] = 'kaki'): Exercise => ({
  id,
  name,
  group: muscle === 'kaki' ? 'lower' : 'upper',
  muscle,
  repMin: 8,
  repMax: 12,
  sets: 3,
  increment: 2.5,
  archived: false,
  order: 1,
  createdAt: 0,
  updatedAt: 0,
})
// Daftar gerakan seperti di data nyata: bawaan + yang ditambah dari katalog.
const MINE = [
  ...DEFAULT_EXERCISES,
  ex('exr_curl', 'Leg curl'),
  ex('exr_ext', 'Leg extension'),
  ex('exr_press', 'Leg press'),
  ex('exr_calf', 'Calf raise'),
  ex('exr_lr', 'Hanging leg raise (beban)', 'inti'),
]

describe('parseWorkoutText', () => {
  it('contoh pengguna: 5 gerakan dengan kg, rep, set, body weight', () => {
    const rows = parseWorkoutText(SAMPLE)
    expect(rows.map((r) => [r.name, r.kg, r.reps, r.sets, r.bodyweight, r.perSide])).toEqual([
      ['lying leg curl', 54, 8, 2, false, false],
      ['leg extension', 68, 8, 2, false, false],
      ['single leg press', 54, 8, 1, false, true],
      ['calf raises', 82, 8, 3, false, false],
      ['leg raises', 0, 8, 3, true, false],
    ])
  })

  it('pemisah baris/koma, desimal koma & titik, kata hubung koma yang menempel', () => {
    const rows = parseWorkoutText('bench press 52,5 kg 8 reps 3 set\nlat pulldown 47.5kg, 10 reps, 2 set; face pull 15 kg 12 reps')
    expect(rows.map((r) => [r.name, r.kg, r.reps, r.sets])).toEqual([
      ['bench press', 52.5, 8, 3],
      ['lat pulldown', 47.5, 10, 2],
      ['face pull', 15, 12, 1],
    ])
  })

  it('bb dan 3x8; tanpa angka beban → kg null; pemanasan', () => {
    const rows = parseWorkoutText('pull up bb 8 reps 3 set, squat 3x8 60 kg, leg curl warm up 20 kg 12 reps, plank')
    expect(rows[0]).toMatchObject({ name: 'pull up', kg: 0, reps: 8, sets: 3, bodyweight: true })
    expect(rows[1]).toMatchObject({ name: 'squat', kg: 60, reps: 8, sets: 3 })
    expect(rows[2]).toMatchObject({ warmup: true, kg: 20, reps: 12 })
    expect(rows[3]).toMatchObject({ name: 'plank', kg: null, reps: null, sets: 1 })
  })

  it('teks kosong / hanya angka → tidak ada baris', () => {
    expect(parseWorkoutText('  ')).toEqual([])
    expect(parseWorkoutText('54 kg 8 reps')).toEqual([])
  })
})

describe('matchExercise', () => {
  it('alias: nama gym → gerakan milik pengguna; single leg press = leg press per sisi', () => {
    const m = (n: string) => matchExercise(n, MINE)
    expect(m('lying leg curl')).toMatchObject({ kind: 'alias', exercise: { id: 'exr_curl' } })
    expect(m('leg extension')).toMatchObject({ kind: 'exact', exercise: { id: 'exr_ext' } })
    expect(m('single leg press')).toMatchObject({ kind: 'alias', exercise: { id: 'exr_press' }, perSide: true })
    expect(m('calf raises')).toMatchObject({ kind: 'exact', exercise: { id: 'exr_calf' } })
    expect(m('leg raises')).toMatchObject({ kind: 'alias', exercise: { id: 'exr_lr' } })
    expect(m('lat pulldown')).toMatchObject({ exercise: { id: '#ex:pulldown' } })
  })

  it('salah ketik → fuzzy; nama di katalog tapi belum ditambah → katalog; asing → none dengan tebakan otot', () => {
    expect(matchExercise('legg extenshion', MINE)).toMatchObject({ kind: 'fuzzy', exercise: { id: 'exr_ext' } })
    const noCurl = MINE.filter((e) => e.id !== 'exr_curl')
    expect(matchExercise('lying leg curl', noCurl)).toMatchObject({
      kind: 'katalog',
      exercise: null,
      suggestedName: 'Leg curl',
      suggestedMuscle: 'kaki',
    })
    const unknown = matchExercise('reverse nordic xyz', MINE)
    expect(unknown).toMatchObject({ kind: 'none', exercise: null, suggestedName: 'reverse nordic xyz' })
    expect(guessMuscle('cable crunch')).toBe('inti')
    expect(guessMuscle('preacher curl')).toBe('bisep')
  })
})
