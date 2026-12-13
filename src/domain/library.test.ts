import { describe, expect, it } from 'vitest'
import type { Book } from '../types'
import { bookKey, driveLink, filterBooks, groupBooks, isDriveId, parseBookType, safeLink, sizeLabel } from './library'

const book = (title: string, extra: Partial<Book> = {}): Book => ({
  id: title,
  title,
  type: 'buku ajar',
  link: 'https://drive.google.com/file/d/abc/view',
  createdAt: 1,
  updatedAt: 1,
  ...extra,
})

describe('perpustakaan', () => {
  it('jenis dikenali dari teks bebas; tautan hanya https', () => {
    expect(parseBookType('Buku Ajar')).toBe('buku ajar')
    expect(parseBookType('buku_ajar')).toBe('buku ajar')
    expect(parseBookType('Atlas')).toBe('atlas')
    expect(parseBookType('novel')).toBeNull()
    expect(safeLink('https://drive.google.com/x')).toBe('https://drive.google.com/x')
    expect(safeLink('javascript:alert(1)')).toBeNull()
    expect(safeLink('http://drive.google.com/x')).toBeNull()
    expect(isDriveId('1AbCdEfGhIjKlMnOp')).toBe(true)
    expect(isDriveId('a b')).toBe(false)
    expect(driveLink('ID12345678901')).toBe('https://drive.google.com/file/d/ID12345678901/view')
  })

  it('kunci ganda: drive_id bila ada, jika tidak judul + jenis', () => {
    expect(bookKey(book('Apley', { driveId: 'X1' }))).toBe(bookKey(book('Judul lain', { driveId: 'X1' })))
    expect(bookKey(book('Apley  Orto!'))).toBe(bookKey(book('apley orto')))
    expect(bookKey(book('Apley'))).not.toBe(bookKey(book('Apley', { type: 'atlas' })))
  })

  it('cari semua kata + saring + kelompok', () => {
    const list = [
      book('Apley Orthopaedics', { system: 'Muskuloskeletal', rotation: 'Ortopedi' }),
      book('Atlas EKG', { system: 'Kardiovaskular', type: 'atlas' }),
      book('Catatan Bedah', { rotation: 'Bedah', type: 'catatan' }),
    ]
    const f = { query: '', system: '', rotation: '', type: '' }
    expect(filterBooks(list, { ...f, query: 'apley ortopedi' }).map((b) => b.title)).toEqual(['Apley Orthopaedics'])
    expect(filterBooks(list, { ...f, type: 'atlas' })).toHaveLength(1)
    expect(filterBooks(list, { ...f, system: '__kosong' }).map((b) => b.title)).toEqual(['Catatan Bedah'])
    expect(filterBooks(list, { ...f, rotation: 'Ortopedi' })).toHaveLength(1)
    const g = groupBooks(list, 'sistem')
    expect(g.map((x) => x.name)).toEqual(['Kardiovaskular', 'Muskuloskeletal', 'Tanpa sistem'])
    expect(groupBooks(list, 'semua')).toHaveLength(1)
  })

  it('label ukuran', () => {
    expect(sizeLabel(undefined)).toBe('')
    expect(sizeLabel(48.24)).toBe('48 MB')
    expect(sizeLabel(2.5)).toBe('2,5 MB')
    expect(sizeLabel(2048)).toBe('2,0 GB')
  })
})
