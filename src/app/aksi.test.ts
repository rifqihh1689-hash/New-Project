import { describe, expect, it } from 'vitest'
import { AKSI, parseAksi, stripAksi } from './aksi'

describe('alamat aksi', () => {
  it('mengenali semua aksi di query biasa dan di dalam hash', () => {
    for (const a of AKSI) {
      expect(parseAksi(`?aksi=${a}`, '')).toBe(a)
      expect(parseAksi('', `#/?aksi=${a}`)).toBe(a)
      expect(parseAksi('', `#/uang?aksi=${a}`)).toBe(a)
    }
  })
  it('tidak peka huruf besar dan mengabaikan parameter lain', () => {
    expect(parseAksi('?utm=1&aksi=PULANG', '')).toBe('pulang')
  })
  it('mengabaikan aksi tak dikenal atau tanpa aksi', () => {
    expect(parseAksi('?aksi=hapus', '')).toBeNull()
    expect(parseAksi('', '#/tugas')).toBeNull()
    expect(parseAksi('', '')).toBeNull()
  })
  it('stripAksi membuang aksi dan menyisakan sisanya', () => {
    expect(stripAksi('https://x.github.io/New-Project/?aksi=pulang')).toBe('https://x.github.io/New-Project/')
    expect(stripAksi('https://x.github.io/New-Project/?a=1&aksi=tidur#/')).toBe('https://x.github.io/New-Project/?a=1#/')
    expect(stripAksi('https://x.github.io/New-Project/#/?aksi=uang')).toBe('https://x.github.io/New-Project/#/')
  })
})
