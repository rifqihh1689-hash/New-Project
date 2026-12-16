import { Moon, Sunrise, Timer, X } from 'lucide-react'
import { useState } from 'react'
import { useClockMinutes } from '../../app/useToday'
import { useToast } from '../../components/toast-context'
import { markNow, markWake, undoMark } from '../../db/checkpoint'
import { setMarks } from '../../db/daily'
import { nearestSession } from '../../domain/checkpoint'
import { formatHours, weekStart } from '../../domain/time'
import type { DayMarks, TentirSession } from '../../types'
import { SessionEditor } from '../tentir/SessionEditor'
import { useTentirPage } from '../tentir/data'
import { activePackage, packageUsage } from '../../domain/tentirPlus'
import { AfterStaseSheet } from './AfterStaseSheet'
import type { BerandaData } from './data'

/**
 * Checkpoint harian: satu ketukan menyimpan jam nyata (WIB). Selesai stase menggeser qailulah & blok belajar
 * dan mengusulkan jam latihan; Selesai tentir membuka pencatatan sesi; Mau tidur / Bangun menghitung tidur malam.
 * Tanpa habit, XP, atau tipe hari baru.
 */
export function CheckpointCard({ data }: { data: BerandaData }) {
  const toast = useToast()
  const minutes = useClockMinutes()
  const [plan, setPlan] = useState(false)
  const [tentir, setTentir] = useState(false)
  const [pick, setPick] = useState(0)
  const marks: DayMarks = data.snap.day?.marks ?? {}
  const type = data.scheduleInput.type
  const todays = data.tentir.sessions.filter((s) => s.date === data.today)
  const sorted = [...todays].sort((a, b) => (a.start ?? '99.99').localeCompare(b.start ?? '99.99'))
  const chosen = sorted.length > 1 ? sorted[pick % sorted.length] : nearestSession(todays, minutes)
  const yTidur = data.yesterday?.marks?.tidur
  const canWake = !!yTidur && !marks.bangun && minutes >= 180 && minutes < 14 * 60
  const canSleep = !marks.tidur && (minutes >= 17 * 60 || minutes < 180)

  const clear = (key: keyof DayMarks) => void setMarks(data.today, { [key]: null })
  const flash = (message: string, undo?: Parameters<typeof undoMark>[0]) =>
    toast({ message, ...(undo ? { action: { label: 'Urungkan', onClick: () => void undoMark(undo) } } : {}) })

  const finishStase = async () => {
    const undo = await markNow(data.today, 'pulang')
    flash('Pulang tercatat. Qailulah & blok belajar ikut bergeser.', undo)
    setPlan(true)
  }
  const finishTentir = async () => {
    if (!marks.tentirSelesai) await markNow(data.today, 'tentirSelesai')
    setTentir(true)
  }
  const sleepNow = async () => {
    const undo = await markNow(data.today, 'tidur')
    flash('Jam tidur tercatat. Besok pagi ketuk "Bangun" untuk menghitung total tidur.', undo)
  }
  const wake = async () => {
    const r = await markWake(data.today)
    const msg =
      r.hours == null
        ? 'Jam bangun tercatat, tapi jam tidur kemarin tidak masuk akal. Isi manual di kartu Tidur.'
        : r.applied
          ? `Tidur malam ${formatHours(r.hours)} tercatat.`
          : `Tidur malam sudah diisi (${formatHours(r.sleepNight ?? 0)}); hitungan dari jam: ${formatHours(r.hours)}, tidak menimpa.`
    flash(msg, r.undo)
  }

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
          className="absolute top-1 right-1 grid size-6 place-items-center rounded-full text-faint hover:text-text"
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
      <AfterStaseSheet data={data} open={plan} onClose={() => setPlan(false)} />
      {tentir && <TentirFinish today={data.today} draft={chosen} onClose={() => setTentir(false)} />}
    </div>
  )
}

/** Pencatatan sesi tentir yang sudah ada, terisi dari jadwal (murid, jam, lama, tarif). */
function TentirFinish({ today, draft, onClose }: { today: string; draft: TentirSession | null; onClose: () => void }) {
  const page = useTentirPage(weekStart(today), today)
  if (!page) return null
  return (
    <SessionEditor
      draft={draft ?? { date: today }}
      rate={page.rate}
      limit={page.limit}
      students={page.students}
      studentRates={new Map(page.studentRows.filter((x) => x.rate).map((x) => [x.initials, x.rate!]))}
      packageFor={(initials) => {
        const p = activePackage(initials, page.packages, page.allSessions)
        return p ? { id: p.id, name: p.name, left: packageUsage(p, page.allSessions).left } : null
      }}
      topics={page.materials.map((m) => m.title)}
      onClose={onClose}
    />
  )
}
