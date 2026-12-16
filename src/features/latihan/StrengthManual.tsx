import { Check, ChevronDown, History, Minus, Plus } from 'lucide-react'
import { useState } from 'react'
import { useToast } from '../../components/toast-context'
import { saveRecap, undoRecap } from '../../db/training'
import { inDay } from '../../domain/exerciseCatalog'
import { detectPatientIdentity } from '../../domain/phi'
import {
  carryKg,
  feelFromRir,
  lastSets,
  nextSet,
  plannedSets,
  sameSets,
  setsToSave,
  stepKg,
  type Rir,
  type SetRow,
} from '../../domain/recap'
import { FEEL_LABELS } from '../../domain/training'
import { formatNumber } from '../../lib/format'
import type { Exercise, StrengthEntry } from '../../types'
import type { LatihanData } from './data'

const RIRS: [Rir, string][] = [
  [0, '0'],
  [1, '1'],
  [2, '2'],
  [3, '3+'],
]

type StrengthItem = LatihanData['strength'][number]

interface Row {
  item: StrengthItem
  on: boolean
  sets: SetRow[]
  /** Set dari resep (kosong = tidak ada resep, mis. gerakan belum pernah dicatat). */
  planned: SetRow[]
  open: boolean
  /** Sisa repetisi set terakhir; null = tidak diisi (tidak ada rasa palsu). */
  rir: Rir | null
  /** Dikerjakan per sisi (mis. leg press satu kaki). */
  perSide: boolean
}

const kgText = (n: number) => `${formatNumber(n, 2)} kg`

function emptySets(ex: Exercise): SetRow[] {
  return Array.from({ length: ex.sets }, () => ({ kg: 0, reps: ex.repMin, done: false, warmup: false }))
}

/** Gerakan yang tercatat di sesi beban terakhir dengan hari program yang sama. */
function lastSameDayIds(data: LatihanData, day: string | undefined): Set<string> | null {
  const w = [...data.workouts]
    .filter((x) => x.kind === 'beban' && x.entries.length && (day ? x.day === day : true))
    .sort((a, b) => a.date.localeCompare(b.date) || a.createdAt - b.createdAt)
    .pop()
  return w ? new Set(w.entries.map((e) => e.exerciseId)) : null
}

function initRows(data: LatihanData, day: string | undefined): Row[] {
  const recent = lastSameDayIds(data, day)
  return data.strength
    .filter((s) => inDay(s.ex, data.split, day ?? data.programDay))
    .map((item) => {
      const planned = plannedSets(item.plan, item.history[item.history.length - 1])
      const usable = item.plan.action !== 'lewati' && planned.length > 0
      const on = usable && (recent ? recent.has(item.ex.id) : item.plan.action !== 'mulai' || item.ex.id === '#ex:bench')
      const last = item.history[item.history.length - 1]
      return {
        item,
        on,
        sets: planned.length ? planned : emptySets(item.ex),
        planned,
        open: false,
        rir: null,
        perSide: !!last?.entry.perSide,
      }
    })
}

/** "3×10 · 54 kg" bila seragam, selain itu daftar set. */
function summary(sets: SetRow[]): string {
  const done = sets.filter((s) => s.done && s.reps > 0)
  if (!done.length) return 'belum diisi'
  const first = done[0]
  if (done.every((s) => s.kg === first.kg && s.reps === first.reps)) return `${done.length}×${first.reps} · ${kgText(first.kg)}`
  return done.map((s) => `${formatNumber(s.kg, 2)}×${s.reps}`).join(', ')
}

/** Rekap manual: terisi dari resep ("sesuai rencana"), cukup ubah yang berbeda. */
export function StrengthManual({ data, date, day, onClose }: { data: LatihanData; date: string; day?: string; onClose: () => void }) {
  const toast = useToast()
  const [rows, setRows] = useState<Row[]>(() => initRows(data, day))
  const [note, setNote] = useState('')
  const update = (i: number, change: Partial<Row>) => setRows((list) => list.map((r, j) => (j === i ? { ...r, ...change } : r)))
  const setSet = (i: number, k: number, change: Partial<SetRow>) =>
    update(i, { sets: rows[i].sets.map((s, j) => (j === k ? { ...s, ...change, done: change.done ?? true } : s)) })
  const lastOf = (r: Row) => r.item.history[r.item.history.length - 1]
  const copyLast = (i: number) => {
    const sets = lastSets(lastOf(rows[i]))
    if (sets.length) update(i, { on: true, sets, perSide: !!lastOf(rows[i])?.entry.perSide })
  }
  const allLast = () => setRows((list) => list.map((r) => (r.on && lastOf(r) ? { ...r, sets: lastSets(lastOf(r)) } : r)))
  const phi = note.trim() ? detectPatientIdentity(note) : null
  const entries: StrengthEntry[] = rows
    .filter((r) => r.on)
    .map((r) => ({
      exerciseId: r.item.ex.id,
      sets: setsToSave(r.sets),
      ...(r.rir != null ? { rir: r.rir, feel: feelFromRir(r.rir) } : {}),
      ...(r.perSide ? { perSide: true } : {}),
    }))
    .filter((e) => e.sets.length)
  const save = async () => {
    const out = await saveRecap({ date, day, note, entries, created: [] })
    toast({
      message: `Sesi beban tersimpan${out.saved.habit ? ` · habit "${out.saved.habit}" dicentang` : ''}.`,
      action: { label: 'Urungkan', onClick: () => void undoRecap(out) },
    })
    onClose()
  }
  const onCount = rows.filter((r) => r.on).length
  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
        <span>
          {onCount} dari {rows.length} gerakan dipakai
        </span>
        <button type="button" className="btn-ghost ml-auto border border-line py-1 text-[13px]" onClick={allLast} disabled={!onCount}>
          <History size={14} aria-hidden="true" /> Sama seperti terakhir
        </button>
      </div>
      {rows.map((r, i) => {
        const asPlanned = r.on && r.planned.length > 0 && sameSets(r.sets, r.planned)
        return (
          <div key={r.item.ex.id} className={`rounded-xl border border-line p-3 ${r.on ? '' : 'opacity-60'}`}>
            <div className="flex items-center gap-2">
              <input
                type="checkbox"
                className="size-4 accent-current"
                checked={r.on}
                onChange={(e) => update(i, { on: e.target.checked, open: e.target.checked ? r.open : false })}
                aria-label={`Pakai ${r.item.ex.name}`}
              />
              <button
                type="button"
                className="flex min-w-0 flex-1 items-baseline gap-2 text-left"
                onClick={() => update(i, { open: !r.open, on: true })}
                aria-expanded={r.open}
              >
                <span className="truncate font-medium">{r.item.ex.name}</span>
                <span className="ml-auto shrink-0 text-xs tabular-nums text-muted">{r.on ? summary(r.sets) : 'tidak dipakai'}</span>
                <ChevronDown
                  size={15}
                  className={`shrink-0 text-faint transition-transform ${r.open ? 'rotate-180' : ''}`}
                  aria-hidden="true"
                />
              </button>
            </div>
            {r.on && (
              <p className={`mt-1 pl-6 text-xs ${asPlanned ? 'text-uang' : 'text-faint'}`}>
                {asPlanned ? (
                  <>
                    <Check size={12} className="mr-1 inline" aria-hidden="true" />
                    sesuai rencana
                  </>
                ) : r.planned.length ? (
                  'diubah dari rencana'
                ) : (
                  'isi beban & rep'
                )}
              </p>
            )}
            {r.on && r.open && (
              <>
                <div className="mt-2 grid gap-1.5">
                  {r.sets.map((s, k) => {
                    const name = `${r.item.ex.name} set ${k + 1}`
                    return (
                      <div key={k} className="flex items-center gap-1.5 text-[13px]">
                        <button
                          type="button"
                          role="checkbox"
                          aria-checked={s.done}
                          aria-label={`${name} selesai`}
                          onClick={() => update(i, { sets: r.sets.map((x, j) => (j === k ? { ...x, done: !x.done } : x)) })}
                          className={`grid size-7 shrink-0 place-items-center rounded-full border ${s.done ? 'border-transparent bg-ok text-bg' : 'border-line text-faint'}`}
                        >
                          <Check size={14} aria-hidden="true" />
                        </button>
                        <Stepper
                          label={`${name} beban kg`}
                          value={s.kg}
                          width="w-[4.5rem]"
                          onChange={(kg) => update(i, { sets: carryKg(r.sets, k, kg) })}
                        />
                        <span className="text-xs text-muted">×</span>
                        <Stepper
                          label={`${name} repetisi`}
                          value={s.reps}
                          width="w-12"
                          integer
                          onChange={(reps) => setSet(i, k, { reps })}
                        />
                        <button
                          type="button"
                          aria-pressed={s.warmup}
                          aria-label={`${name} pemanasan`}
                          title="Pemanasan: tidak ikut e1RM & progresi"
                          onClick={() => setSet(i, k, { warmup: !s.warmup, done: s.done })}
                          className={`grid size-7 shrink-0 place-items-center rounded-full border text-[11px] font-semibold ${s.warmup ? 'border-transparent bg-uang text-bg' : 'border-line text-faint'}`}
                        >
                          W
                        </button>
                      </div>
                    )
                  })}
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    className="btn-ghost p-1.5"
                    onClick={() => update(i, { sets: [...r.sets, nextSet(r.sets[r.sets.length - 1])] })}
                    aria-label="Tambah set"
                  >
                    <Plus size={15} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className="btn-ghost p-1.5"
                    disabled={r.sets.length <= 1}
                    onClick={() => update(i, { sets: r.sets.slice(0, -1) })}
                    aria-label="Kurangi set"
                  >
                    <Minus size={15} aria-hidden="true" />
                  </button>
                  <label className="flex items-center gap-1.5 text-xs text-muted">
                    <input
                      type="checkbox"
                      className="size-3.5 accent-current"
                      checked={r.perSide}
                      onChange={(e) => update(i, { perSide: e.target.checked })}
                    />
                    per sisi
                  </label>
                  {lastOf(r) && (
                    <button type="button" className="btn-ghost ml-auto border border-line px-2 py-1 text-xs" onClick={() => copyLast(i)}>
                      <History size={13} aria-hidden="true" /> terakhir
                    </button>
                  )}
                </div>
                <div role="radiogroup" aria-label={`Sisa rep set terakhir ${r.item.ex.name}`} className="mt-2 flex items-center gap-2">
                  <span className="text-xs text-muted">Sisa rep (RIR)</span>
                  <span className="ml-auto flex rounded-full bg-surface-2 p-[3px]">
                    {RIRS.map(([v, label]) => (
                      <button
                        key={v}
                        type="button"
                        role="radio"
                        aria-checked={r.rir === v}
                        title={FEEL_LABELS[feelFromRir(v)]}
                        onClick={() => update(i, { rir: r.rir === v ? null : v })}
                        className={`rounded-full px-2.5 py-1 text-xs ${r.rir === v ? 'bg-surface text-text shadow-sm' : 'text-muted'}`}
                      >
                        {label}
                      </button>
                    ))}
                  </span>
                </div>
              </>
            )}
          </div>
        )
      })}
      <label>
        <span className="label">Catatan (opsional)</span>
        <input className="field" value={note} onChange={(e) => setNote(e.target.value)} placeholder="mis. bahu agak kaku" maxLength={200} />
        {phi && <span className="mt-1 block text-xs text-danger">Mirip identitas pasien ({phi}).</span>}
      </label>
      <button type="button" className="btn-primary w-full py-3" disabled={!entries.length || !!phi} onClick={() => void save()}>
        Simpan sesi{entries.length ? ` (${entries.length} gerakan)` : ''}
      </button>
    </div>
  )
}

/** Isian angka dengan tombol − / + (beban ±2,5 kg, rep ±1). Mengetik langsung tetap bisa. */
function Stepper({
  label,
  value,
  width,
  integer,
  onChange,
}: {
  label: string
  value: number
  width: string
  integer?: boolean
  onChange: (v: number) => void
}) {
  const bump = (dir: 1 | -1) => onChange(integer ? Math.max(0, value + dir) : stepKg(value, dir))
  return (
    <span className="flex items-center">
      <button type="button" className="btn-ghost p-1" onClick={() => bump(-1)} aria-label={`Kurangi ${label}`}>
        <Minus size={14} aria-hidden="true" />
      </button>
      <input
        className={`field ${width} px-1 py-1.5 text-center tabular-nums`}
        inputMode={integer ? 'numeric' : 'decimal'}
        value={value || ''}
        onChange={(e) => {
          const n = Number(e.target.value.replace(',', '.')) || 0
          onChange(integer ? Math.round(n) : n)
        }}
        aria-label={label}
      />
      <button type="button" className="btn-ghost p-1" onClick={() => bump(1)} aria-label={`Tambah ${label}`}>
        <Plus size={14} aria-hidden="true" />
      </button>
    </span>
  )
}
