import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ToastProvider } from '../../components/Toast'
import { db } from '../../db/db'
import { loadExercises, saveSplit } from '../../db/training'
import { resetDatabase } from '../../test/db-utils'
import type { StrengthEntry, Workout } from '../../types'
import { LatihanPage } from './LatihanPage'

const wk = (date: string, day: string, entries: StrengthEntry[], id = `wk_${date}`): Workout => ({
  id,
  date,
  kind: 'beban',
  day,
  entries,
  run: null,
  note: '',
  createdAt: Date.parse(date),
  updatedAt: 1,
})
const en = (exerciseId: string): StrengthEntry => ({ exerciseId, sets: [{ kg: 50, reps: 8 }] })

const mount = () =>
  render(
    <ToastProvider>
      <LatihanPage />
    </ToastProvider>,
  )

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-16T10:00:00+07:00'))
  await resetDatabase()
})
afterEach(() => vi.useRealTimers())

describe('Riwayat ringkas', () => {
  const seed = () =>
    db.workouts.bulkPut([
      wk('2026-12-01', 'Atas', [en('#ex:bench'), en('#ex:pulldown')]),
      wk('2026-12-03', 'Bawah', [en('#ex:squat')]),
      wk('2026-12-05', 'Atas', [en('#ex:bench'), en('#ex:ohp'), en('#ex:row')]),
      wk('2026-12-07', 'Bawah', [en('#ex:squat'), en('#ex:deadlift')]),
      wk('2026-12-09', 'Atas', [en('#ex:bench')]),
    ])

  it('menampilkan 3 sesi terbaru, satu baris ringkas tiap sesi; rincian terbuka saat diketuk', async () => {
    await seed()
    mount()
    expect(await screen.findByText('Atas · 1 gerakan')).toBeTruthy()
    expect(screen.getByText('Bawah · 2 gerakan')).toBeTruthy()
    expect(screen.getByText('Atas · 3 gerakan')).toBeTruthy()
    // Sesi ke-4 dan ke-5 belum tampil.
    expect(screen.queryByText('Bawah · 1 gerakan')).toBeNull()
    expect(screen.queryByText('Bench press 50×8')).toBeNull()
    const open = screen.getByRole('button', { name: /5 Des Atas, buka rincian/ })
    expect(open.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(open)
    expect(open.getAttribute('aria-expanded')).toBe('true')
    expect(screen.getByText('Overhead press 50×8')).toBeTruthy()
    expect(screen.getByText('Barbell row 50×8')).toBeTruthy()
    fireEvent.click(open)
    expect(screen.queryByText('Overhead press 50×8')).toBeNull()
  })

  it('"Lihat semua" menampilkan sisanya dan bisa dilipat lagi', async () => {
    await seed()
    mount()
    fireEvent.click(await screen.findByRole('button', { name: 'Lihat semua (5)' }))
    expect(screen.getByText('Bawah · 1 gerakan')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Lebih sedikit' }))
    expect(screen.queryByText('Bawah · 1 gerakan')).toBeNull()
  })
})

describe('Setelan latihan: program yang benar', () => {
  const settings = async () => {
    const card = (await screen.findByRole('heading', { name: 'Setelan latihan' })).closest('section') as HTMLElement
    return card
  }

  it('gerakan terlipat per hari program dan hanya yang sesuai program yang muncul', async () => {
    await saveSplit('atas-bawah')
    await db.workouts.bulkPut([
      wk('2026-12-07', 'Atas', [en('#ex:pulldown'), en('#ex:bench')]),
      wk('2026-12-10', 'Bawah', [en('#ex:squat')]),
    ])
    mount()
    const card = await settings()
    // Belum diatur: tawarkan susunan dari riwayat; daftar masih terlipat.
    expect(within(card).getByText(/Program belum diatur/)).toBeTruthy()
    const atas = within(card).getByRole('button', { name: /^Atas/ })
    expect(atas.getAttribute('aria-expanded')).toBe('false')
    expect(within(card).queryByText('Barbell row')).toBeNull()

    fireEvent.click(within(card).getByRole('button', { name: 'Susun dari riwayat' }))
    await waitFor(() => expect(within(card).queryByText(/Program belum diatur/)).toBeNull())
    expect(within(card).getByRole('button', { name: /^Atas.*2 gerakan/ })).toBeTruthy()
    expect(within(card).getByRole('button', { name: /^Bawah.*1 gerakan/ })).toBeTruthy()
    // Gerakan yang tidak ada di sesi mana pun pindah ke "Gerakan lain" (barbell row, deadlift, overhead press).
    const lain = within(card).getByRole('button', { name: /^Gerakan lain/ })
    expect(lain.textContent).toContain('3 gerakan')
    fireEvent.click(atas)
    expect(within(card).getByText('Pull-up / lat pulldown')).toBeTruthy()
    expect(within(card).queryByText('Barbell row')).toBeNull()
    fireEvent.click(lain)
    expect(within(card).getByText('Barbell row')).toBeTruthy()

    // Tersimpan per jenis program; jenis lain tidak tersentuh.
    const rows = await loadExercises()
    expect(rows.find((e) => e.id === '#ex:pulldown')?.program).toEqual({ 'atas-bawah': ['Atas'] })
    expect(rows.find((e) => e.id === '#ex:row')?.program).toEqual({ 'atas-bawah': [] })
  })

  it('Urungkan mengembalikan program ke tebakan dari otot', async () => {
    await saveSplit('atas-bawah')
    await db.workouts.put(wk('2026-12-07', 'Atas', [en('#ex:bench')]))
    mount()
    const card = await settings()
    fireEvent.click(within(card).getByRole('button', { name: 'Susun dari riwayat' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Urungkan' }))
    await waitFor(() => expect(within(card).getByText(/Program belum diatur/)).toBeTruthy())
    expect((await loadExercises()).every((e) => !e.program)).toBe(true)
    expect(await db.exercises.count()).toBe(0)
  })

  it('editor gerakan memilih hari program dan menyimpannya', async () => {
    await saveSplit('atas-bawah')
    mount()
    const card = await settings()
    fireEvent.click(within(card).getByRole('button', { name: /^Atas/ }))
    fireEvent.click(within(card).getByText('Overhead press'))
    const group = await screen.findByRole('group', { name: 'Hari program' })
    const atas = within(group).getByRole('button', { name: 'Atas' })
    const bawah = within(group).getByRole('button', { name: 'Bawah' })
    expect(atas.getAttribute('aria-pressed')).toBe('true')
    expect(bawah.getAttribute('aria-pressed')).toBe('false')
    fireEvent.click(atas)
    expect(screen.getByText(/Tidak dipakai di program ini/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Simpan' }))
    await waitFor(async () => {
      expect((await loadExercises()).find((e) => e.id === '#ex:ohp')?.program).toEqual({ 'atas-bawah': [] })
    })
  })
})
