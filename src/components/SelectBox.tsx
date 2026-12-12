import { Check as CheckIcon } from 'lucide-react'

/**
 * Penanda centang baris di mode Pilih. Hanya visual: barisnya sendiri yang berupa tombol (aria-pressed),
 * jadi tidak ada tombol di dalam tombol.
 */
export function SelectBox({ checked }: { checked: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={`grid size-[18px] shrink-0 place-items-center rounded-[5px] border-[1.5px] transition-colors ${
        checked ? 'border-text bg-text text-surface' : 'border-faint'
      }`}
    >
      {checked && <CheckIcon size={13} strokeWidth={3} />}
    </span>
  )
}
