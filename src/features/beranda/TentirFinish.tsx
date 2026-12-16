import { SessionEditor } from '../tentir/SessionEditor'
import { useTentirPage } from '../tentir/data'
import { activePackage, packageUsage } from '../../domain/tentirPlus'
import { weekStart } from '../../domain/time'
import type { TentirSession } from '../../types'

/** Pencatatan sesi tentir yang sudah ada, terisi dari jadwal (murid, jam, lama, tarif). */
export function TentirFinish({ today, draft, onClose }: { today: string; draft: TentirSession | null; onClose: () => void }) {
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
