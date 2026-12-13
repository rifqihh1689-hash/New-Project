import {
  BookOpen,
  BookOpenText,
  CalendarDays,
  Dumbbell,
  FileText,
  Gift,
  House,
  Library,
  Inbox,
  RefreshCw,
  SquareCheck,
  Target,
  Users,
  UtensilsCrossed,
  Wallet,
  type LucideIcon,
} from 'lucide-react'
import type { RouteName } from '../../app/router'

export interface NavItem {
  route: RouteName
  label: string
  Icon: LucideIcon
  /** Belum dibangun: fase rencana di DESIGN.md. */
  soon?: { phase: 1 | 2 | 3; what: string }
}

export const NAV_ITEMS: NavItem[] = [
  { route: 'beranda', label: 'Beranda', Icon: House },
  { route: 'tugas', label: 'Tugas', Icon: SquareCheck },
  { route: 'kalender', label: 'Kalender & jaga', Icon: CalendarDays },
  {
    route: 'belajar',
    label: 'Belajar UKMPPD',
    Icon: BookOpen,
  },
  { route: 'perpustakaan', label: 'Perpustakaan', Icon: Library },
  { route: 'tentir', label: 'Tentir', Icon: Users },
  { route: 'uang', label: 'Uang', Icon: Wallet },
  { route: 'habit', label: 'Habit & ibadah', Icon: RefreshCw },
  { route: 'menu', label: 'Menu', Icon: UtensilsCrossed },
  { route: 'latihan', label: 'Latihan', Icon: Dumbbell },
  { route: 'hadiah', label: 'Hadiah', Icon: Gift },
  {
    route: 'target',
    label: 'Target & PPDS',
    Icon: Target,
  },
  { route: 'catatan', label: 'Catatan', Icon: FileText },
  { route: 'muhasabah', label: 'Muhasabah', Icon: BookOpenText },
  { route: 'usulan', label: 'Usulan', Icon: Inbox },
]
