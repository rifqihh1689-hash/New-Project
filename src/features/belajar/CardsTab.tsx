import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useMemo, useState } from 'react'
import { ImagePlus, Image as ImageIcon, Plus, X } from 'lucide-react'
import { useToday } from '../../app/useToday'
import { Limited } from '../../components/Limited'
import { BulkDelete, BulkSelect, SelectBar, SelectToggle } from '../../components/SelectBar'
import { SelectBox } from '../../components/SelectBox'
import { Sheet } from '../../components/Sheet'
import { useToast } from '../../components/toast-context'
import { deleteCard, deleteCards, gradeCard, restoreCard, restoreCards, saveCard, setCardsSystem } from '../../db/cards'
import { db } from '../../db/db'
import { cardStats, dueQueue, GRADES, intervalLabel, schedule, type Grade } from '../../domain/srs'
import { shrinkImage } from '../../lib/image'
import { useSelection } from '../../lib/selection'
import { STUDY_SYSTEMS } from '../../domain/study'
import { formatDateShort } from '../../domain/time'
import type { Flashcard } from '../../types'
import { RollingNumber } from '../../components/RollingNumber'

const SESSION = 20

/** Gambar dari Blob; URL dicabut saat tidak dipakai. */
function BlobImg({ blob, className }: { blob: Blob; className?: string }) {
  const url = useMemo(() => URL.createObjectURL(blob), [blob])
  useEffect(() => () => URL.revokeObjectURL(url), [url])
  return <img src={url} alt="" className={className ?? 'mt-3 max-h-64 w-full rounded-xl object-contain'} />
}

function Review({ queue, today, onDone }: { queue: Flashcard[]; today: string; onDone: () => void }) {
  const toast = useToast()
  const [i, setI] = useState(0)
  const [shown, setShown] = useState(false)
  const [done, setDone] = useState(0)
  const card = queue[i]
  if (!card)
    return (
      <section className="card text-center">
        <h2 className="font-serif text-[22px]">Selesai</h2>
        <p className="mt-1 text-[13px] text-muted">{done} kartu diulas. Kartu berikutnya muncul sesuai jadwal.</p>
        <button type="button" className="btn-primary mt-4" onClick={onDone}>
          Kembali
        </button>
      </section>
    )
  const grade = async (g: Grade) => {
    const prev = await gradeCard(card.id, g, today)
    setDone((n) => n + 1)
    setShown(false)
    setI((n) => n + 1)
    if (prev) toast({ message: 'Tersimpan.', duration: 3000, action: { label: 'Urungkan', onClick: () => void restoreCard(prev) } })
  }
  return (
    <section className="card">
      <div className="mb-2 flex items-center justify-between text-xs text-muted">
        <span>
          Kartu {i + 1} dari {queue.length}
          {card.system ? ` · ${card.system}` : ''}
        </span>
        <button type="button" className="underline-offset-2 hover:underline" onClick={onDone}>
          Berhenti
        </button>
      </div>
      <div className="min-h-[120px] rounded-2xl border border-line bg-surface-2 p-4 text-[16px] leading-relaxed whitespace-pre-line">
        {card.front}
        {card.frontImage && <BlobImg blob={card.frontImage} />}
      </div>
      {shown ? (
        <>
          <div className="mt-2 min-h-[80px] rounded-2xl border border-line p-4 text-[15px] leading-relaxed whitespace-pre-line text-muted">
            {card.back}
            {card.backImage && <BlobImg blob={card.backImage} />}
          </div>
          <div className="mt-3 grid grid-cols-4 gap-1.5">
            {GRADES.map(({ grade: g, label }) => (
              <button key={g} type="button" className="btn-ghost flex-col border border-line py-2" onClick={() => void grade(g)}>
                <span className="text-[13.5px] font-medium">{label}</span>
                <span className="text-[11px] text-faint">{intervalLabel(schedule(card, g).interval)}</span>
              </button>
            ))}
          </div>
        </>
      ) : (
        <button type="button" className="btn-primary mt-3 w-full py-3" onClick={() => setShown(true)}>
          Tampilkan jawaban
        </button>
      )}
    </section>
  )
}

interface Draft {
  id?: string
  front: string
  back: string
  system: string
  frontImage?: Blob
  backImage?: Blob
  imageHint?: string
}

function ImagePicker({ label, blob, onChange }: { label: string; blob?: Blob; onChange: (b: Blob | undefined) => void }) {
  const toast = useToast()
  const pick = async (file?: File) => {
    if (!file) return
    try {
      onChange(await shrinkImage(file))
    } catch (e) {
      toast({ message: (e as Error).message, tone: 'error' })
    }
  }
  return (
    <div>
      {blob && (
        <div className="relative">
          <BlobImg blob={blob} className="max-h-48 w-full rounded-xl border border-line object-contain" />
          <button
            type="button"
            className="absolute top-1.5 right-1.5 rounded-full bg-surface p-1 shadow"
            aria-label={`Hapus ${label.toLowerCase()}`}
            onClick={() => onChange(undefined)}
          >
            <X size={14} aria-hidden="true" />
          </button>
        </div>
      )}
      <label className="btn-ghost mt-1 inline-flex cursor-pointer items-center gap-1.5 border border-line">
        <ImagePlus size={15} aria-hidden="true" /> {blob ? `Ganti ${label.toLowerCase()}` : label}
        <input type="file" accept="image/*" className="sr-only" aria-label={label} onChange={(e) => void pick(e.target.files?.[0])} />
      </label>
    </div>
  )
}

function CardForm({ draft, today, onClose }: { draft: Draft; today: string; onClose: () => void }) {
  const toast = useToast()
  const [d, setD] = useState(draft)
  const save = async (again: boolean) => {
    try {
      await saveCard(
        {
          id: d.id,
          front: d.front,
          back: d.back,
          system: d.system,
          frontImage: d.frontImage ?? null,
          backImage: d.backImage ?? null,
        },
        today,
      )
      if (again) setD({ ...d, id: undefined, front: '', back: '', frontImage: undefined, backImage: undefined, imageHint: undefined })
      else onClose()
    } catch (e) {
      toast({ message: (e as Error).message, tone: 'error' })
    }
  }
  const remove = async () => {
    if (!d.id) return
    const row = await deleteCard(d.id)
    onClose()
    if (row) toast({ message: 'Kartu dihapus.', action: { label: 'Urungkan', onClick: () => void restoreCard(row) } })
  }
  const ok = !!d.front.trim() && !!d.back.trim()
  return (
    <div className="grid gap-3">
      <textarea
        className="field min-h-[90px] resize-y"
        value={d.front}
        autoFocus
        maxLength={600}
        onChange={(e) => setD({ ...d, front: e.target.value })}
        placeholder="Depan: pertanyaan atau konsep. Tanpa identitas pasien."
        aria-label="Sisi depan"
      />
      <textarea
        className="field min-h-[90px] resize-y"
        value={d.back}
        maxLength={1200}
        onChange={(e) => setD({ ...d, back: e.target.value })}
        placeholder="Belakang: jawaban dan alasannya."
        aria-label="Sisi belakang"
      />
      {d.imageHint && <p className="text-xs text-muted">Perlu gambar: {d.imageHint}</p>}
      <ImagePicker label="Gambar depan" blob={d.frontImage} onChange={(b) => setD({ ...d, frontImage: b })} />
      <ImagePicker label="Gambar belakang" blob={d.backImage} onChange={(b) => setD({ ...d, backImage: b })} />
      <select className="field" value={d.system} onChange={(e) => setD({ ...d, system: e.target.value })} aria-label="Sistem">
        <option value="">Tanpa sistem</option>
        {STUDY_SYSTEMS.map((s) => (
          <option key={s}>{s}</option>
        ))}
      </select>
      <div className="flex flex-wrap gap-2">
        {d.id && (
          <button type="button" className="btn-ghost border border-line" onClick={() => void remove()}>
            Hapus
          </button>
        )}
        {!d.id && (
          <button type="button" className="btn-ghost border border-line" disabled={!ok} onClick={() => void save(true)}>
            Simpan & tambah lagi
          </button>
        )}
        <button type="button" className="btn-primary flex-1 py-3" disabled={!ok} onClick={() => void save(false)}>
          Simpan
        </button>
      </div>
    </div>
  )
}

const NO_CARDS: Flashcard[] = []

export function CardsTab() {
  const today = useToday()
  const toast = useToast()
  const cards = useLiveQuery(() => db.flashcards.toArray(), [])
  const sel = useSelection(cards ?? NO_CARDS)
  const [queue, setQueue] = useState<Flashcard[] | null>(null)
  const [editing, setEditing] = useState<Draft | null>(null)
  if (!cards) return null
  const stats = cardStats(cards, today)
  const sorted = [...cards].sort((a, b) => a.due.localeCompare(b.due) || a.front.localeCompare(b.front))
  const blank: Draft = { front: '', back: '', system: '' }
  const removeSelected = async () => {
    const rows = await deleteCards(sel.ids)
    sel.exit()
    toast({
      message: `${rows.length} kartu dihapus.`,
      duration: 8000,
      action: { label: 'Urungkan', onClick: () => void restoreCards(rows) },
    })
  }
  const changeSystem = async (system: string) => {
    const before = await setCardsSystem(sel.ids, system)
    sel.exit()
    toast({
      message: `${before.length} kartu: sistem ${system || 'dikosongkan'}.`,
      duration: 8000,
      action: { label: 'Urungkan', onClick: () => void restoreCards(before) },
    })
  }
  return (
    <>
      {queue ? (
        <div className="mt-3">
          <Review queue={queue} today={today} onDone={() => setQueue(null)} />
        </div>
      ) : (
        <>
          <section className="card mt-3">
            <div className="flex items-end justify-between gap-3">
              <div>
                <div className="text-xs text-muted">Jatuh tempo hari ini</div>
                <div className="text-[28px] font-semibold tabular-nums">
                  <RollingNumber value={stats.due} format={(n) => String(Math.round(n))} />
                </div>
                <p className="text-xs text-muted">
                  {stats.total} kartu · {stats.fresh} baru · {stats.mature} sudah mapan (≥ 21 hari)
                </p>
              </div>
              <button type="button" className="btn-primary" disabled={!stats.due} onClick={() => setQueue(dueQueue(cards, today, SESSION))}>
                {stats.due ? `Mulai ulas${stats.due > SESSION ? ` ${SESSION}` : ''}` : 'Tidak ada'}
              </button>
            </div>
            {stats.due > SESSION && (
              <p className="mt-2 text-xs text-faint">Sesi dibatasi {SESSION} kartu supaya ringan; sisanya bisa lanjut setelahnya.</p>
            )}
          </section>
          <section className="card mt-3">
            <h2 className="card-title">
              Semua kartu <span className="text-[13px] font-medium text-faint">{cards.length}</span>
              <span className="ml-auto flex items-center gap-2">
                <SelectToggle sel={sel} total={cards.length} />
                <button type="button" className="btn-primary -my-1 py-1.5" onClick={() => setEditing(blank)}>
                  <Plus size={15} aria-hidden="true" /> Kartu
                </button>
              </span>
            </h2>
            {!cards.length && (
              <p className="text-[13px] text-muted">
                Belum ada kartu. Tulis sendiri, atau centang "buat kartu" saat mencatat soal yang salah di tab Soal: kesalahan jadi bahan
                ulasan.
              </p>
            )}
            <Limited items={sorted}>
              {(list) => (
                <ul>
                  {list.map((c) => (
                    <li key={c.id}>
                      <button
                        type="button"
                        onClick={() =>
                          sel.active
                            ? sel.toggle(c.id)
                            : setEditing({
                                id: c.id,
                                front: c.front,
                                back: c.back,
                                system: c.system ?? '',
                                frontImage: c.frontImage,
                                backImage: c.backImage,
                                imageHint: c.imageHint,
                              })
                        }
                        aria-pressed={sel.active ? sel.has(c.id) : undefined}
                        className="flex w-full items-start gap-2 border-t border-line py-2 text-left text-[13.5px] first:border-t-0"
                      >
                        {sel.active && <SelectBox checked={sel.has(c.id)} />}
                        <span className="min-w-0 flex-1">
                          <span className="line-clamp-2">{c.front}</span>
                          <span className="block text-xs text-muted">
                            {c.system ? `${c.system} · ` : ''}
                            {c.source === 'salah' ? 'dari soal salah · ' : ''}
                            {c.frontImage || c.backImage ? (
                              <ImageIcon size={12} className="mr-1 inline" aria-label="Ada gambar" />
                            ) : c.imageHint ? (
                              'perlu gambar · '
                            ) : null}
                            {c.due <= today ? 'jatuh tempo' : `ulas ${formatDateShort(c.due)}`}
                          </span>
                        </span>
                        {c.lapses > 0 && <span className="shrink-0 text-xs text-danger">{c.lapses}× lupa</span>}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </Limited>
          </section>
          <SelectBar sel={sel} total={cards.length}>
            <BulkSelect
              count={sel.count}
              label="Ganti sistem"
              options={[{ value: '__kosong', label: '(tanpa sistem)' }, ...STUDY_SYSTEMS.map((x) => ({ value: x, label: x }))]}
              onPick={(v) => void changeSystem(v)}
            />
            <BulkDelete count={sel.count} onConfirm={() => void removeSelected()} />
          </SelectBar>
        </>
      )}
      <Sheet open={!!editing} title={editing?.id ? 'Ubah kartu' : 'Kartu baru'} onClose={() => setEditing(null)}>
        {editing && <CardForm key={editing.id ?? 'baru'} draft={editing} today={today} onClose={() => setEditing(null)} />}
      </Sheet>
    </>
  )
}
