import { http, request, type Query } from './client'
import type {
  StaffPreferences,
  NotificationCategory,
  NotificationCounts,
  HoldSummary,
  IsbnLookup,
  MemberEligibility,
  AppNotification,
  AuthResponse,
  BookDetail,
  FileLink,
  StorageStatus,
  BookRequest,
  BookSummary,
  Copy,
  CopyCondition,
  CopyLoan,
  CopyStatus,
  BulkCopyChange,
  InventoryCopy,
  InventorySummary,
  Dashboard,
  DashboardAnalytics,
  Fine,
  FineReason,
  FineDetail,
  FinePayment,
  FineSummary,
  PaymentMethod,
  PaymentResult,
  Report,
  ReportGroup,
  ReportKind,
  Hold,
  ImportResult,
  CheckoutPreview,
  Loan,
  LoanDetail,
  RenewalPreview,
  LoanLibrarian,
  ReturnPreview,
  MeSummary,
  Page,
  ReturnResult,
  Review,
  Role,
  Settings,
  User,
  ActivityCategory,
  ActivityEntry,
  AdminOverview,
  AdminReview,
  BookText,
  BulkAction,
  BulkResult,
  Reading,
  ReadingStats,
  Highlight,
  HighlightColor,
  Challenge,
  LibrarianAnswer,
  LibrarianMessage,
  LibrarianStatus,
  SetupStatus,
  TextStoreStatus,
  UserStatus,
} from './types'

export const authApi = {
  login: (email: string, password: string) => http.post<AuthResponse>('/auth/login', { email, password }),
  register: (body: { fullName: string; email: string; password: string; phone?: string }) =>
    http.post<AuthResponse>('/auth/register', body),
  setupStatus: () => http.get<SetupStatus>('/auth/setup'),
  setup: (body: { fullName: string; email: string; password: string; libraryName?: string }) =>
    http.post<AuthResponse>('/auth/setup', body),
  me: () => http.get<User>('/auth/me'),
  updateMe: (body: { fullName: string; phone?: string | null }) => http.put<User>('/auth/me', body),
  changePassword: (body: { currentPassword: string; newPassword: string }) =>
    http.post<void>('/auth/me/password', body),
}

export interface BookQuery extends Query {
  q?: string
  genre?: string
  language?: string
  available?: boolean
  /** true: only books with a price; false: only free books. */
  paid?: boolean
  yearFrom?: number
  yearTo?: number
  sort?: string
  page?: number
  size?: number
}

export const booksApi = {
  list: (query: BookQuery, signal?: AbortSignal) => http.get<Page<BookSummary>>('/books', query, signal),
  genres: () => http.get<{ genre: string; count: number }[]>('/books/genres'),
  get: (id: number) => http.get<BookDetail>(`/books/${id}`),
  similar: (id: number) => http.get<BookSummary[]>(`/books/${id}/similar`),
  create: (body: BookRequest) => http.post<BookDetail>('/books', body),
  update: (id: number, body: BookRequest) => http.put<BookDetail>(`/books/${id}`, body),
  remove: (id: number) => http.del(`/books/${id}`),
  addCopies: (id: number, body: { count: number; shelfLocation?: string | null }) =>
    http.post<Copy[]>(`/books/${id}/copies`, body),
  updateCopy: (id: number, body: { status?: CopyStatus; shelfLocation?: string | null; condition?: CopyCondition }) =>
    http.patch<Copy>(`/copies/${id}`, body),
  removeCopy: (id: number) => http.del(`/copies/${id}`),
  reviews: (id: number) => http.get<Review[]>(`/books/${id}/reviews`),
  review: (id: number, body: { rating: number; comment?: string }) =>
    http.post<Review>(`/books/${id}/reviews`, body),
  removeReview: (id: number) => http.del(`/reviews/${id}`),
  exportCsv: () => request<Response>('/books/export', { raw: true }),
  importCsv: (file: File, dryRun = false) => {
    const form = new FormData()
    form.append('file', file)
    return request<ImportResult>(`/books/import${dryRun ? '?dryRun=true' : ''}`, { method: 'POST', body: form })
  },
  uploadCover: (id: number, file: File) => {
    const form = new FormData()
    form.append('file', file)
    return request<BookDetail>(`/books/${id}/cover`, { method: 'POST', body: form })
  },
  uploadFile: (id: number, file: File) => {
    const form = new FormData()
    form.append('file', file)
    return request<BookDetail>(`/books/${id}/file`, { method: 'POST', body: form })
  },
  removeFile: (id: number) => request<BookDetail>(`/books/${id}/file`, { method: 'DELETE' }),
  fileLink: (id: number) => http.get<FileLink>(`/books/${id}/file`),
}

export type MemberSort = 'name' | 'newest' | 'oldest' | 'loans' | 'overdue' | 'fines'
export type MemberStanding = 'loans' | 'overdue' | 'fines'

export interface UserQuery extends Query {
  q?: string
  role?: Role | ''
  status?: UserStatus | ''
  /** Only members with books out, overdue books or unpaid fines. */
  standing?: MemberStanding | ''
  sort?: MemberSort
  page?: number
  size?: number
}

export interface CopyQuery extends Query {
  q?: string
  status?: CopyStatus | ''
  condition?: CopyCondition | ''
  shelf?: string
  genre?: string
  sort?: string
  page?: number
  size?: number
}

export const inventoryApi = {
  summary: () => http.get<InventorySummary>('/inventory/summary'),
  copies: (q: CopyQuery, signal?: AbortSignal) => http.get<Page<InventoryCopy>>('/copies', q, signal),
  history: (id: number) => http.get<CopyLoan[]>(`/copies/${id}/loans`),
  bulk: (body: BulkCopyChange) => http.post<{ updated: number }>('/copies/bulk', body),
  exportCsv: (q: CopyQuery) => request<Response>('/copies/export', { raw: true, query: { ...q, page: undefined, size: undefined, sort: undefined } }),
}

export const usersApi = {
  list: (query: UserQuery, signal?: AbortSignal) => http.get<Page<User>>('/users', query, signal),
  get: (id: number) => http.get<User>(`/users/${id}`),
  byCard: (card: string) => http.get<User>(`/users/by-card/${encodeURIComponent(card)}`),
  create: (body: { fullName: string; email: string; phone?: string; password: string; role?: Role }) =>
    http.post<User>('/users', body),
  update: (id: number, body: { fullName: string; phone?: string | null; status: UserStatus; role?: Role }) =>
    http.put<User>(`/users/${id}`, body),
  remove: (id: number) => http.del(`/users/${id}`),
  eligibility: (id: number) => http.get<MemberEligibility>(`/users/${id}/eligibility`),
  activity: (id: number) => http.get<ActivityEntry[]>(`/users/${id}/activity`),
  suspend: (id: number, reason?: string) => http.post<User>(`/users/${id}/suspend`, { reason: reason || null }),
  reactivate: (id: number, reason?: string) => http.post<User>(`/users/${id}/reactivate`, { reason: reason || null }),
}

export type LoanFilter = 'ACTIVE' | 'OVERDUE' | 'RETURNED' | 'LOST' | 'ALL'

export interface ReturnDetails {
  condition?: 'GOOD' | 'DAMAGED'
  damageCharge?: number
  note?: string
}

export type LoanSort = 'due' | 'checkedOut' | 'returned' | 'title' | 'member'
export type LoanQuery = {
  status?: LoanFilter
  memberId?: number
  bookId?: number
  /** Matches loans this librarian issued or checked in. */
  librarianId?: number
  condition?: 'GOOD' | 'DAMAGED' | 'LOST'
  /** Which date `from` and `to` look at: issued (the default), due or returned. */
  dates?: 'checkedOut' | 'due' | 'returned'
  /** Exact instants; `to` is the first moment not included. */
  from?: string
  to?: string
  q?: string
  page?: number
  size?: number
  sort?: LoanSort
  dir?: 'asc' | 'desc'
}

export const loansApi = {
  list: (query: LoanQuery, signal?: AbortSignal) => http.get<Page<Loan>>('/loans', query, signal),
  librarians: () => http.get<LoanLibrarian[]>('/loans/librarians'),
  get: (id: number) => http.get<LoanDetail>(`/loans/${id}`),
  previewCheckout: (body: { memberId?: number; cardNumber?: string; barcode: string }) =>
    http.post<CheckoutPreview>('/loans/checkout/preview', body),
  checkout: (body: { memberId?: number; cardNumber?: string; barcode: string }) =>
    http.post<Loan>('/loans/checkout', body),
  previewRenewal: (id: number) => http.get<RenewalPreview>(`/loans/${id}/renewal`),
  renew: (id: number) => http.post<Loan>(`/loans/${id}/renew`),
  returnLoan: (id: number, details?: ReturnDetails) => http.post<ReturnResult>(`/loans/${id}/return`, details),
  previewReturn: (barcode: string) => http.post<ReturnPreview>('/loans/return/preview', { barcode }),
  returnByBarcode: (barcode: string, details?: ReturnDetails) => http.post<ReturnResult>('/loans/return', { barcode, ...details }),
  markLost: (id: number) => http.post<Loan>(`/loans/${id}/lost`),
}

/** Which holds to list: one status, the active ones (default) or every hold. */
export type HoldFilter = 'ACTIVE' | 'WAITING' | 'READY' | 'FULFILLED' | 'CANCELLED' | 'EXPIRED' | 'ALL'
export type HoldSort = 'queue' | 'oldest' | 'newest' | 'expiring' | 'book'

export const holdsApi = {
  list: (query: { status?: HoldFilter; memberId?: number; q?: string; sort?: HoldSort; page?: number; size?: number }, signal?: AbortSignal) =>
    http.get<Page<Hold>>('/holds', { ...query, status: query.status === 'ACTIVE' ? undefined : query.status }, signal),
  summary: () => http.get<HoldSummary>('/holds/summary'),
  place: (bookId: number, memberId?: number) => http.post<Hold>('/holds', { bookId, memberId }),
  cancel: (id: number) => http.del(`/holds/${id}`),
  /** Staff cancel with an optional reason that's sent to the member. */
  cancelWithReason: (id: number, reason?: string) => http.post<Hold>(`/holds/${id}/cancel`, { reason: reason || null }),
  checkout: (id: number) => http.post<Loan>(`/holds/${id}/checkout`),
  /** Puts a hold that's first in line on the hold shelf when a copy is free. */
  ready: (id: number) => http.post<Hold>(`/holds/${id}/ready`),
  expire: () => http.post<{ expired: number }>('/holds/expire'),
}

export type FineSort = 'newest' | 'oldest' | 'largest' | 'member'

export const finesApi = {
  list: (query: {
    status?: 'UNPAID' | 'PAID' | 'WAIVED' | 'ALL'
    memberId?: number
    reason?: FineReason
    q?: string
    sort?: FineSort
    page?: number
    size?: number
  }, signal?: AbortSignal) => http.get<Page<Fine>>('/fines', query, signal),
  get: (id: number) => http.get<FineDetail>(`/fines/${id}`),
  summary: (query: { from?: string; to?: string } = {}) => http.get<FineSummary>('/fines/summary', query),
  create: (body: { memberId: number; amount: number; reason: FineReason; note?: string }) =>
    http.post<Fine>('/fines', body),
  /** Pays what is left when no amount is given. The request key makes a repeated submit return the first payment. */
  pay: (id: number, body: { amount?: number; method?: PaymentMethod; reference?: string; requestKey?: string } = {}) =>
    http.post<PaymentResult>(`/fines/${id}/pay`, body),
  waive: (id: number, note?: string) => http.post<Fine>(`/fines/${id}/waive`, { note }),
}

export const paymentsApi = {
  list: (query: { memberId?: number; page?: number; size?: number } = {}) => http.get<Page<FinePayment>>('/payments', query),
  get: (id: number) => http.get<FinePayment>(`/payments/${id}`),
  mine: () => http.get<FinePayment[]>('/me/payments'),
}

export const meApi = {
  summary: () => http.get<MeSummary>('/me/summary'),
  loans: (status: 'ACTIVE' | 'HISTORY' = 'ACTIVE') => http.get<Loan[]>('/me/loans', { status }),
  holds: () => http.get<Hold[]>('/me/holds'),
  fines: () => http.get<Fine[]>('/me/fines'),
}

export const notificationsApi = {
  list: () => http.get<AppNotification[]>('/notifications'),
  unreadCount: () => http.get<{ count: number }>('/notifications/unread-count'),
  markRead: (id: number) => http.post<void>(`/notifications/${id}/read`),
  markAllRead: (category?: NotificationCategory) =>
    http.post<void>(category ? `/notifications/read-all?category=${encodeURIComponent(category)}` : '/notifications/read-all'),
  history: (query: { category?: NotificationCategory; unread?: boolean; page?: number; size?: number }) =>
    http.get<Page<AppNotification>>('/notifications/history', { ...query, unread: query.unread ? 'true' : undefined }),
  counts: () => http.get<NotificationCounts>('/notifications/counts'),
  announce: (body: { title: string; message: string }) => http.post<{ sent: number }>('/staff/announcements', body),
}

export const preferencesApi = {
  get: () => http.get<StaffPreferences>('/me/preferences'),
  save: (body: Partial<StaffPreferences>) => http.put<StaffPreferences>('/me/preferences', body),
}

export const dashboardApi = {
  get: () => http.get<Dashboard>('/dashboard'),
  analytics: (query: { from?: string; to?: string; genre?: string }) => http.get<DashboardAnalytics>('/dashboard/analytics', query),
  activity: (category: ActivityCategory, limit = 20) => http.get<ActivityEntry[]>('/dashboard/activity', { category, limit }),
}

export const readingApi = {
  text: (bookId: number) => http.get<BookText>(`/books/${bookId}/text`),
  save: (bookId: number, body: { position: number; percent: number }) => http.put<Reading>(`/me/reading/${bookId}`, body),
  remove: (bookId: number) => http.del(`/me/reading/${bookId}`),
  mine: () => http.get<Reading[]>('/me/reading'),
  stats: () => http.get<ReadingStats>('/me/stats'),
  setGoal: (goal: number | null) => http.put<ReadingStats>('/me/goal', { goal }),
  favorites: () => http.get<BookSummary[]>('/me/favorites'),
  favorite: (bookId: number, on: boolean) =>
    on ? http.put<void>(`/books/${bookId}/favorite`) : http.del(`/books/${bookId}/favorite`),
}

export interface NewHighlight {
  bookId: number
  startBlock: number
  startChar: number
  endBlock: number
  endChar: number
  quote: string
  note?: string | null
  color: HighlightColor
}

export const highlightsApi = {
  forBook: (bookId: number) => http.get<Highlight[]>('/me/highlights', { bookId }),
  all: () => http.get<Highlight[]>('/me/highlights'),
  add: (body: NewHighlight) => http.post<Highlight>('/me/highlights', body),
  update: (id: number, body: { note?: string | null; color?: HighlightColor }) => http.patch<Highlight>(`/me/highlights/${id}`, body),
  remove: (id: number) => http.del(`/me/highlights/${id}`),
}

export const challengesApi = {
  list: () => http.get<Challenge[]>('/challenges'),
  create: (body: { title: string; description?: string | null; goal: number; startsOn: string; endsOn: string }) => http.post<Challenge>('/challenges', body),
  remove: (id: number) => http.del(`/challenges/${id}`),
  join: (id: number, on: boolean) => (on ? http.put<Challenge>(`/challenges/${id}/join`) : http.del<Challenge>(`/challenges/${id}/join`)),
}

export const librarianApi = {
  status: () => http.get<LibrarianStatus>('/librarian'),
  ask: (messages: LibrarianMessage[]) => http.post<LibrarianAnswer>('/librarian', { messages }),
}

export const adminApi = {
  overview: () => http.get<AdminOverview>('/admin/overview'),
  storage: () => http.get<StorageStatus>('/admin/storage'),
  activity: (query: { q?: string; action?: string; page?: number; size?: number }) =>
    http.get<Page<ActivityEntry>>('/admin/activity', query),
  actions: () => http.get<string[]>('/admin/activity/actions'),
  reviews: (query: { q?: string; rating?: number; page?: number; size?: number }) =>
    http.get<Page<AdminReview>>('/admin/reviews', query),
  resetPassword: (userId: number, newPassword: string) =>
    http.post<void>(`/admin/users/${userId}/password`, { newPassword }),
  bulk: (body: { ids: number[]; action: BulkAction; genre?: string }) => http.post<BulkResult>('/admin/books/bulk', body),
  importGutenberg: (gutenbergId: number, copies: number) =>
    http.post<BookDetail>('/admin/gutenberg', { gutenbergId, copies }),
  texts: () => http.get<TextStoreStatus>('/admin/texts'),
  storeTexts: (limit: number) => http.post<TextStoreStatus>('/admin/texts', { limit }),
}

export const settingsApi = {
  get: () => http.get<Settings>('/settings'),
  update: (body: Settings) => http.put<Settings>('/settings', body),
}

/** Book details for an ISBN, looked up by the server so provider keys and limits stay there. Nothing is saved. */
export const isbnApi = {
  lookup: (isbn: string) => http.get<IsbnLookup>(`/isbn/${encodeURIComponent(isbn.replace(/[\s-]/g, ''))}`),
}

export const reportsApi = {
  get: (kind: ReportKind, query: { from?: string; to?: string; group?: ReportGroup }) => http.get<Report>(`/reports/${kind}`, query),
  /** One table of a report as a CSV file, with the same dates and grouping. */
  exportCsv: (kind: ReportKind, query: { from?: string; to?: string; group?: ReportGroup; table: string }) =>
    request<Response>(`/reports/${kind}`, { raw: true, query: { ...query, format: 'csv' } }),
}
