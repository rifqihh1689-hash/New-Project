import { ChevronDown, Inbox, Trash2 } from 'lucide-react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { routeHref } from '../../app/router'
import { useToday } from '../../app/useToday'
import { Limited } from '../../components/Limited'
import { BulkDelete, SelectBar, SelectToggle } from '../../components/SelectBar'
import { SelectBox } from '../../components/SelectBox'
import { PageTop } from '../../components/PageTop'
import { useToast } from '../../components/toast-context'
import { useMoneyRefs, type MoneyRefs } from '../../db/money'
import {
  approveMany,
  approveProposal,
  COMPACT_AFTER_DAYS,
  deleteProposal,
  deleteProposals,
  deleteRejectedProposals,
  loadProposals,
  previewProposal,
  rejectMany,
  rejectProposal,
  reopenProposal,
  restoreProposals,
  undoProposalEdits,
  useEditRefs,
} from '../../db/proposals'
import { roleLookup, useRoles } from '../../db/structure'
import { DAY_TYPE_LABELS } from '../../domain/dayType'
import { describeItem, itemLabel, type EditRefs } from '../../domain/importer'
import { categoryLookup } from '../../domain/money'
import { useSelection } from '../../lib/selection'
import type { Proposal, Role } from '../../types'

const when = (ms: number) =>
  new Date(ms).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

function Pending({
  p,
  roles,
  money,
  records,
  today,
  select,
}: {
  p: Proposal
  roles: Role[]
  money: MoneyRefs
  records: EditRefs
  today: string
  /** Mode Pilih: kartu diringkas jadi satu baris pilihan. */
  select?: { checked: boolean; onToggle: () => void }
}) {
  const toast = useToast()
  const role = roleLookup(roles)
  const cat = categoryLookup(money.categories)
  const rows = previewProposal(p, roles, today, money, records)
  // Item hapus tidak dicentang dari awal: harus sengaja dipilih.
  const [skipped, setSkipped] = useState<Set<number>>(() => new Set(rows.flatMap((r, i) => (r.item?.kind === 'hapus' ? [i] : []))))
  const usable = rows.map((r, i) => ({ r, i })).filter(({ r }) => r.item && !r.phi)
  const chosen = usable.filter(({ i }) => !skipped.has(i))
  if (select)
    return (
      <button
        type="button"
        onClick={select.onToggle}
        aria-pressed={select.checked}
        className={`card flex items-center gap-3 text-left ${select.checked ? 'bg-surface-2' : ''}`}
      >
        <SelectBox checked={select.checked} />
        <span className="min-w-0 flex-1">
          <span className="block font-medium">{p.summary || 'Usulan dari Claude'}</span>
          <span className="block text-xs text-muted">
            {usable.length} item · {when(p.createdAt)}
          </span>
        </span>
      </button>
    )
  const approve = async () => {
    try {
      const result = await approveProposal(p.id, today, new Set(chosen.map(({ i }) => i)))
      const edits = chosen.some(({ r }) => r.item?.kind === 'ubah' || r.item?.kind === 'hapus')
      toast({
        message: result,
        duration: edits ? 10000 : 6000,
        ...(edits ? { action: { label: 'Urungkan', onClick: () => void undoProposalEdits(p.id) } } : {}),
      })
    } catch (e) {
      toast({ message: (e as Error).message, tone: 'error' })
    }
  }
  const reject = async () => {
    await rejectProposal(p.id)
    toast({ message: 'Usulan ditolak.', action: { label: 'Urungkan', onClick: () => void reopenProposal(p.id) } })
  }
  return (
    <section className="card">
      <h2 className="card-title flex-wrap">
        <span className="flex-1">{p.summary || 'Usulan dari Claude'}</span>
        <span className="text-xs font-normal text-faint">{when(p.createdAt)}</span>
      </h2>
      <ul className="grid gap-1">
        {rows.map((r, i) => (
          <li key={i}>
            {r.item && !r.phi ? (
              <label className="flex items-start gap-2.5 rounded-lg px-1 py-1 text-[13.5px] hover:bg-surface-2">
                <input
                  type="checkbox"
                  className="mt-0.5 size-4 accent-current"
                  checked={!skipped.has(i)}
                  onChange={() =>
                    setSkipped((s) => {
                      const next = new Set(s)
                      if (next.has(i)) next.delete(i)
                      else next.add(i)
                      return next
                    })
                  }
                />
                <span className="flex-1">
                  <span
                    className={r.item.kind === 'hapus' ? 'font-medium text-danger' : r.item.kind === 'ubah' ? 'font-medium' : 'text-muted'}
                  >
                    {itemLabel(r.item)} ·{' '}
                  </span>
                  {r.item.kind === 'ritme' && <span className="text-muted">{DAY_TYPE_LABELS[r.item.dayType]} · </span>}
                  {describeItem(
                    r.item,
                    (id) => role(id).name,
                    (id) => cat(id).name,
                  )}
                  {r.item.kind === 'habit' && r.item.note && <span className="block text-xs text-muted">{r.item.note}</span>}
                </span>
              </label>
            ) : (
              <p className="px-1 py-1 text-[13px] text-danger">
                Item {r.line}: {r.phi ? `mirip identitas pasien (${r.phi}), tidak akan ditulis.` : r.error}
              </p>
            )}
          </li>
        ))}
      </ul>
      <div className="mt-3 flex gap-2">
        <button type="button" className="btn-ghost border border-line" onClick={() => void reject()}>
          Tolak
        </button>
        <button type="button" className="btn-primary flex-1" disabled={!chosen.length} onClick={() => void approve()}>
          Setujui {chosen.length} item
        </button>
      </div>
    </section>
  )
}

/** Riwayat disembunyikan di balik tombol; yang terbuka pun dibatasi 10 terbaru supaya tidak menumpuk. */
function History({ decided }: { decided: Proposal[] }) {
  const toast = useToast()
  const sel = useSelection(decided)
  const removeSelected = async () => {
    const rows = await deleteProposals(sel.ids)
    sel.exit()
    toast({
      message: `${rows.length} usulan dihapus dari riwayat.`,
      duration: 8000,
      action: { label: 'Urungkan', onClick: () => void restoreProposals(rows) },
    })
  }
  const [open, setOpen] = useState(false)
  const rejected = decided.filter((p) => p.status === 'ditolak').length
  const remove = async (id: string) => {
    const row = await deleteProposal(id)
    if (row) toast({ message: 'Dihapus dari riwayat.', action: { label: 'Urungkan', onClick: () => void restoreProposals([row]) } })
  }
  const removeRejected = async () => {
    const rows = await deleteRejectedProposals()
    if (rows.length)
      toast({
        message: `${rows.length} usulan ditolak dihapus.`,
        action: { label: 'Urungkan', onClick: () => void restoreProposals(rows) },
      })
  }
  return (
    <section className="card self-start lg:col-span-2">
      <button type="button" className="card-title w-full text-left" aria-expanded={open} onClick={() => setOpen(!open)}>
        Riwayat <span className="text-[13px] font-medium text-faint">{decided.length}</span>
        <ChevronDown size={16} aria-hidden="true" className={`ml-auto text-faint transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <>
          <div className="mb-1 flex flex-wrap items-center gap-2 text-xs text-faint">
            <span className="flex-1">
              Setelah {COMPACT_AFTER_DAYS} hari, rincian item dibuang otomatis; judul dan hasilnya tetap. Menghapus riwayat tidak
              membatalkan yang sudah diterapkan.
            </span>
            <SelectToggle sel={sel} total={decided.length} />
            {rejected > 0 && (
              <button type="button" className="btn-ghost border border-line px-2.5 py-1 text-xs" onClick={() => void removeRejected()}>
                Hapus yang ditolak ({rejected})
              </button>
            )}
          </div>
          <Limited items={decided} limit={10}>
            {(list) => (
              <ul>
                {list.map((p) => (
                  <li
                    key={p.id}
                    className="flex items-start gap-1 border-t border-line py-2 text-[13.5px] first:border-t-0"
                    onClick={sel.active ? () => sel.toggle(p.id) : undefined}
                  >
                    {sel.active && (
                      <button
                        type="button"
                        aria-pressed={sel.has(p.id)}
                        aria-label={`Pilih usulan: ${p.summary || 'usulan'}`}
                        className="mt-0.5 mr-1.5"
                      >
                        <SelectBox checked={sel.has(p.id)} />
                      </button>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex gap-2">
                        <span className="flex-1">{p.summary || 'Usulan dari Claude'}</span>
                        <span className={`text-xs ${p.status === 'disetujui' ? 'text-ok' : 'text-faint'}`}>{p.status}</span>
                      </div>
                      <div className="text-xs text-muted">
                        {p.decidedAt ? when(p.decidedAt) : ''}
                        {p.result ? ` · ${p.result}` : ''}
                      </div>
                    </div>
                    {!sel.active && p.revert && !p.undone && (
                      <button
                        type="button"
                        className="btn-ghost -my-0.5 shrink-0 border border-line px-2 py-1 text-xs"
                        aria-label={`Urungkan ubah/hapus: ${p.summary || 'usulan'}`}
                        onClick={() =>
                          void undoProposalEdits(p.id).then(
                            (ok) => ok && toast({ message: 'Ubah/hapus diurungkan; data kembali seperti semula.' }),
                          )
                        }
                      >
                        Urungkan
                      </button>
                    )}
                    {!sel.active && (
                      <button
                        type="button"
                        className="btn-ghost -my-0.5 shrink-0 p-1.5 text-faint"
                        aria-label={`Hapus dari riwayat: ${p.summary || 'usulan'}`}
                        onClick={() => void remove(p.id)}
                      >
                        <Trash2 size={14} aria-hidden="true" />
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Limited>
          <SelectBar sel={sel} total={decided.length}>
            <BulkDelete count={sel.count} onConfirm={() => void removeSelected()} />
          </SelectBar>
        </>
      )}
    </section>
  )
}

export function UsulanPage() {
  const today = useToday()
  const roles = useRoles()
  const money = useMoneyRefs()
  const records = useEditRefs()
  const list = useLiveQuery(loadProposals)
  const pending = list?.filter((p) => p.status === 'menunggu') ?? []
  const decided = list?.filter((p) => p.status !== 'menunggu') ?? []
  const toast = useToast()
  const sel = useSelection(pending)
  const approveSelected = async () => {
    const { done, failed, review } = await approveMany(sel.ids, today)
    sel.exit()
    toast({
      message: `${done} usulan disetujui${failed ? `, ${failed} gagal` : ''}${review ? `; ${review} berisi hapus (tinjau satu per satu)` : ''}.`,
      duration: review ? 9000 : 6000,
      tone: failed || review ? 'warning' : 'success',
    })
  }
  const rejectSelected = async () => {
    const ids = await rejectMany(sel.ids)
    sel.exit()
    toast({
      message: `${ids.length} usulan ditolak.`,
      duration: 8000,
      action: { label: 'Urungkan', onClick: () => void Promise.all(ids.map(reopenProposal)) },
    })
  }
  return (
    <>
      <PageTop title="Usulan" />
      <h1 className="mt-4 text-[26px] font-semibold tracking-tight md:hidden">Usulan</h1>
      <p className="mt-2 max-w-[640px] text-[13px] text-muted md:mt-3">
        Semua yang ditulis Claude lewat connector masuk ke sini dulu. Pilih item yang mau dipakai, lalu setujui. Claude juga bisa
        mengusulkan mengubah atau menghapus agenda, tugas, sesi latihan, jaga, kartu, catatan, transaksi, sesi tentir, dan habit. Item hapus
        berwarna merah dan tidak dicentang otomatis; tidak ada yang berubah sebelum kamu setujui, dan setelah disetujui masih bisa
        diurungkan dari Riwayat. Item yang mirip identitas pasien tidak pernah ditulis.
      </p>
      {list && roles && money && records && (
        <div className="stagger mt-3 grid grid-cols-1 items-start gap-3 lg:grid-cols-2">
          {pending.length > 1 && (
            <div className="flex items-center gap-2 lg:col-span-2">
              <span className="flex-1 text-[13px] text-muted">{pending.length} usulan menunggu</span>
              <SelectToggle sel={sel} total={pending.length} />
            </div>
          )}
          {pending.map((p) => (
            <Pending
              key={p.id}
              p={p}
              roles={roles}
              money={money}
              records={records}
              today={today}
              select={sel.active ? { checked: sel.has(p.id), onToggle: () => sel.toggle(p.id) } : undefined}
            />
          ))}
          <SelectBar sel={sel} total={pending.length}>
            <button
              type="button"
              disabled={!sel.count}
              className="btn-ghost border border-line px-2.5 py-1.5 text-[13px] disabled:opacity-40"
              onClick={() => void rejectSelected()}
            >
              Tolak ({sel.count})
            </button>
            <BulkDelete count={sel.count} label="Setujui" verb="setujui" threshold={1} onConfirm={() => void approveSelected()} />
          </SelectBar>
          {!pending.length && (
            <section className="card">
              <h2 className="card-title">
                <Inbox size={17} aria-hidden="true" /> Belum ada usulan
              </h2>
              <p className="text-[13px] text-muted">
                Minta Claude (dengan connector Levelo) mis. “susun tugas belajar UKMPPD minggu ini dari jadwal jagaku” atau “buat menu
                minggu depan Rp350 rb”. Tanpa connector, minta JSON lewat{' '}
                <a href={routeHref('impor')} className="underline underline-offset-2">
                  Impor
                </a>
                .
              </p>
            </section>
          )}
          {decided.length > 0 && <History decided={decided} />}
        </div>
      )}
    </>
  )
}
