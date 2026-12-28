import { lazy, Suspense } from 'react'
import { Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { Layout } from './components/Layout'
import { RequireAdmin, RequireAuth, RequireStaff } from './components/Guards'
import { Spinner } from './components/ui'
import { useAuth } from './hooks/auth'
import { useSetupStatus } from './hooks/setup'
import { LoginPage } from './pages/LoginPage'
import { RegisterPage } from './pages/RegisterPage'
import { CataloguePage } from './pages/CataloguePage'
import { NotFoundPage } from './pages/NotFoundPage'

const DashboardPage = lazy(() => import('./pages/DashboardPage'))
const BookDetailPage = lazy(() => import('./pages/BookDetailPage'))
const BookEditorPage = lazy(() => import('./pages/BookEditorPage'))
const CirculationPage = lazy(() => import('./pages/CirculationPage'))
const HoldsPage = lazy(() => import('./pages/HoldsPage'))
const CopiesPage = lazy(() => import('./pages/CopiesPage'))
const FinesPage = lazy(() => import('./pages/FinesPage'))
const ReportsPage = lazy(() => import('./pages/ReportsPage'))
const MembersPage = lazy(() => import('./pages/MembersPage'))
const MemberDetailPage = lazy(() => import('./pages/MemberDetailPage'))
const AccountPage = lazy(() => import('./pages/AccountPage'))
const NotificationsPage = lazy(() => import('./pages/NotificationsPage'))
const StaffSettingsPage = lazy(() => import('./pages/StaffSettingsPage'))
const DiscoverPage = lazy(() => import('./pages/DiscoverPage'))
const ReaderPage = lazy(() => import('./pages/ReaderPage'))
const ShelfPage = lazy(() => import('./pages/ShelfPage'))
const AdminPage = lazy(() => import('./pages/AdminPage'))
const SetupPage = lazy(() => import('./pages/SetupPage'))
const LandingPage = lazy(() => import('./pages/LandingPage'))
const PaidBooksPage = lazy(() => import('./pages/PaidBooksPage'))
const GoalsPage = lazy(() => import('./pages/GoalsPage'))
const LibrarianPage = lazy(() => import('./pages/LibrarianPage'))

/** The front door: a landing page for visitors, the dashboard for staff and Discover for members. */
function Home() {
  const { user, loading, isStaff } = useAuth()
  if (loading) return null
  if (!user) return <LandingPage />
  return <Navigate to={isStaff ? '/dashboard' : '/discover'} replace />
}

function Loading() {
  return (
    <div className="flex min-h-[40vh] items-center justify-center">
      <Spinner className="size-6" />
    </div>
  )
}

/** Sends every page to the setup page until a new library has its first admin account. */
function SetupGate() {
  const { status } = useSetupStatus()
  const { pathname } = useLocation()
  if (status?.needsSetup && pathname !== '/setup') return <Navigate to="/setup" replace />
  return null
}

export function App() {
  return (
    <Suspense fallback={<Loading />}>
      <SetupGate />
      <Routes>
        <Route path="/setup" element={<SetupPage />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />
        <Route path="/books/:id/read" element={<ReaderPage />} />
        <Route index element={<Home />} />
        <Route element={<Layout />}>
          <Route path="dashboard" element={<RequireStaff><DashboardPage /></RequireStaff>} />
          <Route path="discover" element={<DiscoverPage />} />
          <Route path="catalogue" element={<CataloguePage />} />
          <Route path="paid" element={<PaidBooksPage />} />
          <Route path="books/new" element={<RequireStaff><BookEditorPage /></RequireStaff>} />
          <Route path="books/:id" element={<BookDetailPage />} />
          <Route path="books/:id/edit" element={<RequireStaff><BookEditorPage /></RequireStaff>} />
          <Route path="circulation" element={<RequireStaff><CirculationPage /></RequireStaff>} />
          <Route path="holds" element={<RequireStaff><HoldsPage /></RequireStaff>} />
          <Route path="copies" element={<RequireStaff><CopiesPage /></RequireStaff>} />
          <Route path="fines" element={<RequireStaff><FinesPage /></RequireStaff>} />
          <Route path="reports" element={<RequireStaff><ReportsPage /></RequireStaff>} />
          <Route path="members" element={<RequireStaff><MembersPage /></RequireStaff>} />
          <Route path="members/:id" element={<RequireStaff><MemberDetailPage /></RequireStaff>} />
          <Route path="account" element={<RequireAuth><AccountPage /></RequireAuth>} />
          <Route path="shelf" element={<RequireAuth><ShelfPage /></RequireAuth>} />
          <Route path="goals" element={<RequireAuth><GoalsPage /></RequireAuth>} />
          <Route path="ask" element={<LibrarianPage />} />
          <Route path="admin" element={<RequireAdmin><AdminPage /></RequireAdmin>} />
          <Route path="notifications" element={<RequireAuth><NotificationsPage /></RequireAuth>} />
          <Route path="settings" element={<RequireStaff><StaffSettingsPage /></RequireStaff>} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Routes>
    </Suspense>
  )
}
