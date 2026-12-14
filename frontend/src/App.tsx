import { lazy, Suspense } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import { Layout } from './components/Layout'
import { RequireAdmin, RequireAuth, RequireStaff } from './components/Guards'
import { Spinner } from './components/ui'
import { useAuth } from './hooks/auth'
import { LoginPage } from './pages/LoginPage'
import { RegisterPage } from './pages/RegisterPage'
import { CataloguePage } from './pages/CataloguePage'
import { NotFoundPage } from './pages/NotFoundPage'

const DashboardPage = lazy(() => import('./pages/DashboardPage'))
const BookDetailPage = lazy(() => import('./pages/BookDetailPage'))
const BookEditorPage = lazy(() => import('./pages/BookEditorPage'))
const CirculationPage = lazy(() => import('./pages/CirculationPage'))
const HoldsPage = lazy(() => import('./pages/HoldsPage'))
const FinesPage = lazy(() => import('./pages/FinesPage'))
const MembersPage = lazy(() => import('./pages/MembersPage'))
const MemberDetailPage = lazy(() => import('./pages/MemberDetailPage'))
const AccountPage = lazy(() => import('./pages/AccountPage'))
const NotificationsPage = lazy(() => import('./pages/NotificationsPage'))
const SettingsPage = lazy(() => import('./pages/SettingsPage'))
const DiscoverPage = lazy(() => import('./pages/DiscoverPage'))
const ReaderPage = lazy(() => import('./pages/ReaderPage'))
const ShelfPage = lazy(() => import('./pages/ShelfPage'))
const AdminPage = lazy(() => import('./pages/AdminPage'))

function Home() {
  const { user, loading, isStaff } = useAuth()
  if (loading) return null
  if (user && isStaff) return <DashboardPage />
  return <Navigate to="/discover" replace />
}

function Loading() {
  return (
    <div className="flex min-h-[40vh] items-center justify-center">
      <Spinner className="size-6" />
    </div>
  )
}

export function App() {
  return (
    <Suspense fallback={<Loading />}>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />
        <Route path="/books/:id/read" element={<ReaderPage />} />
        <Route element={<Layout />}>
          <Route index element={<Home />} />
          <Route path="discover" element={<DiscoverPage />} />
          <Route path="catalogue" element={<CataloguePage />} />
          <Route path="books/new" element={<RequireStaff><BookEditorPage /></RequireStaff>} />
          <Route path="books/:id" element={<BookDetailPage />} />
          <Route path="books/:id/edit" element={<RequireStaff><BookEditorPage /></RequireStaff>} />
          <Route path="circulation" element={<RequireStaff><CirculationPage /></RequireStaff>} />
          <Route path="holds" element={<RequireStaff><HoldsPage /></RequireStaff>} />
          <Route path="fines" element={<RequireStaff><FinesPage /></RequireStaff>} />
          <Route path="members" element={<RequireStaff><MembersPage /></RequireStaff>} />
          <Route path="members/:id" element={<RequireStaff><MemberDetailPage /></RequireStaff>} />
          <Route path="account" element={<RequireAuth><AccountPage /></RequireAuth>} />
          <Route path="shelf" element={<RequireAuth><ShelfPage /></RequireAuth>} />
          <Route path="admin" element={<RequireAdmin><AdminPage /></RequireAdmin>} />
          <Route path="notifications" element={<RequireAuth><NotificationsPage /></RequireAuth>} />
          <Route path="settings" element={<RequireAdmin><SettingsPage /></RequireAdmin>} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Routes>
    </Suspense>
  )
}
