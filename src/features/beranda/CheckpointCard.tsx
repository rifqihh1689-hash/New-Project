import { Moon, Sunrise, Timer, X } from 'lucide-react'
import { formatHours } from '../../domain/time'
import type { BerandaData } from './data'
import { useCheckpoint } from './useCheckpoint'

/**
 * Checkpoint harian: satu ketukan menyimpan jam nyata (WIB). Selesai stase menggeser qailulah & blok belajar
 * dan mengusulkan jam latihan; Selesai tentir membuka pencatatan sesi; Mau tidur / Bangun menghitung tidur malam.
 * Tanpa habit, XP, atau tipe hari baru.
 */
export function CheckpointCard({ data }: { data: BerandaData }) {
  const c = useCheckpoint(data)
  const { marks, type, todays, sorted, chosen, yTidur, canWake, canSleep, clear, setPlan, pick, setPick } = c
  const { finishStase, finishTentir, sleepNow, wake } = c
  const showStase = type === 'stase'
  const showTentir = todays.length > 0 || !!marks.tentirSelesai
  if (!showStase && !showTentir && !canWake && !canSleep && !marks.tidur && !marks.bangun) return null

  const tile = (props: {
    icon: React.ReactNode
    label: string
    sub?: string
    onClick: () => void
    onClear?: () => void
    done?: boolean
  }) => (
    <div className={`relative flex-1 rounded-xl border ${props.done ? 'border-transparent bg-surface-2' : 'border-line'}`}>
      <button type="button" onClick={props.onClick} className="flex w-full flex-col items-start gap-1 px-3 py-2.5 text-left">
        <span className="text-faint">{props.icon}</span>
        <span className="text-[13.5px] font-medium leading-tight">{props.label}</span>
        {props.sub && <span className="text-xs tabular-nums text-muted">{props.sub}</span>}
      </button>
      {props.onClear && (
        <button
          type="button"
          onClick={props.onClear}
          aria-label={`Hapus jam ${props.label}`}
          className="absolute top-1 right-1 grid size-6 place-items-center rounded-full text-faint before:absolute before:-inset-2.5 before:content-[''] hover:text-text"
        >
          <X size={13} aria-hidden="true" />
        </button>
      )}
    </div>
  )

  return (
    <div className="card">
      <h3 className="card-title">
        Checkpoint <span className="text-[13px] font-medium text-faint">satu ketukan, jam nyata</span>
      </h3>
      <div className="flex flex-wrap gap-2">
        {showStase &&
          tile({
            icon: <Timer size={16} aria-hidden="true" />,
            label: marks.pulang ? 'Stase selesai' : 'Selesai stase',
            sub: marks.pulang ? `pulang ${marks.pulang} · lihat usulan` : 'simpan jam pulang',
            done: !!marks.pulang,
            onClick: () => (marks.pulang ? setPlan(true) : void finishStase()),
            onClear: marks.pulang ? () => clear('pulang') : undefined,
          })}
        {showTentir &&
          tile({
            icon: <Timer size={16} aria-hidden="true" />,
            label: marks.tentirSelesai ? 'Tentir selesai' : 'Selesai tentir',
            sub: marks.tentirSelesai
              ? `${marks.tentirSelesai}${chosen ? ` · ${chosen.student}` : ''}`
              : chosen
                ? `catat sesi ${chosen.student}${chosen.start ? ` ${chosen.start}` : ''}`
                : 'catat sesi',
            done: !!marks.tentirSelesai,
            onClick: () => void finishTentir(),
            onClear: marks.tentirSelesai ? () => clear('tentirSelesai') : undefined,
          })}
        {marks.bangun
          ? tile({
              icon: <Sunrise size={16} aria-hidden="true" />,
              label: 'Sudah bangun',
              sub: `${marks.bangun}${data.snap.day?.sleepNight != null ? ` · tidur ${formatHours(data.snap.day.sleepNight)}` : ''}`,
              done: true,
              onClick: () => undefined,
              onClear: () => clear('bangun'),
            })
          : canWake &&
            tile({
              icon: <Sunrise size={16} aria-hidden="true" />,
              label: 'Bangun',
              sub: `tidur semalam ${yTidur}`,
              onClick: () => void wake(),
            })}
        {marks.tidur
          ? tile({
              icon: <Moon size={16} aria-hidden="true" />,
              label: 'Mau tidur',
              sub: `${marks.tidur} · besok ketuk Bangun`,
              done: true,
              onClick: () => undefined,
              onClear: () => clear('tidur'),
            })
          : canSleep &&
            tile({
              icon: <Moon size={16} aria-hidden="true" />,
              label: 'Mau tidur',
              sub: 'simpan jam tidur',
              onClick: () => void sleepNow(),
            })}
      </div>
      {sorted.length > 1 && (
        <p className="mt-2 text-xs text-faint">
          {sorted.length} sesi hari ini.{' '}
          <button type="button" className="underline underline-offset-2" onClick={() => setPick(pick + 1)}>
            Ganti sesi
          </button>
        </p>
      )}
      {c.sheets}
    </div>
  )
}
