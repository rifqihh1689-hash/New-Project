import { useMemo, useState } from 'react'
import { X } from 'lucide-react'
import { useToast } from '../../components/toast-context'
import { recapMessage, saveRecap, undoRecap } from '../../db/training'
import { detectPatientIdentity } from '../../domain/phi'
import { MUSCLE_LABELS } from '../../domain/exerciseCatalog'
import { buildRecap, NEW_EXERCISE, previewFromParsed, rowProblem, type PreviewRow } from '../../domain/recap'
import { parseWorkoutText } from '../../domain/workoutParse'
import type { Exercise, Muscle, TrainingSplit } from '../../types'

const KIND_LABEL: Record<PreviewRow['matchKind'], string | null> = {
  exact: null,
  alias: null,
  fuzzy: 'mirip, cek ya',
  katalog: 'dari katalog',
  none: 'gerakan baru',
}

/** Tempel catatan latihan → pratinjau yang bisa diedit → simpan sebagai satu sesi beban. */
export function PasteRecap({
  exercises,
  date,
  day,
  assign,
  onClose,
}: {
  exercises: Exercise[]
  date: string
  day?: string
  /** Program sudah diatur: gerakan baru masuk hari sesi ini. */
  assign?: { split: TrainingSplit; day: string }
  onClose: () => void
}) {
  const toast = useToast()
  const active = useMemo(() => exercises.filter((e) => !e.archived), [exercises])
  const [text, setText] = useState('')
  const [edits, setEdits] = useState<Record<number, Partial<PreviewRow>>>({})
  const base = useMemo(() => previewFromParsed(parseWorkoutText(text), exercises), [text, exercises])
  const rows = base.map((r, i) => ({ ...r, ...edits[i] }))
  const edit = (i: number, change: Partial<PreviewRow>) => setEdits((e) => ({ ...e, [i]: { ...e[i], ...change } }))
  const live = rows.filter((r) => !r.skip)
  const problems = live.map((r) => rowProblem(r))
  const phi = live.map((r) => (r.choice === NEW_EXERCISE ? detectPatientIdentity(r.newName) : null)).find(Boolean)
  const ready = live.length > 0 && problems.every((p) => !p) && !phi
  const save = async () => {
    try {
      const { entries, created } = buildRecap(rows, exercises, undefined, assign)
      const out = await saveRecap({ date, day, entries, created })
      toast({
        message: recapMessage(out, entries.length),
        action: { label: 'Urungkan', onClick: () => void undoRecap(out) },
      })
      onClose()
    } catch (e) {
      toast({ message: (e as Error).message, tone: 'error' })
    }
  }
  return (
    <div className="grid gap-3">
      <label>
        <span className="label">Tempel catatan latihan</span>
        <textarea
          className="field min-h-[110px] resize-y"
          value={text}
          onChange={(e) => {
            setText(e.target.value)
            setEdits({})
          }}
          placeholder="lying leg curl 54 kg 8 reps 2 set. leg extension 68 kg 8 reps 2 set. leg raises 8 reps body weight 3 set"
          aria-label="Catatan latihan"
          autoFocus
        />
      </label>
      {text.trim() && !rows.length && (
        <p className="text-xs text-muted">Belum ada gerakan yang terbaca. Tulis nama gerakan, lalu beban, rep, dan set.</p>
      )}
      {rows.map((r, i) => {
        const problem = r.skip ? null : rowProblem(r)
        const note = KIND_LABEL[r.matchKind]
        return (
          <div key={i} className={`rounded-xl border p-3 ${r.skip ? 'border-line opacity-50' : problem ? 'border-danger' : 'border-line'}`}>
            <div className="flex items-center gap-2">
              <select
                className="field min-w-0 flex-1 py-1.5"
                value={r.choice}
                onChange={(e) => edit(i, { choice: e.target.value })}
                aria-label={`Gerakan baris ${i + 1}`}
              >
                {active.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.name}
                  </option>
                ))}
                <option value={NEW_EXERCISE}>＋ Gerakan baru…</option>
              </select>
              <button
                type="button"
                className="btn-ghost p-1.5"
                onClick={() => edit(i, { skip: !r.skip })}
                aria-label={r.skip ? `Pakai lagi baris ${i + 1}` : `Buang baris ${i + 1}`}
                aria-pressed={r.skip}
              >
                <X size={15} aria-hidden="true" />
              </button>
            </div>
            {note && !r.skip && <p className="mt-1 text-xs text-faint">{note}</p>}
            {r.choice === NEW_EXERCISE && !r.skip && (
              <div className="mt-2 grid grid-cols-2 gap-2">
                <input
                  className="field py-1.5"
                  value={r.newName}
                  maxLength={60}
                  onChange={(e) => edit(i, { newName: e.target.value })}
                  aria-label={`Nama gerakan baru baris ${i + 1}`}
                />
                <select
                  className="field py-1.5"
                  value={r.newMuscle}
                  onChange={(e) => edit(i, { newMuscle: e.target.value as Muscle })}
                  aria-label={`Grup otot baris ${i + 1}`}
                >
                  {(Object.keys(MUSCLE_LABELS) as Muscle[]).map((m) => (
                    <option key={m} value={m}>
                      {MUSCLE_LABELS[m]}
                    </option>
                  ))}
                </select>
              </div>
            )}
            {!r.skip && (
              <div className="mt-2 flex flex-wrap items-center gap-2 text-[13px]">
                <input
                  className="field w-20 py-1.5 text-right"
                  inputMode="decimal"
                  value={r.kg}
                  onChange={(e) => edit(i, { kg: e.target.value })}
                  aria-label={`Beban kg baris ${i + 1}`}
                />
                <span className="text-xs text-muted">kg ×</span>
                <input
                  className="field w-14 py-1.5 text-right"
                  inputMode="numeric"
                  value={r.reps}
                  onChange={(e) => edit(i, { reps: e.target.value })}
                  aria-label={`Rep baris ${i + 1}`}
                />
                <span className="text-xs text-muted">rep ×</span>
                <input
                  className="field w-12 py-1.5 text-right"
                  inputMode="numeric"
                  value={r.sets}
                  onChange={(e) => edit(i, { sets: e.target.value })}
                  aria-label={`Set baris ${i + 1}`}
                />
                <span className="text-xs text-muted">set</span>
                <label className="ml-auto flex items-center gap-1.5 text-xs text-muted">
                  <input
                    type="checkbox"
                    className="size-4 accent-current"
                    checked={r.perSide}
                    onChange={(e) => edit(i, { perSide: e.target.checked })}
                  />
                  per sisi
                </label>
              </div>
            )}
            {problem && <p className="mt-1 text-xs text-danger">{problem}</p>}
          </div>
        )
      })}
      {phi && <p className="text-xs text-danger">Nama gerakan mirip identitas pasien ({phi}).</p>}
      <button type="button" className="btn-primary w-full py-3" disabled={!ready} onClick={() => void save()}>
        Simpan sesi{live.length ? ` (${live.length} gerakan)` : ''}
      </button>
    </div>
  )
}
