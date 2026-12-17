import { useState } from 'react'
import { Sheet } from '../../components/Sheet'
import { useToast } from '../../components/toast-context'
import { saveWorkout, undoWorkout } from '../../db/training'
import { formatDuration, parseDuration, typeDuration } from '../../domain/training'
import { addDays, isValidISODate, relativeDayLabel } from '../../domain/time'
import type { LatihanData } from './data'
import { PasteRecap } from './PasteRecap'
import { StrengthManual } from './StrengthManual'
import type { Feel, RunType } from '../../types'

const FEELS: Feel[] = ['ringan', 'pas', 'berat']

/** Catat sesi beban: tempel catatan, atau isi manual yang sudah terisi dari rencana. */
export function StrengthForm({ open, onClose, today, data }: { open: boolean; onClose: () => void; today: string; data: LatihanData }) {
  return (
    <Sheet open={open} title="Catat sesi beban" onClose={onClose}>
      {open && <StrengthBody onClose={onClose} today={today} data={data} />}
    </Sheet>
  )
}

/** Hari program untuk satu tanggal: dari sesi terjadwal hari itu, selain itu hari program yang disarankan. */
function dayOf(data: LatihanData, date: string): string | undefined {
  if (data.split === 'fullbody') return undefined
  return data.plannedBeban.find((p) => p.date === date)?.day ?? data.programDay
}

function StrengthBody({ onClose, today, data }: { onClose: () => void; today: string; data: LatihanData }) {
  const [mode, setMode] = useState<'manual' | 'tempel'>('manual')
  const [date, setDate] = useState(today)
  const [other, setOther] = useState(false)
  const when = isValidISODate(date) ? date : today
  const day = dayOf(data, when)
  // Hari ini + sebanyak `isi mundur` hari ke belakang (aturan backfill, maks. 7).
  const recent = Array.from({ length: Math.min(7, Math.max(0, data.backfillDays)) + 1 }, (_, n) => addDays(today, -n))
  const logged = (d: string) => data.workouts.some((w) => w.kind === 'beban' && w.date === d && w.entries.length)
  return (
    <div className="grid gap-4">
      <div>
        <div role="radiogroup" aria-label="Tanggal sesi" className="flex flex-wrap gap-1.5">
          {[...recent, ...(recent.includes(when) ? [] : [when])].map((d) => (
            <button
              key={d}
              type="button"
              role="radio"
              aria-checked={when === d && !other}
              onClick={() => {
                setDate(d)
                setOther(false)
              }}
              className={`rounded-full border px-3 py-1.5 text-[13px] ${when === d && !other ? 'border-transparent bg-text text-bg' : 'border-line text-muted'}`}
            >
              {relativeDayLabel(d, today)}
              {dayOf(data, d) ? ` · ${dayOf(data, d)}` : ''}
              {logged(d) ? ' ✓' : ''}
            </button>
          ))}
          <button
            type="button"
            role="radio"
            aria-checked={other}
            onClick={() => setOther(true)}
            className={`rounded-full border px-3 py-1.5 text-[13px] ${other ? 'border-transparent bg-text text-bg' : 'border-line text-muted'}`}
          >
            Tanggal lain
          </button>
        </div>
        {other && (
          <label className="mt-2 block text-xs text-muted">
            Tanggal
            <input className="field mt-1" type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} />
          </label>
        )}
        {when < recent[recent.length - 1] && (
          <p className="mt-1.5 text-xs text-faint">Di luar jendela isi mundur: habit yang ikut tercentang tidak mengubah XP hari itu.</p>
        )}
      </div>
      <div role="tablist" aria-label="Cara mencatat" className="flex rounded-full bg-surface-2 p-[3px]">
        {(
          [
            ['manual', 'Isi manual'],
            ['tempel', 'Tempel catatan'],
          ] as const
        ).map(([v, label]) => (
          <button
            key={v}
            type="button"
            role="tab"
            aria-selected={mode === v}
            onClick={() => setMode(v)}
            className={`flex-1 rounded-full px-3 py-1.5 text-[13px] ${mode === v ? 'bg-surface text-text shadow-sm' : 'text-muted'}`}
          >
            {label}
          </button>
        ))}
      </div>
      {mode === 'tempel' && (
        <PasteRecap
          key={`${when}:${day}`}
          exercises={data.exercises}
          date={when}
          day={day}
          assign={data.configured && day ? { split: data.split, day } : undefined}
          onClose={onClose}
        />
      )}
      {mode === 'manual' && <StrengthManual key={`${when}:${day}`} data={data} date={when} day={day} onClose={onClose} />}
    </div>
  )
}

const RUN_TYPES: { v: RunType; label: string }[] = [
  { v: 'easy', label: 'Santai' },
  { v: 'long', label: 'Panjang' },
  { v: 'kualitas', label: 'Kualitas' },
  { v: 'tes', label: 'Tes' },
]

/** Catat lari: jarak, waktu, jenis. */
export function RunForm({ open, onClose, today }: { open: boolean; onClose: () => void; today: string }) {
  return (
    <Sheet open={open} title="Catat lari" onClose={onClose}>
      {open && <RunBody onClose={onClose} today={today} />}
    </Sheet>
  )
}

function RunBody({ onClose, today }: { onClose: () => void; today: string }) {
  const toast = useToast()
  const [date, setDate] = useState(today)
  const [km, setKm] = useState('')
  const [time, setTime] = useState('')
  const [type, setType] = useState<RunType>('easy')
  const [feel, setFeel] = useState<Feel>('pas')
  const kmNum = Number(km.replace(',', '.'))
  const sec = parseDuration(time)
  const valid = kmNum > 0 && kmNum < 100 && !!sec
  const save = async () => {
    if (!valid) return
    const saved = await saveWorkout({
      date: isValidISODate(date) ? date : today,
      kind: 'lari',
      entries: [],
      run: { km: kmNum, sec: sec!, type, feel },
      note: '',
    })
    toast({
      message: `Lari ${String(kmNum).replace('.', ',')} km tersimpan${saved.habit ? ` · habit "${saved.habit}" dicentang` : ''}.`,
      action: { label: 'Urungkan', onClick: () => void undoWorkout(saved) },
    })
    onClose()
  }
  return (
    <div className="grid gap-4">
      <div className="grid grid-cols-3 gap-2">
        <label className="text-xs text-muted">
          Tanggal
          <input className="field mt-1" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </label>
        <label className="text-xs text-muted">
          Jarak (km)
          <input className="field mt-1" inputMode="decimal" value={km} onChange={(e) => setKm(e.target.value)} placeholder="5" />
        </label>
        <label className="text-xs text-muted">
          Waktu
          <input
            className="field mt-1 tabular-nums"
            inputMode="numeric"
            value={time}
            onChange={(e) => setTime(typeDuration(e.target.value))}
            placeholder="31:00"
            aria-describedby="run-time-hint"
          />
        </label>
      </div>
      <p id="run-time-hint" className="-mt-2 text-xs text-faint">
        Waktu cukup diketik angkanya: 3120 → 31:20.{valid ? ` Pace ${formatDuration(sec! / kmNum)}/km.` : ''}
      </p>
      <div role="radiogroup" aria-label="Jenis lari" className="flex rounded-full bg-surface-2 p-[3px]">
        {RUN_TYPES.map((t) => (
          <button
            key={t.v}
            type="button"
            role="radio"
            aria-checked={type === t.v}
            onClick={() => setType(t.v)}
            className={`flex-1 rounded-full px-2 py-1.5 text-[13px] ${type === t.v ? 'bg-surface text-text shadow-sm' : 'text-muted'}`}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div role="radiogroup" aria-label="Rasa" className="flex rounded-full bg-surface-2 p-[3px]">
        {FEELS.map((f) => (
          <button
            key={f}
            type="button"
            role="radio"
            aria-checked={feel === f}
            onClick={() => setFeel(f)}
            className={`flex-1 rounded-full px-2 py-1.5 text-[13px] ${feel === f ? 'bg-surface text-text shadow-sm' : 'text-muted'}`}
          >
            {f}
          </button>
        ))}
      </div>
      <p className="text-xs text-faint">
        Tes & kualitas dipakai untuk memperkirakan waktu 5K (Riegel). Santai & panjang menambah volume mingguan.
      </p>
      <button type="button" className="btn-primary w-full py-3" disabled={!valid} onClick={() => void save()}>
        Simpan lari
      </button>
    </div>
  )
}
