import { act, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RollingNumber } from './RollingNumber'

const fmt = (n: number) => String(Math.round(n))
const original = window.matchMedia

const motion = (reduce: boolean) => {
  window.matchMedia = ((query: string) => ({ matches: reduce && query.includes('reduce'), media: query })) as typeof window.matchMedia
}

describe('RollingNumber', () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance'] }))
  afterEach(() => {
    vi.useRealTimers()
    window.matchMedia = original
  })

  it('menghitung naik dari 90% ke nilai akhir; pembaca layar langsung dapat nilai akhir', () => {
    motion(false)
    const { container } = render(<RollingNumber value={1000} format={fmt} />)
    expect(screen.getByText('1000')).toHaveClass('sr-only')
    act(() => void vi.advanceTimersByTime(300))
    const mid = Number(container.querySelector('[aria-hidden="true"]')!.textContent)
    expect(mid).toBeGreaterThan(900)
    expect(mid).toBeLessThan(1000)
    act(() => void vi.advanceTimersByTime(1000))
    expect(container.textContent).toBe('1000')
    expect(container.querySelector('[aria-hidden="true"]')).toBeNull()
  })

  it('nilai berubah: bergerak dari nilai lama', () => {
    motion(false)
    const { container, rerender } = render(<RollingNumber value={100} format={fmt} />)
    act(() => void vi.advanceTimersByTime(1200))
    rerender(<RollingNumber value={200} format={fmt} />)
    act(() => void vi.advanceTimersByTime(100))
    const mid = Number(container.querySelector('[aria-hidden="true"]')!.textContent)
    expect(mid).toBeGreaterThan(100)
    expect(mid).toBeLessThan(200)
    act(() => void vi.advanceTimersByTime(1200))
    expect(container.textContent).toBe('200')
  })

  it('kurangi gerakan: langsung nilai akhir tanpa animasi', () => {
    motion(true)
    const { container } = render(<RollingNumber value={48920} format={fmt} />)
    expect(container.textContent).toBe('48920')
    expect(container.querySelector('[aria-hidden="true"]')).toBeNull()
  })

  it('dibuka lagi dengan nilai yang sama: langsung tampil tanpa animasi', () => {
    motion(false)
    const first = render(<RollingNumber value={777} format={fmt} />)
    act(() => void vi.advanceTimersByTime(1000))
    first.unmount()
    const { container } = render(<RollingNumber value={777} format={fmt} />)
    expect(container.textContent).toBe('777')
    expect(container.querySelector('[aria-hidden="true"]')).toBeNull()
  })

  it('mode animasi ringan/mati: langsung nilai akhir', () => {
    motion(false)
    document.documentElement.dataset.motion = 'mati'
    const { container } = render(<RollingNumber value={5555} format={fmt} />)
    expect(container.textContent).toBe('5555')
    delete document.documentElement.dataset.motion
  })
})
