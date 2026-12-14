import { describe, expect, it } from 'vitest'

const sources = import.meta.glob(['/src/**/*.tsx', '!/src/**/*.test.tsx'], { query: '?raw', import: 'default', eager: true }) as Record<
  string,
  string
>

/**
 * `grid` tanpa `grid-cols-*` dasar membuat kolom otomatis selebar isi terlebar (mis. chip yang tidak
 * terbungkus), sehingga di HP halaman melebar melewati layar. Grid responsif harus punya `grid-cols-1`.
 */
describe('grid responsif', () => {
  it('selalu punya kolom dasar (grid-cols-*)', () => {
    const files = Object.entries(sources)
    expect(files.length).toBeGreaterThan(20)
    const bad: string[] = []
    for (const [file, text] of files) {
      for (const m of text.matchAll(/className="([^"]*)"/g)) {
        const toks = m[1].split(/\s+/)
        if (toks.includes('grid') && toks.some((t) => /^(sm|md|lg|xl):grid-cols-/.test(t)) && !toks.some((t) => t.startsWith('grid-cols-')))
          bad.push(`${file}: ${m[1].slice(0, 80)}`)
      }
    }
    expect(bad).toEqual([])
  })
})
