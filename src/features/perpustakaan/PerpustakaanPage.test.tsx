import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { ToastProvider } from '../../components/Toast'
import { addBooks } from '../../db/library'
import { db } from '../../db/db'
import { resetDatabase } from '../../test/db-utils'
import { PerpustakaanPage } from './PerpustakaanPage'

beforeEach(resetDatabase)

const mount = () =>
  render(
    <ToastProvider>
      <PerpustakaanPage />
    </ToastProvider>,
  )

const seed = () =>
  addBooks([
    {
      title: 'Apley Orthopaedics',
      type: 'buku ajar',
      system: 'Muskuloskeletal',
      rotation: 'Ortopedi',
      link: 'https://drive.google.com/file/d/a/view',
    },
    { title: 'Atlas EKG', type: 'atlas', system: 'Kardiovaskular', link: 'https://drive.google.com/file/d/b/view' },
    { title: 'Catatan Bedah', type: 'catatan', rotation: 'Bedah', link: 'https://drive.google.com/file/d/c/view' },
  ])

describe('Perpustakaan', () => {
  it('menampilkan buku per sistem, mencari, dan tiap judul membuka tautan Drive di tab baru', async () => {
    await seed()
    mount()
    expect(await screen.findByText('Apley Orthopaedics')).toBeTruthy()
    expect(screen.getAllByText('Tanpa sistem').length).toBeGreaterThan(0)
    const link = screen.getByRole('link', { name: /Buka Apley Orthopaedics/ })
    expect(link.getAttribute('href')).toBe('https://drive.google.com/file/d/a/view')
    expect(link.getAttribute('target')).toBe('_blank')
    expect(link.getAttribute('rel')).toContain('noopener')
    fireEvent.change(screen.getByLabelText('Cari buku'), { target: { value: 'ekg' } })
    expect(screen.queryByText('Apley Orthopaedics')).toBeNull()
    expect(screen.getByText('Atlas EKG')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Cari buku'), { target: { value: '' } })
    fireEvent.change(screen.getByLabelText('Saring stase'), { target: { value: 'Bedah' } })
    expect(screen.getByText('Catatan Bedah')).toBeTruthy()
    expect(screen.queryByText('Atlas EKG')).toBeNull()
  })

  it('hapus banyak lewat Pilih lalu Urungkan', async () => {
    await seed()
    mount()
    fireEvent.click(await screen.findByRole('button', { name: /Pilih$/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Pilih semua (3)' }))
    fireEvent.click(screen.getByRole('button', { name: 'Hapus (3)' }))
    await waitFor(async () => expect(await db.books.count()).toBe(0))
    fireEvent.click(await screen.findByRole('button', { name: 'Urungkan' }))
    await waitFor(async () => expect(await db.books.count()).toBe(3))
  })
})
