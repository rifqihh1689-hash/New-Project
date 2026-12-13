import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { ToastProvider } from '../../components/Toast'
import { saveCard } from '../../db/cards'
import { db } from '../../db/db'
import { resetDatabase } from '../../test/db-utils'
import { CardsTab } from './CardsTab'

beforeEach(resetDatabase)

const mount = () =>
  render(
    <ToastProvider>
      <CardsTab />
    </ToastProvider>,
  )

describe('mode Pilih kartu', () => {
  it('Pilih semua mencakup kartu yang tersembunyi; hapus dua ketukan lalu Urungkan memulihkan semuanya', async () => {
    for (let i = 0; i < 12; i++) await saveCard({ front: `Kartu ${i}`, back: 'x' }, '2026-12-09')
    mount()
    fireEvent.click(await screen.findByRole('button', { name: /Pilih$/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Pilih semua (12)' }))
    expect(screen.getByText('12 dipilih')).toBeTruthy()
    // 12 ≥ 10: ketukan pertama hanya meminta konfirmasi.
    fireEvent.click(screen.getByRole('button', { name: 'Hapus (12)' }))
    expect(await db.flashcards.count()).toBe(12)
    fireEvent.click(screen.getByRole('button', { name: 'Yakin hapus 12?' }))
    await waitFor(async () => expect(await db.flashcards.count()).toBe(0))
    fireEvent.click(await screen.findByRole('button', { name: 'Urungkan' }))
    await waitFor(async () => expect(await db.flashcards.count()).toBe(12))
  })

  it('beberapa kartu saja: satu ketukan menghapus yang dicentang', async () => {
    for (let i = 0; i < 3; i++) await saveCard({ front: `Kartu ${i}`, back: 'x' }, '2026-12-09')
    mount()
    fireEvent.click(await screen.findByRole('button', { name: /Pilih$/ }))
    fireEvent.click(screen.getByText('Kartu 0'))
    fireEvent.click(screen.getByText('Kartu 2'))
    fireEvent.click(screen.getByRole('button', { name: 'Hapus (2)' }))
    await waitFor(async () => expect((await db.flashcards.toArray()).map((c) => c.front)).toEqual(['Kartu 1']))
  })
})
