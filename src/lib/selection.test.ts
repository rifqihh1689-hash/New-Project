import { act, renderHook } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { useSelection } from './selection'

const items = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `x${i}` }))

describe('useSelection', () => {
  it('toggle, pilih semua (termasuk yang tersembunyi), kosongkan, keluar', () => {
    const list = items(25)
    const { result } = renderHook(() => useSelection(list))
    expect(result.current.active).toBe(false)
    act(() => result.current.enter())
    act(() => result.current.toggle('x1'))
    expect(result.current.count).toBe(1)
    expect(result.current.has('x1')).toBe(true)
    act(() => result.current.selectAll())
    expect(result.current.count).toBe(25)
    expect(result.current.allSelected).toBe(true)
    act(() => result.current.toggle('x1'))
    expect(result.current.allSelected).toBe(false)
    act(() => result.current.clear())
    expect(result.current.count).toBe(0)
    act(() => result.current.exit())
    expect(result.current.active).toBe(false)
  })

  it('membuang id yang hilang dari daftar dan berhenti saat daftar kosong', () => {
    let list = items(3)
    const { result, rerender } = renderHook(() => useSelection(list))
    act(() => result.current.enter())
    act(() => result.current.selectAll())
    list = list.slice(1)
    rerender()
    expect(result.current.count).toBe(2)
    expect(result.current.has('x0')).toBe(false)
    list = []
    rerender()
    expect(result.current.active).toBe(false)
  })
})
