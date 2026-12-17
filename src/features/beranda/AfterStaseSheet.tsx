import { useToast } from '../../components/toast-context'
import { Sheet } from '../../components/Sheet'
import { applyPlannedStart, undoPlannedStart } from '../../db/checkpoint'
import { setMarks } from '../../db/daily'
import { proposeAfterStase } from '../../domain/checkpoint'
import { effectiveRitme } from '../../domain/ritme'
import type { BerandaData } from './data'
import { useSchedule } from './useSchedule'

/**
 * Setelah "Selesai stase": jam qailulah & blok belajar yang sudah mengikuti jam pulang, ditambah usulan jam
 * latihan. Hanya jam latihan yang menunggu "Terapkan". Bentrok ditampilkan sebagai peringatan, tidak digeser.
 */
export function AfterStaseSheet({ data, open, onClose }: { data: BerandaData; open: boolean; onClose: () => void }) {
  const toast = useToast()
  const schedule = useSchedule(data)
  const input = data.scheduleInput
  const marks = data.snap.day?.marks
  const pulang = marks?.pulang
  if (!open || !pulang) return null
  const before = effectiveRitme(input.type, data.profile.ritme, data.chapter, { shift: data.snap.day?.jagaShift ?? null, date: data.today })
  const planned = input.planned.find((p) => !input.workouts.some((w) => w.kind === p.kind)) ?? null
  const proposal = proposeAfterStase({
    type: input.type,
    pulang,
    before,
    after: data.ritme,
    sessions: input.sessions,
    events: input.events,
    planned,
    bedtime: schedule.sleep?.bedtime ?? null,
  })
  const apply = async (start: string) => {
    if (!planned) return
    const old = await applyPlannedStart(planned, start)
    toast({ message: `Latihan dipindah ke ${start}.`, action: { label: 'Urungkan', onClick: () => void undoPlannedStart(old) } })
  }
  return (
    <Sheet open title={`Usulan jam sore · pulang ${pulang}`} onClose={onClose}>
      <div className="grid gap-3">
        <p className="text-[13px] text-muted">
          Qailulah dan blok belajar sudah mengikuti jam pulang. Jam tidur paling lambat{' '}
          <b className="text-text">{schedule.sleep?.bedtime ?? 'tetap dari jam bangun'}</b>, tidak berubah.
        </p>
        {proposal.items.map((i) => (
          <div key={i.key} className="rounded-xl border border-line p-3">
            <div className="flex items-center gap-2">
              <span className="font-medium">{i.title}</span>
              <span className="ml-auto text-sm tabular-nums">
                {i.from && i.from !== i.to ? `${i.from} → ` : ''}
                <b>{i.to}</b>
              </span>
            </div>
            <p className="mt-0.5 text-xs text-muted">{i.minutes} menit</p>
            {i.warn && <p className="mt-1 text-xs text-uang-ink">{i.warn}</p>}
            {i.needsApply && (
              <button type="button" className="btn-primary mt-2 w-full py-2" onClick={() => void apply(i.to)}>
                Terapkan {i.to}
              </button>
            )}
          </div>
        ))}
        {!proposal.items.some((i) => i.key === 'latihan') && (input.type === 'jaga' || input.type === 'pasca') && (
          <p className="text-xs text-faint">Hari jaga atau pasca-jaga: tidak ada usulan latihan.</p>
        )}
        <button
          type="button"
          className="btn-ghost border border-line py-2"
          onClick={() => void setMarks(data.today, { pulang: null }).then(onClose)}
        >
          Batalkan jam pulang
        </button>
      </div>
    </Sheet>
  )
}
