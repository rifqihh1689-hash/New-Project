import { BulkAction, BulkDelete, BulkSelect, SelectBar } from '../../components/SelectBar'
import { useToast } from '../../components/toast-context'
import { deleteTasks, moveTasksTo, restoreTasks, setTasksDone } from '../../db/daily'
import { addDays, relativeDayLabel } from '../../domain/time'
import type { Selection } from '../../lib/selection'

/** Bilah aksi massal tugas: selesai, pindah hari, hapus. Semua bisa diurungkan dengan satu ketukan. */
export function TaskSelectBar({ sel, total, today }: { sel: Selection; total: number; today: string }) {
  const toast = useToast()
  const undo = (rows: Parameters<typeof restoreTasks>[0]) => ({ label: 'Urungkan', onClick: () => void restoreTasks(rows) })
  const finish = async () => {
    const before = await setTasksDone(sel.ids, true)
    sel.exit()
    toast({ message: `${before.length} tugas ditandai selesai.`, duration: 8000, action: undo(before) })
  }
  const move = async (date: string) => {
    const before = await moveTasksTo(sel.ids, date)
    sel.exit()
    toast({
      message: `${before.length} tugas dipindah ke ${relativeDayLabel(date, today).toLowerCase()}.`,
      duration: 8000,
      action: undo(before),
    })
  }
  const remove = async () => {
    const rows = await deleteTasks(sel.ids)
    sel.exit()
    toast({ message: `${rows.length} tugas dihapus.`, duration: 8000, action: undo(rows) })
  }
  const targets = [0, 1, 2, 7].map((n) => addDays(today, n))
  return (
    <SelectBar sel={sel} total={total}>
      <BulkAction count={sel.count} onClick={() => void finish()}>
        Selesai
      </BulkAction>
      <BulkSelect
        count={sel.count}
        label="Pindah ke…"
        options={targets.map((d, i) => ({ value: d, label: i === 3 ? 'Minggu depan' : relativeDayLabel(d, today) }))}
        onPick={(d) => void move(d)}
      />
      <BulkDelete count={sel.count} onConfirm={() => void remove()} />
    </SelectBar>
  )
}
