import {
  ArrowLeftRight,
  BellRing,
  BookMarked,
  BookHeart,
  ShieldCheck,
  Compass,
  LayoutDashboard,
  Library,
  Receipt,
  Settings,
  ShoppingBag,
  Sparkles,
  Trophy,
  UserRound,
  Users,
  type LucideIcon,
} from 'lucide-react'

export interface NavItem {
  to: string
  label: string
  icon: LucideIcon
  /** Staff only (ADMIN or LIBRARIAN). */
  staff?: boolean
  admin?: boolean
  /** Signed-in users only. */
  auth?: boolean
  /** Only while the library's AI librarian is switched on. */
  librarian?: boolean
  /** Shown in the phone's bottom bar: always, or only for members and visitors. */
  mobile?: boolean | 'members'
}

export const navItems: NavItem[] = [
  { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard, staff: true, mobile: true },
  { to: '/discover', label: 'Discover', icon: Compass, mobile: 'members' },
  { to: '/catalogue', label: 'Browse', icon: Library, mobile: true },
  { to: '/paid', label: 'Paid books', icon: ShoppingBag, mobile: 'members' },
  { to: '/ask', label: 'Ask a librarian', icon: Sparkles, librarian: true },
  { to: '/circulation', label: 'Circulation', icon: ArrowLeftRight, staff: true, mobile: true },
  { to: '/holds', label: 'Holds', icon: BookMarked, staff: true },
  { to: '/members', label: 'Members', icon: Users, staff: true, mobile: true },
  { to: '/fines', label: 'Fines', icon: Receipt, staff: true },
  { to: '/shelf', label: 'My shelf', icon: BookHeart, auth: true, mobile: 'members' },
  { to: '/goals', label: 'Goals', icon: Trophy, auth: true },
  { to: '/account', label: 'My account', icon: UserRound, auth: true, mobile: true },
  { to: '/notifications', label: 'Notifications', icon: BellRing, auth: true },
  { to: '/admin', label: 'Admin portal', icon: ShieldCheck, admin: true },
  { to: '/settings', label: 'Settings', icon: Settings, admin: true },
]
