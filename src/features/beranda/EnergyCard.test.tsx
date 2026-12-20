import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { ToastProvider } from '../../components/Toast'
import { EnergyCard } from './EnergyCard'
import type { BerandaData } from './data'

// Minggu 20 Des 2026: tujuh hari terakhir Senin 14 s.d. Minggu 20.
const data = {
  today: '2026-12-20',
  energy: { today: 4, recent: [null, null, null, null, 4, null, 4], avg7: 4, lowRun: 0, pattern: null },
} as unknown as BerandaData

describe('EnergyCard', () => {
  it('huruf hari mengikuti tanggal, hari ini di ujung kanan', () => {
    render(
      <ToastProvider>
        <EnergyCard data={data} />
      </ToastProvider>,
    )
    const chart = screen.getByLabelText('Energi 7 hari terakhir')
    const letters = [...chart.querySelectorAll('span')].map((s) => s.textContent).join('')
    expect(letters).toBe('SSRKJSM')
  })
})
