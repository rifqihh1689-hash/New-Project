import type { DayType } from '../../types'

export const DAY_TYPE_COLORS: Record<DayType, string> = {
  stase: 'var(--color-koas)',
  jaga: 'var(--color-ukmppd)',
  pasca: 'var(--color-pulih)',
  libur: 'var(--color-uang)',
}

/** Isian sel jaga yang diberi angka putih: ungu jaga digelapkan supaya kontrasnya ≥ 4,5:1 di kedua tema. */
export const JAGA_FILL = 'color-mix(in srgb, var(--color-ukmppd) 75%, black)'
