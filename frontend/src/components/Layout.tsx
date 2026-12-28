import { usePreferenceEffects } from '../hooks/preferences'
import { useQuery } from '@tanstack/react-query'
import { librarianApi } from '../api/endpoints'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { BookHeart, BookOpen, ChevronDown, Keyboard, LogIn, LogOut, Megaphone, Menu, Monitor, Moon, PanelLeftClose, PanelLeftOpen, Search, Sun, UserRound, X } from 'lucide-react'
import { useAuth } from '../hooks/auth'
import { useSettings } from '../hooks/settings'
import { useTheme, type ThemeChoice } from '../hooks/theme'
import { InstallButton } from './OfflineBits'
import { LanguageMenu } from './LanguageMenu'
import { cn } from '../lib/cn'
import { titleCase } from '../lib/format'
import { Avatar } from './Avatar'
import { CommandPalette } from './CommandPalette'
import { NotificationsBell } from './NotificationsBell'
import { navItems, type NavItem } from './nav'
import { Breadcrumbs } from './Breadcrumbs'
import { ShortcutsDialog, isTyping } from './ShortcutsDialog'
import { inSection, shortcutFor, visibleStaffNav, type NavAccess } from './staffNav'
import { Button } from './ui'

function useLibrarianOn(): boolean {
  const librarian = useQuery({ queryKey: ['librarian'], queryFn: librarianApi.status, staleTime: 10 * 60_000, retry: false })
  return !!librarian.data?.enabled
}

/** What a staff member may open: admins see the admin pages, and the AI librarian only while it's on. */
export function useNavAccess(): NavAccess {
  const { isAdmin } = useAuth()
  return { isAdmin, librarianOn: useLibrarianOn() }
}

function useVisibleNav(): NavItem[] {
  const { user, isStaff, isAdmin } = useAuth()
  const librarianOn = useLibrarianOn()
  return navItems.filter((n) => {
    if (n.librarian && !librarianOn) return false
    if (n.staff && !isStaff) return false
    if (n.admin && !isAdmin) return false
    if (n.auth && !user) return false
    return true
  })
}

export function Brand({ compact = false }: { compact?: boolean } = {}) {
  const { libraryName } = useSettings()
  return (
    <Link
      to="/"
      title={compact ? `Shelfwise · ${libraryName}` : undefined}
      className="group/brand flex items-center gap-2.5 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
    >
      <span className="flex size-9 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-600 via-indigo-700 to-violet-800 text-white shadow-md shadow-indigo-600/30 transition-transform duration-500 group-hover/brand:-rotate-6 group-hover/brand:scale-110">
        <BookOpen className="size-5" />
      </span>
      <span className={cn('min-w-0 leading-tight', compact && 'sr-only')}>
        <span className="block text-sm font-semibold text-slate-900 dark:text-white">Shelfwise</span>
        <span className="block truncate text-[11px] text-slate-500 dark:text-slate-400">{libraryName}</span>
      </span>
    </Link>
  )
}

/** Readers' links across the top of the page; account pages live in the account menu. */
function TopNav() {
  const items = useVisibleNav().filter((n) => !['/account', '/notifications'].includes(n.to))
  return (
    <nav className="hidden items-center gap-0.5 lg:flex" aria-label="Main">
      {items.map((item) => (
        <NavLink
          key={item.to}
          to={item.to}
          className={({ isActive }) =>
            cn(
              'relative flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-2 text-sm font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500',
              isActive
                ? 'text-indigo-700 after:absolute after:inset-x-3 after:-bottom-[13px] after:h-0.5 after:origin-center after:animate-grow-x after:rounded-full after:bg-indigo-600 dark:text-indigo-200 dark:after:bg-indigo-400'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/70 dark:hover:text-white',
            )
          }
        >
          <item.icon className="size-4" />
          {item.label}
        </NavLink>
      ))}
    </nav>
  )
}

function Footer() {
  const { libraryName } = useSettings()
  return (
    <footer className="border-t border-slate-200 dark:border-slate-800">
      <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-3 px-4 py-6 text-xs text-slate-500 sm:flex-row sm:px-6 lg:px-8 dark:text-slate-400">
        <p>
          © {new Date().getFullYear()} {libraryName} · Shelfwise
        </p>
        <p>Free books come from Project Gutenberg and are in the public domain.</p>
      </div>
    </footer>
  )
}

function SideNav({ onNavigate }: { onNavigate?: () => void }) {
  const items = useVisibleNav()
  return (
    <nav className="flex flex-col gap-1" aria-label="Main">
      {items.map((item) => (
        <NavLink
          key={item.to}
          to={item.to}
          end={item.to === '/'}
          onClick={onNavigate}
          className={({ isActive }) =>
            cn(
              'flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500',
              isActive
                ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-200'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/70 dark:hover:text-white',
            )
          }
        >
          <item.icon className="size-[18px]" />
          {item.label}
        </NavLink>
      ))}
    </nav>
  )
}

/** The staff sidebar: the workspace sections in the plan's order, then reading pages, then administration. */
function StaffSideNav({ collapsed = false, onNavigate }: { collapsed?: boolean; onNavigate?: () => void }) {
  const access = useNavAccess()
  const { pathname } = useLocation()
  return (
    <nav className="flex flex-col gap-5" aria-label="Main">
      {visibleStaffNav(access).map((group, gi) => (
        <div key={group.label}>
          {collapsed ? (
            gi > 0 && <div className="mx-2 mb-3 border-t border-slate-200 dark:border-slate-800" aria-hidden />
          ) : (
            <p className="mb-1.5 px-3 text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-400 dark:text-slate-500">{group.label}</p>
          )}
          <ul className="flex flex-col gap-0.5">
            {group.items.map((item) => {
              const active = inSection(item, pathname)
              return (
                <li key={item.to}>
                  <Link
                    to={item.to}
                    onClick={onNavigate}
                    aria-current={active ? 'page' : undefined}
                    title={collapsed ? item.label : undefined}
                    className={cn(
                      'relative flex items-center gap-3 rounded-lg py-2 text-sm font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500',
                      collapsed ? 'justify-center px-0' : 'px-3',
                      active
                        ? 'bg-indigo-50 text-indigo-700 before:absolute before:inset-y-1.5 before:left-0 before:w-[3px] before:rounded-full before:bg-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-200 dark:before:bg-indigo-400'
                        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/70 dark:hover:text-white',
                    )}
                  >
                    <item.icon className="size-[18px] shrink-0" aria-hidden />
                    <span className={cn('truncate', collapsed && 'sr-only')}>{item.label}</span>
                  </Link>
                </li>
              )
            })}
          </ul>
        </div>
      ))}
    </nav>
  )
}

const SIDEBAR_KEY = 'shelfwise.sidebar.collapsed'

const themeOptions: { value: ThemeChoice; label: string; icon: typeof Sun }[] = [
  { value: 'light', label: 'Light', icon: Sun },
  { value: 'dark', label: 'Dark', icon: Moon },
  { value: 'system', label: 'System', icon: Monitor },
]

export function ThemeToggle({ className }: { className?: string } = {}) {
  const { theme, setTheme, resolved } = useTheme()
  const next: ThemeChoice = theme === 'light' ? 'dark' : theme === 'dark' ? 'system' : 'light'
  const Icon = theme === 'system' ? Monitor : resolved === 'dark' ? Moon : Sun
  return (
    <button
      type="button"
      onClick={() => setTheme(next)}
      className={
        className ??
        'rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white'
      }
      aria-label={`Theme: ${theme}. Switch to ${next}`}
      title={`Theme: ${titleCase(theme)}`}
    >
      <Icon key={`${theme}-${resolved}`} className="animate-spin-in size-5" />
    </button>
  )
}

function UserMenu({ compact = false, onShortcuts }: { compact?: boolean; onShortcuts?: () => void }) {
  const { user, logout } = useAuth()
  const { theme, setTheme } = useTheme()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onDoc = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false)
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', onDoc)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDoc)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  if (!user) {
    return (
      <Button size="sm" onClick={() => navigate('/login')}>
        <LogIn className="size-4" /> Sign in
      </Button>
    )
  }

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-label="Account menu"
        className="flex items-center gap-2 rounded-lg p-1 pr-2 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:hover:bg-slate-800"
      >
        <Avatar name={user.fullName} className="size-8" />
        <span className={cn('hidden text-left leading-tight', compact ? 'xl:block' : 'md:block')}>
          <span className="block max-w-32 truncate text-sm font-medium text-slate-800 dark:text-slate-100">{user.fullName}</span>
          <span className="block text-[11px] text-slate-500 dark:text-slate-400">{titleCase(user.role)}</span>
        </span>
        <ChevronDown className={cn('hidden size-4 text-slate-400', compact ? 'xl:block' : 'md:block')} />
      </button>
      {open && (
        <div className="absolute right-0 z-50 mt-2 w-64 overflow-hidden rounded-xl border border-slate-200 bg-white py-1 shadow-xl dark:border-slate-800 dark:bg-slate-900">
          <div className="border-b border-slate-100 px-4 py-3 dark:border-slate-800">
            <p className="truncate text-sm font-medium text-slate-900 dark:text-white">{user.fullName}</p>
            <p className="truncate text-xs text-slate-500">{user.email}</p>
            <p className="mt-1 font-mono text-xs text-indigo-600 dark:text-indigo-400">{user.cardNumber}</p>
          </div>
          <Link
            to="/account"
            onClick={() => setOpen(false)}
            className="flex items-center gap-2 px-4 py-2 text-sm text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <UserRound className="size-4" /> My account
          </Link>
          <Link
            to="/shelf"
            onClick={() => setOpen(false)}
            className="flex items-center gap-2 px-4 py-2 text-sm text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <BookHeart className="size-4" /> My shelf
          </Link>
          {onShortcuts && (
            <button
              type="button"
              onClick={() => {
                setOpen(false)
                onShortcuts()
              }}
              className="flex w-full items-center gap-2 px-4 py-2 text-sm text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Keyboard className="size-4" /> Keyboard shortcuts
            </button>
          )}
          <div className="px-4 py-2">
            <p className="mb-1.5 text-[11px] font-medium uppercase tracking-wide text-slate-400">Theme</p>
            <div className="grid grid-cols-3 gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
              {themeOptions.map((o) => (
                <button
                  key={o.value}
                  type="button"
                  onClick={() => setTheme(o.value)}
                  aria-pressed={theme === o.value}
                  className={cn(
                    'flex items-center justify-center gap-1 rounded-md py-1 text-xs',
                    theme === o.value
                      ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
                      : 'text-slate-500 dark:text-slate-400',
                  )}
                >
                  <o.icon className="size-3.5" /> {o.label}
                </button>
              ))}
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setOpen(false)
              logout()
              navigate('/login')
            }}
            className="flex w-full items-center gap-2 border-t border-slate-100 px-4 py-2 text-sm text-rose-600 hover:bg-rose-50 dark:border-slate-800 dark:text-rose-400 dark:hover:bg-rose-500/10"
          >
            <LogOut className="size-4" /> Sign out
          </button>
        </div>
      )}
    </div>
  )
}

function Announcement() {
  const { announcement } = useSettings()
  const [hidden, setHidden] = useState<string | null>(() => sessionStorage.getItem('shelfwise.announcement.hidden'))
  const text = announcement?.trim()
  if (!text || hidden === text) return null
  return (
    <div className="animate-slide-down flex items-start gap-3 border-b border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-900 sm:px-6 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-100">
      <Megaphone className="mt-0.5 size-4 shrink-0" />
      <p className="flex-1 whitespace-pre-line">{text}</p>
      <button
        type="button"
        onClick={() => {
          sessionStorage.setItem('shelfwise.announcement.hidden', text)
          setHidden(text)
        }}
        className="rounded p-0.5 text-amber-700 hover:bg-amber-100 dark:text-amber-200 dark:hover:bg-amber-500/20"
        aria-label="Hide announcement"
      >
        <X className="size-4" />
      </button>
    </div>
  )
}

export function Layout() {
  usePreferenceEffects()
  const { user, isStaff } = useAuth()
  const access = useNavAccess()
  const navigate = useNavigate()
  const [drawer, setDrawer] = useState(false)
  const [palette, setPalette] = useState(false)
  const [shortcuts, setShortcuts] = useState(false)
  const closeShortcuts = useCallback(() => setShortcuts(false), [])
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(SIDEBAR_KEY) === 'true')
  const location = useLocation()
  const memberItems = useVisibleNav()
  const mobileItems: { to: string; label: string; icon: NavItem['icon'] }[] = isStaff
    ? visibleStaffNav(access).flatMap((g) => g.items).filter((i) => i.mobile).map((i) => ({ ...i, label: i.short ?? i.label }))
    : memberItems.filter((n) => n.mobile === true || n.mobile === 'members').slice(0, 5)

  const toggleCollapsed = () =>
    setCollapsed((c) => {
      localStorage.setItem(SIDEBAR_KEY, String(!c))
      return !c
    })

  useEffect(() => setDrawer(false), [location.pathname])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setPalette((p) => !p)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // Staff shortcuts: "g" then a letter jumps to a section, "?" lists them all.
  useEffect(() => {
    if (!isStaff) return
    let pendingSince = 0
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target)) return
      if (e.key === '?') {
        e.preventDefault()
        setShortcuts(true)
        return
      }
      if (e.key === 'g' && !pendingSince) {
        pendingSince = Date.now()
        return
      }
      const waited = Date.now() - pendingSince
      pendingSince = 0
      if (waited > 1500) return
      const target = shortcutFor(e.key, access)
      if (target) {
        e.preventDefault()
        navigate(target.to)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [isStaff, access.isAdmin, access.librarianOn, navigate])

  const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)
  // Members and visitors get a simple bar across the top; staff keep the sidebar with their tools.
  const topNav = !isStaff

  return (
    <div className="min-h-dvh bg-slate-50 dark:bg-slate-950">
      {/* Desktop sidebar */}
      {!topNav && (
        <aside
          className={cn(
            'fixed inset-y-0 left-0 z-30 hidden flex-col border-r border-slate-200 bg-white py-5 transition-[width] duration-300 lg:flex dark:border-slate-800 dark:bg-slate-900',
            collapsed ? 'w-[4.5rem] px-2.5' : 'w-64 px-4',
          )}
          aria-label="Staff sidebar"
        >
          <div className={cn(collapsed && 'flex justify-center')}>
            <Brand compact={collapsed} />
          </div>
          <div className="mt-7 flex-1 overflow-y-auto overflow-x-hidden">
            <StaffSideNav collapsed={collapsed} />
          </div>
          <button
            type="button"
            onClick={toggleCollapsed}
            aria-expanded={!collapsed}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className={cn(
              'mt-3 flex items-center gap-3 rounded-lg py-2 text-sm text-slate-500 hover:bg-slate-100 hover:text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white',
              collapsed ? 'justify-center px-0' : 'px-3',
            )}
          >
            {collapsed ? <PanelLeftOpen className="size-[18px]" /> : <PanelLeftClose className="size-[18px]" />}
            <span className={cn(collapsed && 'sr-only')}>Collapse</span>
          </button>
        </aside>
      )}

      {/* Mobile drawer */}
      {drawer && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-slate-950/50" onClick={() => setDrawer(false)} aria-hidden />
          <aside className="absolute inset-y-0 left-0 flex w-72 flex-col bg-white px-4 py-5 shadow-2xl dark:bg-slate-900">
            <div className="flex items-center justify-between">
              <Brand />
              <button
                type="button"
                onClick={() => setDrawer(false)}
                className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                aria-label="Close menu"
              >
                <X className="size-5" />
              </button>
            </div>
            <div className="mt-6 flex-1 overflow-y-auto">
              {isStaff ? <StaffSideNav onNavigate={() => setDrawer(false)} /> : <SideNav onNavigate={() => setDrawer(false)} />}
            </div>
          </aside>
        </div>
      )}

      <div className={cn('flex min-h-dvh flex-col transition-[padding] duration-300', !topNav && (collapsed ? 'lg:pl-[4.5rem]' : 'lg:pl-64'))}>
        <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/80 backdrop-blur-md dark:border-slate-800 dark:bg-slate-950/80">
          <div className={cn('flex h-16 items-center gap-3 px-4 sm:px-6', topNav && 'mx-auto max-w-7xl lg:px-8')}>
            <button
              type="button"
              onClick={() => setDrawer(true)}
              className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 lg:hidden dark:hover:bg-slate-800"
              aria-label="Open menu"
            >
              <Menu className="size-5" />
            </button>
            {topNav && (
              <>
                <div className="hidden shrink-0 sm:block">
                  <Brand />
                </div>
                <TopNav />
              </>
            )}
            <button
              type="button"
              onClick={() => setPalette(true)}
              className={cn(
                'flex h-10 min-w-0 flex-1 items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 text-left text-sm text-slate-400 transition hover:border-slate-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 sm:max-w-md dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-700',
                topNav && 'lg:ml-auto lg:w-10 lg:flex-none lg:justify-center lg:px-0 xl:w-72 xl:justify-start xl:px-3',
              )}
              aria-label="Search"
            >
              <Search className="size-4 shrink-0" />
              <span className={cn('truncate', topNav && 'lg:hidden xl:inline')}>
                Search books{user && user.role !== 'MEMBER' ? ', members' : ''}…
              </span>
              <kbd
                className={cn(
                  'ml-auto hidden rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] font-medium text-slate-400 sm:block dark:border-slate-700 dark:bg-slate-800',
                  topNav && 'lg:hidden xl:block',
                )}
              >
                {isMac ? '⌘' : 'Ctrl'} K
              </kbd>
            </button>
            <div className="ml-auto flex items-center gap-1">
              <InstallButton />
              <LanguageMenu />
              <ThemeToggle />
              {user && <NotificationsBell />}
              <UserMenu compact={topNav} onShortcuts={isStaff ? () => setShortcuts(true) : undefined} />
            </div>
          </div>
        </header>

        <Announcement />
        <main className="mx-auto w-full max-w-7xl flex-1 px-4 pb-28 pt-6 sm:px-6 lg:px-8 lg:pb-12">
          {isStaff && <Breadcrumbs access={access} />}
          <div key={location.pathname} className="animate-page-in">
            <Outlet />
          </div>
        </main>
        {topNav && (
          <div className="pb-20 lg:pb-0">
            <Footer />
          </div>
        )}
      </div>

      {/* Phone bottom bar */}
      {mobileItems.length > 1 && (
        <nav
          className="fixed inset-x-0 bottom-0 z-30 flex border-t border-slate-200 bg-white/95 px-2 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden dark:border-slate-800 dark:bg-slate-900/95"
          aria-label="Quick"
        >
          {mobileItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/'}
              className={({ isActive }) =>
                cn(
                  'flex flex-1 flex-col items-center gap-0.5 py-2 text-[11px] font-medium',
                  isActive ? 'text-indigo-600 dark:text-indigo-300' : 'text-slate-500 dark:text-slate-400',
                )
              }
            >
              <item.icon className="size-5" />
              {item.label.replace('My account', 'Account').replace('Paid books', 'Paid')}
            </NavLink>
          ))}
        </nav>
      )}

      <CommandPalette open={palette} onClose={() => setPalette(false)} />
      {isStaff && <ShortcutsDialog open={shortcuts} onClose={closeShortcuts} access={access} isMac={isMac} />}
    </div>
  )
}
