import { beforeEach, describe, expect, it } from 'vitest'
import { resetDatabase } from '../test/db-utils'
import { db } from './db'
import { addProposal, approveProposal, loadEditRefs, previewProposal } from './proposals'
import { loadRoles } from './structure'

beforeEach(resetDatabase)
const TODAY = '2026-12-13'

describe('impor katalog buku lewat usulan', () => {
  it('kolom katalog dikenali, tautan dibuat dari drive_id, yang sudah ada dilewati', async () => {
    const p = await addProposal('Katalog Ortopedi', [
      {
        jenis: 'buku',
        judul: "Apley's Orthopaedics",
        sistem: 'Muskuloskeletal',
        stase: 'Ortopedi',
        jenis_buku: 'Buku Ajar',
        ukuran_mb: 48.25,
        drive_id: '1AbCdEfGhIjKlMn',
      },
      { jenis: 'buku', judul: 'Atlas EKG', jenis_buku: 'atlas', link: 'https://drive.google.com/file/d/xyz/view' },
      { jenis: 'buku', judul: 'Atlas EKG', jenis_buku: 'atlas', link: 'https://drive.google.com/file/d/xyz2/view' },
    ])
    const rows = previewProposal(p, await loadRoles(), TODAY, undefined, await loadEditRefs())
    expect(rows.map((r) => r.error)).toEqual([undefined, undefined, undefined])
    expect(rows[0].item).toMatchObject({
      kind: 'buku',
      type: 'buku ajar',
      system: 'Muskuloskeletal',
      rotation: 'Ortopedi',
      sizeMb: 48.3,
      driveId: '1AbCdEfGhIjKlMn',
      link: 'https://drive.google.com/file/d/1AbCdEfGhIjKlMn/view',
    })
    expect(await approveProposal(p.id, TODAY)).toMatch(/2 buku perpustakaan/)
    expect(
      await approveProposal(
        (await addProposal('Ulang', [{ jenis: 'buku', judul: 'atlas ekg', jenis_buku: 'atlas', link: 'https://a.b/c' }])).id,
        TODAY,
      ),
    ).toMatch(/1 buku sudah ada/)
    expect(await db.books.count()).toBe(2)
  })

  it('menolak tautan bukan https, jenis tak dikenal, dan tanpa tautan', async () => {
    const p = await addProposal('Buruk', [
      { jenis: 'buku', judul: 'A', link: 'javascript:alert(1)' },
      { jenis: 'buku', judul: 'B', jenis_buku: 'novel', link: 'https://a.b/c' },
      { jenis: 'buku', judul: 'C' },
      { jenis: 'buku', link: 'https://a.b/c' },
    ])
    const rows = previewProposal(p, await loadRoles(), TODAY, undefined, await loadEditRefs())
    expect(rows.every((r) => r.error)).toBe(true)
  })
})
