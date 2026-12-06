import { beforeEach, describe, expect, it } from 'vitest'
import { resetDatabase } from '../test/db-utils'
import { addProposal, approveProposal, loadProposals } from './proposals'
import { saveCard } from './cards'
import { db } from './db'
import { inlineImages } from './backup'
import type { Flashcard } from '../types'

beforeEach(resetDatabase)

const TODAY = '2026-12-06'
const img = (t: string) => new Blob([t], { type: 'image/webp' })

describe('kartu bergambar', () => {
  it('simpan, pertahankan saat teks diubah, hapus dengan null', async () => {
    const c = await saveCard({ front: 'Depan', back: 'Belakang', frontImage: img('a'), backImage: img('b') }, TODAY)
    const ubah = await saveCard({ id: c.id, front: 'Depan 2', back: 'Belakang' }, TODAY)
    expect(ubah.frontImage).toBeDefined()
    expect(ubah.backImage).toBeDefined()
    const hapus = await saveCard({ id: c.id, front: 'Depan 2', back: 'Belakang', frontImage: null }, TODAY)
    expect(hapus.frontImage).toBeUndefined()
    expect(hapus.backImage).toBeDefined()
    expect((await db.flashcards.get(c.id))?.frontImage).toBeUndefined()
  })

  it('backup memuat gambar sebagai data-URL', async () => {
    const out = (await inlineImages({ id: 'c', front: 'D', back: 'B', frontImage: img('xyz') } as Flashcard)) as { frontImage?: string }
    expect(out.frontImage).toMatch(/^data:image\/webp;base64,/)
  })

  it('usulan kartu dengan perlu_gambar menyimpan petunjuk; depan sama dilewati', async () => {
    const item = { jenis: 'kartu', depan: 'Lesi urtikaria?', belakang: 'Wheal.', perlu_gambar: 'foto urtikaria' }
    await addProposal('Kartu DV', [item, item])
    const [p] = await loadProposals()
    await approveProposal(p.id, TODAY)
    const rows = await db.flashcards.toArray()
    expect(rows).toHaveLength(1)
    expect(rows[0].imageHint).toBe('foto urtikaria')
  })
})
