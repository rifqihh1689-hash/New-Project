import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { ToastProvider } from '../../components/Toast'
import { db } from '../../db/db'
import { DEFAULT_EXERCISES } from '../../db/defaults'
import { resetDatabase } from '../../test/db-utils'
import type { Exercise } from '../../types'
import { saveSplit } from '../../db/training'
import { StrengthForm } from './forms'
import { loadLatihan } from './data'

beforeEach(resetDatabase)

const SAMPLE =
  'lying leg curl 54 kg 8 reps 2 set. leg extension 68 kg 8 reps 2 set. single leg press 54 kg 8 reps. calf raises 82 kg 8 reps x 3 set. leg raises 8 reps body weight 3 set'

const mine = (id: string, name: string, muscle: Exercise['muscle']): Exercise => ({
  id,
  name,
  group: muscle === 'kaki' ? 'lower' : 'upper',
  muscle,
  repMin: 10,
  repMax: 15,
  sets: 3,
  increment: 2.5,
  archived: false,
  order: 20,
  createdAt: 0,
  updatedAt: 0,
})
const EXERCISES = [
  ...DEFAULT_EXERCISES,
  mine('exr_curl', 'Leg curl', 'kaki'),
  mine('exr_ext', 'Leg extension', 'kaki'),
  mine('exr_press', 'Leg press', 'kaki'),
  mine('exr_calf', 'Calf raise', 'kaki'),
  mine('exr_lr', 'Hanging leg raise (beban)', 'inti'),
]

async function mount() {
  await db.exercises.bulkPut(EXERCISES.filter((e) => e.id.startsWith('exr_')))
  await saveSplit('atas-bawah')
  const data = await loadLatihan('2026-12-16', 'Bawah')
  return render(
    <ToastProvider>
      <StrengthForm open onClose={() => {}} today="2026-12-16" data={data} />
    </ToastProvider>,
  )
}

describe('tempel catatan latihan', () => {
  it('contoh pengguna: pratinjau 5 gerakan yang cocok, lalu simpan jadi satu sesi', async () => {
    await mount()
    fireEvent.click(screen.getByRole('tab', { name: 'Tempel catatan' }))
    fireEvent.change(screen.getByLabelText('Catatan latihan'), { target: { value: SAMPLE } })
    const names = [1, 2, 3, 4, 5].map(
      (i) => (screen.getByLabelText(`Gerakan baris ${i}`) as HTMLSelectElement).selectedOptions[0].textContent,
    )
    expect(names).toEqual(['Leg curl', 'Leg extension', 'Leg press', 'Calf raise', 'Hanging leg raise (beban)'])
    expect((screen.getByLabelText('Beban kg baris 5') as HTMLInputElement).value).toBe('0')
    expect((screen.getByLabelText('Set baris 4') as HTMLInputElement).value).toBe('3')
    fireEvent.click(screen.getByRole('button', { name: /Simpan sesi \(5 gerakan\)/ }))
    await waitFor(async () => expect(await db.workouts.count()).toBe(1))
    const w = (await db.workouts.toArray())[0]
    expect(w).toMatchObject({ date: '2026-12-16', kind: 'beban', day: 'Bawah' })
    expect(w.entries.map((e) => [e.exerciseId, e.sets.length, e.sets[0].kg, e.sets[0].reps, !!e.perSide])).toEqual([
      ['exr_curl', 2, 54, 8, false],
      ['exr_ext', 2, 68, 8, false],
      ['exr_press', 1, 54, 8, true],
      ['exr_calf', 3, 82, 8, false],
      ['exr_lr', 3, 0, 8, false],
    ])
  })

  it('nama tak dikenal: ditawari gerakan baru dengan grup otot; ikut tersimpan dan dibatalkan saat Urungkan', async () => {
    await mount()
    fireEvent.click(screen.getByRole('tab', { name: 'Tempel catatan' }))
    fireEvent.change(screen.getByLabelText('Catatan latihan'), { target: { value: 'reverse nordic curl 20 kg 6 reps 2 set' } })
    expect((screen.getByLabelText('Gerakan baris 1') as HTMLSelectElement).value).toBe('__new')
    fireEvent.change(screen.getByLabelText('Grup otot baris 1'), { target: { value: 'kaki' } })
    fireEvent.click(screen.getByRole('button', { name: /Simpan sesi/ }))
    await waitFor(async () => expect(await db.workouts.count()).toBe(1))
    const created = (await db.exercises.toArray()).find((e) => e.name === 'reverse nordic curl')
    expect(created).toMatchObject({ muscle: 'kaki', group: 'lower' })
    fireEvent.click(await screen.findByRole('button', { name: 'Urungkan' }))
    await waitFor(async () => expect(await db.workouts.count()).toBe(0))
    expect((await db.exercises.toArray()).some((e) => e.name === 'reverse nordic curl')).toBe(false)
  })

  it('baris yang belum lengkap menahan tombol simpan sampai diisi', async () => {
    await mount()
    fireEvent.click(screen.getByRole('tab', { name: 'Tempel catatan' }))
    fireEvent.change(screen.getByLabelText('Catatan latihan'), { target: { value: 'leg curl 8 reps 2 set' } })
    expect((screen.getByRole('button', { name: /Simpan sesi/ }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.change(screen.getByLabelText('Beban kg baris 1'), { target: { value: '45' } })
    expect((screen.getByRole('button', { name: /Simpan sesi/ }) as HTMLButtonElement).disabled).toBe(false)
  })
})
