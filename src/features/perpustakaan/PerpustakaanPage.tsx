import { useLiveQuery } from 'dexie-react-hooks'
import { ChevronDown, ExternalLink, Library, Plus, Search } from 'lucide-react'
import { useMemo, useState } from 'react'
import { PageTop } from '../../components/PageTop'
import { BulkDelete, SelectBar, SelectToggle } from '../../components/SelectBar'
import { SelectBox } from '../../components/SelectBox'
import { Sheet } from '../../components/Sheet'
import { useToast } from '../../components/toast-context'
import { db } from '../../db/db'
import { deleteBook, deleteBooks, restoreBook, restoreBooks, saveBook, type BookInput } from '../../db/library'
import { BOOK_TYPES, driveLink, filterBooks, groupBooks, isDriveId, safeLink, sizeLabel, type BookGrouping } from '../../domain/library'
import { STUDY_SYSTEMS } from '../../domain/study'
import { useSelection } from '../../lib/selection'
import type { Book } from '../../types'

const NO_BOOKS: Book[] = []
const GROUPINGS: { value: BookGrouping; label: string }[] = [
  { value: 'sistem', label: 'Per sistem' },
  { value: 'stase', label: 'Per stase' },
  { value: 'jenis', label: 'Per jenis' },
  { value: 'semua', label: 'Semua' },
]

function BookForm({ draft, rotations, onClose }: { draft: BookInput; rotations: string[]; onClose: () => void }) {
  const toast = useToast()
  const [d, setD] = useState({ ...draft, sizeText: draft.sizeMb != null ? String(draft.sizeMb) : '' })
  const link = safeLink(d.link) ?? (isDriveId(d.driveId ?? '') ? driveLink(d.driveId!) : '')
  const ok = !!d.title.trim() && !!link
  const save = async () => {
    try {
      const size = d.sizeText.trim() ? Number(d.sizeText.replace(',', '.')) : undefined
      await saveBook({ ...d, link, sizeMb: size != null && Number.isFinite(size) && size >= 0 ? size : undefined })
      onClose()
    } catch (e) {
      toast({ message: (e as Error).message, tone: 'error' })
    }
  }
  const remove = async () => {
    if (!d.id) return
    const row = await deleteBook(d.id)
    onClose()
    if (row) toast({ message: 'Buku dihapus dari katalog.', action: { label: 'Urungkan', onClick: () => void restoreBook(row) } })
  }
  return (
    <div className="grid gap-3">
      <input
        className="field"
        value={d.title}
        autoFocus={!d.id}
        maxLength={200}
        onChange={(e) => setD({ ...d, title: e.target.value })}
        placeholder="Judul buku"
        aria-label="Judul"
      />
      <input
        className="field"
        value={d.link}
        onChange={(e) => setD({ ...d, link: e.target.value })}
        placeholder="Tautan Drive (https://…)"
        aria-label="Tautan"
        inputMode="url"
      />
      <div className="grid grid-cols-2 gap-2">
        <select className="field" value={d.type} onChange={(e) => setD({ ...d, type: e.target.value as Book['type'] })} aria-label="Jenis">
          {BOOK_TYPES.map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
        <input
          className="field"
          value={d.sizeText}
          onChange={(e) => setD({ ...d, sizeText: e.target.value })}
          placeholder="Ukuran (MB)"
          aria-label="Ukuran MB"
          inputMode="decimal"
        />
      </div>
      <select className="field" value={d.system ?? ''} onChange={(e) => setD({ ...d, system: e.target.value })} aria-label="Sistem">
        <option value="">Tanpa sistem</option>
        {STUDY_SYSTEMS.map((s) => (
          <option key={s}>{s}</option>
        ))}
      </select>
      <input
        className="field"
        list="stase-buku"
        value={d.rotation ?? ''}
        maxLength={60}
        onChange={(e) => setD({ ...d, rotation: e.target.value })}
        placeholder="Stase (mis. Ortopedi)"
        aria-label="Stase"
      />
      <datalist id="stase-buku">
        {rotations.map((r) => (
          <option key={r} value={r} />
        ))}
      </datalist>
      <div className="flex flex-wrap gap-2">
        {d.id && (
          <button type="button" className="btn-ghost border border-line" onClick={() => void remove()}>
            Hapus
          </button>
        )}
        <button type="button" className="btn-primary flex-1 py-3" disabled={!ok} onClick={() => void save()}>
          Simpan
        </button>
      </div>
    </div>
  )
}

function BookRow({ b, sel, onEdit }: { b: Book; sel: ReturnType<typeof useSelection>; onEdit: () => void }) {
  const meta = [b.type, b.system, b.rotation, sizeLabel(b.sizeMb)].filter(Boolean).join(' · ')
  if (sel.active)
    return (
      <button
        type="button"
        onClick={() => sel.toggle(b.id)}
        aria-pressed={sel.has(b.id)}
        className="flex w-full items-start gap-2 border-t border-line py-2 text-left text-[13.5px] first:border-t-0"
      >
        <SelectBox checked={sel.has(b.id)} />
        <span className="min-w-0 flex-1">
          <span className="line-clamp-2">{b.title}</span>
          <span className="block text-xs text-muted">{meta}</span>
        </span>
      </button>
    )
  return (
    <div className="flex items-start gap-1 border-t border-line first:border-t-0">
      <a
        href={b.link}
        target="_blank"
        rel="noopener noreferrer"
        className="flex min-w-0 flex-1 items-start gap-2 py-2 text-[13.5px]"
        aria-label={`Buka ${b.title} di Drive`}
      >
        <span className="min-w-0 flex-1">
          <span className="line-clamp-2">{b.title}</span>
          <span className="block text-xs text-muted">{meta}</span>
        </span>
        <ExternalLink size={14} className="mt-1 shrink-0 text-faint" aria-hidden="true" />
      </a>
      <button type="button" className="btn-ghost shrink-0 px-2 py-2 text-xs" onClick={onEdit} aria-label={`Ubah ${b.title}`}>
        Ubah
      </button>
    </div>
  )
}

export function PerpustakaanPage() {
  const toast = useToast()
  const books = useLiveQuery(() => db.books.toArray(), []) ?? NO_BOOKS
  const [query, setQuery] = useState('')
  const [system, setSystem] = useState('')
  const [rotation, setRotation] = useState('')
  const [type, setType] = useState('')
  const [by, setBy] = useState<BookGrouping>('sistem')
  const [editing, setEditing] = useState<BookInput | null>(null)
  const shown = useMemo(() => filterBooks(books, { query, system, rotation, type }), [books, query, system, rotation, type])
  const groups = useMemo(() => groupBooks(shown, by), [shown, by])
  const sel = useSelection(shown)
  const systems = useMemo(
    () => [...new Set(books.flatMap((b) => (b.system ? [b.system] : [])))].sort((a, b) => a.localeCompare(b, 'id')),
    [books],
  )
  const rotations = useMemo(
    () => [...new Set(books.flatMap((b) => (b.rotation ? [b.rotation] : [])))].sort((a, b) => a.localeCompare(b, 'id')),
    [books],
  )
  const filtered = !!(query || system || rotation || type)
  const removeSelected = async () => {
    const rows = await deleteBooks(sel.ids)
    sel.exit()
    toast({
      message: `${rows.length} buku dihapus dari katalog.`,
      duration: 8000,
      action: { label: 'Urungkan', onClick: () => void restoreBooks(rows) },
    })
  }
  const blank: BookInput = { title: '', link: '', type: 'buku ajar', system: '', rotation: rotation || '' }
  return (
    <>
      <PageTop title="Perpustakaan" />
      <h1 className="mt-4 text-[26px] font-semibold tracking-tight md:hidden">Perpustakaan</h1>
      <p className="mt-2 max-w-[640px] text-[13px] text-muted md:mt-3">
        Katalog buku ajar dari Google Drive. Berkasnya tetap di Drive; ketuk judul untuk membukanya. Minta Claude mengimpor katalog lewat
        Usulan.
      </p>
      <section className="mt-3 flex flex-wrap items-center gap-2">
        <label className="relative min-w-[200px] flex-1">
          <Search size={15} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-faint" aria-hidden="true" />
          <input
            className="field pl-9"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Cari judul, sistem, stase"
            aria-label="Cari buku"
          />
        </label>
        <SelectToggle sel={sel} total={shown.length} />
        <button type="button" className="btn-primary" onClick={() => setEditing(blank)}>
          <Plus size={15} aria-hidden="true" /> Buku
        </button>
      </section>
      {books.length > 0 && (
        <>
          <div className="mt-3 grid grid-cols-3 gap-2">
            <select className="field" value={system} onChange={(e) => setSystem(e.target.value)} aria-label="Saring sistem">
              <option value="">Sistem</option>
              {systems.map((s) => (
                <option key={s}>{s}</option>
              ))}
              {books.some((b) => !b.system) && <option value="__kosong">Tanpa sistem</option>}
            </select>
            <select className="field" value={rotation} onChange={(e) => setRotation(e.target.value)} aria-label="Saring stase">
              <option value="">Stase</option>
              {rotations.map((s) => (
                <option key={s}>{s}</option>
              ))}
              {books.some((b) => !b.rotation) && <option value="__kosong">Tanpa stase</option>}
            </select>
            <select className="field" value={type} onChange={(e) => setType(e.target.value)} aria-label="Saring jenis">
              <option value="">Jenis</option>
              {BOOK_TYPES.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </div>
          <div role="tablist" aria-label="Kelompok" className="mt-3 flex w-fit gap-1 rounded-full bg-surface-2 p-[3px]">
            {GROUPINGS.map((g) => (
              <button
                key={g.value}
                type="button"
                role="tab"
                aria-selected={by === g.value}
                onClick={() => setBy(g.value)}
                className={`shrink-0 rounded-full px-3 py-1.5 text-[13px] ${by === g.value ? 'bg-surface text-text shadow-sm' : 'text-muted'}`}
              >
                {g.label}
              </button>
            ))}
          </div>
        </>
      )}
      {!books.length && (
        <section className="card mt-3">
          <h2 className="card-title">
            <Library size={17} aria-hidden="true" /> Belum ada buku
          </h2>
          <p className="text-[13px] text-muted">
            Tambah satu per satu, atau minta Claude mengimpor katalog folder Drive (judul, sistem, stase, jenis, tautan) lewat connector
            Levelo; hasilnya masuk ke Usulan dulu.
          </p>
        </section>
      )}
      {books.length > 0 && !shown.length && (
        <p className="mt-4 text-[13px] text-muted">Tidak ada buku yang cocok{filtered ? ' dengan pencarian/saringan ini' : ''}.</p>
      )}
      <p className="mt-3 text-xs text-faint" aria-live="polite">
        {books.length ? `${shown.length}${filtered ? ` dari ${books.length}` : ''} buku` : ''}
      </p>
      <div className="mt-1 grid grid-cols-1 items-start gap-3 lg:grid-cols-2">
        {groups.map((g) => (
          <details key={g.name} className="card group" open={groups.length === 1 || !!query || groups.length <= 3}>
            <summary className="flex cursor-pointer list-none items-center gap-2 font-semibold [&::-webkit-details-marker]:hidden">
              <span className="flex-1">{g.name}</span>
              <span className="text-[13px] font-medium text-faint tabular-nums">{g.books.length}</span>
              <ChevronDown size={16} className="text-faint transition-transform group-open:rotate-180" aria-hidden="true" />
            </summary>
            <ul className="mt-2">
              {g.books.map((b) => (
                <li key={b.id}>
                  <BookRow
                    b={b}
                    sel={sel}
                    onEdit={() =>
                      setEditing({
                        id: b.id,
                        title: b.title,
                        link: b.link,
                        type: b.type,
                        system: b.system ?? '',
                        rotation: b.rotation ?? '',
                        sizeMb: b.sizeMb,
                        driveId: b.driveId,
                      })
                    }
                  />
                </li>
              ))}
            </ul>
          </details>
        ))}
      </div>
      <SelectBar sel={sel} total={shown.length}>
        <BulkDelete count={sel.count} onConfirm={() => void removeSelected()} />
      </SelectBar>
      <Sheet open={!!editing} title={editing?.id ? 'Ubah buku' : 'Buku baru'} onClose={() => setEditing(null)}>
        {editing && <BookForm key={editing.id ?? 'baru'} draft={editing} rotations={rotations} onClose={() => setEditing(null)} />}
      </Sheet>
    </>
  )
}
