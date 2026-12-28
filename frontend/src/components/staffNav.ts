import {
  BarChart3,
  ArrowLeftRight,
  BellRing,
  BookCopy,
  BookHeart,
  BookMarked,
  Compass,
  LayoutDashboard,
  Library,
  Receipt,
  Settings,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Trophy,
  UserRound,
  Users,
  type LucideIcon,
} from 'lucide-react'

export interface StaffNavItem {
  to: string
  label: string
  /** A shorter name for the phone's bottom bar. */
  short?: string
  icon: LucideIcon
  /** The letter that follows "g" to jump here from the keyboard. */
  key?: string
  admin?: boolean
  /** Only while the library's AI librarian is switched on. */
  librarian?: boolean
  /** Shown in the phone's bottom bar. */
  mobile?: boolean
  /** Other path prefixes that belong to this section, such as a book's page under Book inventory. */
  match?: string[]
}

export interface StaffNavGroup {
  label: string
  items: StaffNavItem[]
}

/** The staff workspace, in the order of the librarian plan. Every link here leads to a working page. */
export const staffNav: StaffNavGroup[] = [
  {
    label: 'Workspace',
    items: [
      { to: '/dashboard', label: 'Overview', icon: LayoutDashboard, key: 'o', mobile: true },
      { to: '/circulation', label: 'Circulation desk', short: 'Desk', icon: ArrowLeftRight, key: 'c', mobile: true },
      { to: '/catalogue', label: 'Book inventory', short: 'Books', icon: Library, key: 'i', mobile: true, match: ['/books'] },
      { to: '/copies', label: 'Manage copies', short: 'Copies', icon: BookCopy, key: 'k' },
      { to: '/members', label: 'Members', icon: Users, key: 'm', mobile: true },
      { to: '/holds', label: 'Reservations', short: 'Holds', icon: BookMarked, key: 'r', mobile: true },
      { to: '/fines', label: 'Fines and payments', icon: Receipt, key: 'f' },
      { to: '/reports', label: 'Reports', icon: BarChart3, key: 'p' },
      { to: '/notifications', label: 'Notifications', icon: BellRing, key: 'n' },
      { to: '/settings', label: 'Settings', icon: Settings, key: 's', admin: true },
    ],
  },
  {
    label: 'For you',
    items: [
      { to: '/discover', label: 'Discover', icon: Compass, key: 'd' },
      { to: '/paid', label: 'Paid books', icon: ShoppingBag },
      { to: '/ask', label: 'Ask a librarian', icon: Sparkles, librarian: true },
      { to: '/shelf', label: 'My shelf', icon: BookHeart },
      { to: '/goals', label: 'Goals', icon: Trophy },
      { to: '/account', label: 'My account', icon: UserRound },
    ],
  },
  {
    label: 'Administration',
    items: [{ to: '/admin', label: 'Admin portal', icon: ShieldCheck, key: 'a', admin: true }],
  },
]

export interface NavAccess {
  isAdmin: boolean
  librarianOn: boolean
}

const allowed = (item: StaffNavItem, a: NavAccess) => (!item.admin || a.isAdmin) && (!item.librarian || a.librarianOn)

/** The groups a staff member may see, with empty groups dropped. */
export function visibleStaffNav(a: NavAccess): StaffNavGroup[] {
  return staffNav
    .map((g) => ({ ...g, items: g.items.filter((i) => allowed(i, a)) }))
    .filter((g) => g.items.length > 0)
}

/** Whether a path is inside a section: the section's own page or anything under it. */
export function inSection(item: StaffNavItem, pathname: string): boolean {
  const under = (base: string) => pathname === base || pathname.startsWith(`${base}/`)
  return under(item.to) || (item.match ?? []).some(under)
}

/** The section a path belongs to, if any. */
export function sectionFor(pathname: string, a: NavAccess): { group: StaffNavGroup; item: StaffNavItem } | null {
  for (const group of visibleStaffNav(a)) {
    for (const item of group.items) if (inSection(item, pathname)) return { group, item }
  }
  return null
}

/** The page a "g" shortcut letter leads to, if that page is open to this person. */
export function shortcutFor(key: string, a: NavAccess): StaffNavItem | null {
  const k = key.toLowerCase()
  for (const group of visibleStaffNav(a)) {
    for (const item of group.items) if (item.key === k) return item
  }
  return null
}

/** The name of a page below a section, such as a member's page under Members. */
export function subPageLabel(pathname: string): string | null {
  if (pathname === '/books/new') return 'Add a book'
  if (/^\/books\/\d+\/edit$/.test(pathname)) return 'Edit book'
  if (/^\/books\/\d+$/.test(pathname)) return 'Book details'
  if (/^\/members\/\d+$/.test(pathname)) return 'Member details'
  return null
}
