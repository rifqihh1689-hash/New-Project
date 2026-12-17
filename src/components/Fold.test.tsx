import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { Fold } from './Fold'

describe('Fold', () => {
  it('terlipat dulu: isi tidak dirender, ringkasan tampil, ketuk membuka dan menutup', () => {
    render(
      <Fold label="Rekor" hint="7 gerakan">
        <p>isi panjang</p>
      </Fold>,
    )
    const btn = screen.getByRole('button', { name: /Rekor/ })
    expect(screen.getByText('7 gerakan')).toBeTruthy()
    expect(btn.getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByText('isi panjang')).toBeNull()
    fireEvent.click(btn)
    expect(btn.getAttribute('aria-expanded')).toBe('true')
    expect(screen.getByText('isi panjang')).toBeTruthy()
    fireEvent.click(btn)
    expect(screen.queryByText('isi panjang')).toBeNull()
  })

  it('bisa dibuka dari awal', () => {
    render(
      <Fold label="Cara kerja" defaultOpen>
        <p>penjelasan</p>
      </Fold>,
    )
    expect(screen.getByText('penjelasan')).toBeTruthy()
  })
})
