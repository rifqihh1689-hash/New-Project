import { useLiveQuery } from 'dexie-react-hooks'
import { Check, Minus, MoonStar, Plus } from 'lucide-react'
import { useState } from 'react'
import { Sheet } from '../../components/Sheet'
import { useToast } from '../../components/toast-context'
import { db } from '../../db/db'
import { addTask, setCheckedIn, setHabitDone, setMood, setMutabaahDone, setSleep, setWorkEnd } from '../../db/daily'
import { ritmeNightSleep } from '../../domain/checkin'
import { suggestDayType } from '../../domain/dayType'
import { carryType } from '../../domain/jaga'
import { addDays } from '../../domain/time'
import { privateId } from '../../lib/id'
import type { DayType } from '../../types'
import type { BerandaData } from './data'
import { DayTypePicker } from './DayTypePicker'

const MOODS = [
  { value: 1, emoji: '😞', label: 'Berat' },
  { value: 2, emoji: '😐', label: 'Biasa' },
  { value: 3, emoji: '🙂', label: 'Baik' },
] as const

const chip = (on: boolean) =>
  `inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[13px] transition active:scale-95 ${
    on ? 'border-transparent bg-text text-surface' : 'border-line text-muted'
  }`

/** Kartu ajakan di Beranda: muncul mulai sore, menjadi tanda centang setelah check-in. */
export function CheckInCard({ data }: { data: BerandaData }) {
  const [open, setOpen] = useState(() => new URLSearchParams(location.hash.split('?')[1] ?? '').has('checkin'))
  const done = !!data.snap.day?.checkedInAt
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`card flex w-full items-center gap-3 text-left transition hover:border-faint ${done ? '' : 'border-tentir'}`}
      >
        <span className={`grid size-9 shrink-0 place-items-center rounded-full ${done ? 'bg-surface-2 text-ok' : 'bg-tentir text-white'}`}>
          {done ? <Check size={18} aria-hidden="true" /> : <MoonStar size={17} aria-hidden="true" />}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] font-semibold">{done ? 'Check-in malam selesai' : 'Check-in malam'}</span>
          <span className="block text-[12.5px] text-muted">
            {done ? 'Ketuk untuk mengubah.' : 'Tidur, habit, mutaba’ah, besok, dan suasana hati. ±1 menit.'}
          </span>
        </span>
      </button>
      <Sheet open={open} title="Check-in malam" onClose={() => setOpen(false)}>
        {open && <CheckInForm data={data} onDone={() => setOpen(false)} />}
      </Sheet>
    </>
  )
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h3 className="mb-2 text-[13px] font-semibold">{title}</h3>
      {children}
    </section>
  )
}

function CheckInForm({ data, onDone }: { data: BerandaData; onDone: () => void }) {
  const toast = useToast()
  const { today, snap, rules } = data
  const day = snap.day
  const tomorrow = addDays(today, 1)
  const tomorrowDay = useLiveQuery(async () => (await db.days.get(privateId.day(tomorrow))) ?? null, [tomorrow])
  const [night, setNight] = useState<number>(day?.sleepNight ?? ritmeNightSleep(data.ritme) ?? 5.5)
  const [nap, setNap] = useState<number>(day?.nap ?? 0)
  const [priority, setPriority] = useState('')
  const [note, setNote] = useState(day?.moodNote ?? '')
  const habits = snap.rows.filter((r) => r.kind === 'habit' && (r.habitKind ?? 'normal') === 'normal' && !r.weekly)
  const step = (d: number) => setNight((h) => Math.min(12, Math.max(0, Math.round((h + d) * 4) / 4)))
  const suggested = suggestDayType(tomorrow, day ? carryType(day) : null) as DayType

  const finish = async () => {
    try {
      await setSleep(today, night, nap)
      if (priority.trim()) await addTask({ title: priority.trim(), date: tomorrow, important: true })
      await setMood(today, day?.mood ?? null, note)
      await setCheckedIn(today)
      onDone()
      toast({ message: 'Check-in tersimpan. Selamat istirahat.' })
    } catch (e) {
      toast({ message: (e as Error).message, tone: 'error' })
    }
  }

  return (
    <div className="grid gap-5">
      <Section title="Tidur semalam">
        <div className="flex items-center gap-3">
          <button
            type="button"
            className="grid size-9 place-items-center rounded-full bg-surface-2"
            onClick={() => step(-0.25)}
            aria-label="Kurangi 15 menit"
          >
            <Minus size={16} aria-hidden="true" />
          </button>
          <span className="min-w-[84px] text-center text-[20px] font-semibold tabular-nums">{night.toLocaleString('id-ID')} j</span>
          <button
            type="button"
            className="grid size-9 place-items-center rounded-full bg-surface-2"
            onClick={() => step(0.25)}
            aria-label="Tambah 15 menit"
          >
            <Plus size={16} aria-hidden="true" />
          </button>
          <span className="text-xs text-faint">{day?.sleepNight == null ? 'perkiraan dari ritme' : 'sudah diisi'}</span>
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-1.5" role="radiogroup" aria-label="Qailulah">
          <span className="mr-1 text-[13px] text-muted">Qailulah</span>
          {[0, 0.5, 1, 1.5].map((h) => (
            <button key={h} type="button" role="radio" aria-checked={nap === h} className={chip(nap === h)} onClick={() => setNap(h)}>
              {h === 0 ? 'tidak' : `${h.toLocaleString('id-ID')} j`}
            </button>
          ))}
        </div>
      </Section>

      {(habits.length > 0 || rules.workEndLimit) && (
        <Section title="Habit hari ini">
          <div className="flex flex-wrap gap-1.5">
            {habits.map((h) => (
              <button
                key={h.id}
                type="button"
                aria-pressed={h.done}
                className={chip(h.done)}
                onClick={() => void setHabitDone(h.id, today, !h.done)}
              >
                {h.done && <Check size={13} aria-hidden="true" />}
                {h.title}
              </button>
            ))}
            {rules.workEndLimit && (
              <button
                type="button"
                aria-pressed={day?.workEnd === 'ok'}
                className={chip(day?.workEnd === 'ok')}
                onClick={() => void setWorkEnd(today, day?.workEnd === 'ok' ? 'late' : 'ok')}
              >
                {day?.workEnd === 'ok' && <Check size={13} aria-hidden="true" />}
                Berhenti kerja ≤ {rules.workEndLimit}
              </button>
            )}
          </div>
        </Section>
      )}

      {data.mutabaah.length > 0 && (
        <Section title="Mutaba'ah">
          <div className="flex flex-wrap gap-1.5">
            {data.mutabaah.map(({ item, done }) => (
              <button
                key={item.id}
                type="button"
                aria-pressed={done}
                className={chip(done)}
                onClick={() => void setMutabaahDone(item.id, today, !done)}
              >
                {done && <Check size={13} aria-hidden="true" />}
                {item.name}
              </button>
            ))}
          </div>
        </Section>
      )}

      <Section title="Besok">
        {tomorrowDay !== undefined && (
          <DayTypePicker
            date={tomorrow}
            value={tomorrowDay?.type ?? null}
            suggested={suggested}
            phase={data.phase}
            variant="segmented"
            jagaShift={tomorrowDay?.jagaShift ?? null}
          />
        )}
        <input
          className="field mt-2"
          value={priority}
          maxLength={120}
          onChange={(e) => setPriority(e.target.value)}
          placeholder="Satu prioritas utama besok (opsional)"
          aria-label="Prioritas besok"
        />
      </Section>

      <Section title="Hari ini bagaimana?">
        <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Suasana hati">
          {MOODS.map((m) => {
            const on = day?.mood === m.value
            return (
              <button
                key={m.value}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => void setMood(today, on ? null : m.value)}
                className={`flex flex-col items-center gap-0.5 rounded-2xl border py-2.5 transition active:scale-95 ${on ? 'border-text bg-surface-2' : 'border-line'}`}
              >
                <span className="text-[24px] leading-none" aria-hidden="true">
                  {m.emoji}
                </span>
                <span className="text-xs text-muted">{m.label}</span>
              </button>
            )
          })}
        </div>
        <input
          className="field mt-2"
          value={note}
          maxLength={200}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Catatan singkat (opsional)"
          aria-label="Catatan hari ini"
        />
      </Section>

      <button type="button" className="btn-primary w-full py-3" onClick={() => void finish()}>
        Selesai
      </button>
    </div>
  )
}
