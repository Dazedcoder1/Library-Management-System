// Types mirror docs/API.md. Keep them in sync with the backend contract.

export type Role = 'ADMIN' | 'LIBRARIAN' | 'MEMBER'
export type UserStatus = 'ACTIVE' | 'SUSPENDED'

export interface User {
  id: number
  email: string
  fullName: string
  phone: string | null
  role: Role
  cardNumber: string
  status: UserStatus
  createdAt: string
  activeLoans: number
  overdueLoans: number
  outstandingFines: number
}

export interface SetupStatus {
  /** No accounts yet: the setup page creates the first admin. */
  needsSetup: boolean
  /** The sample sign-ins (admin@library.local and friends) exist. */
  demoAccounts: boolean
}

export interface AuthResponse {
  token: string
  expiresAt: string
  user: User
}

export interface ApiErrorBody {
  status: number
  error: string
  message: string
  fieldErrors?: Record<string, string>
}

export interface Page<T> {
  content: T[]
  page: number
  size: number
  totalElements: number
  totalPages: number
}

export type CopyStatus = 'AVAILABLE' | 'ON_LOAN' | 'ON_HOLD_SHELF' | 'DAMAGED' | 'LOST' | 'WITHDRAWN'

/** How worn a physical copy is. Whether it can be lent is its status, kept apart from this. */
export type CopyCondition = 'NEW' | 'GOOD' | 'FAIR' | 'POOR'

export interface Copy {
  id: number
  barcode: string
  status: CopyStatus
  shelfLocation: string | null
  condition: CopyCondition
  acquiredAt: string
  dueAt?: string | null
}

/** A copy in the inventory list, with the book it belongs to. */
export interface InventoryCopy extends Copy {
  bookId: number
  bookTitle: string
  bookAuthors: string
  isbn: string | null
  genre: string | null
  loanCount: number
}

export interface InventorySummary {
  titles: number
  copies: number
  byStatus: Record<CopyStatus, number>
  byCondition: Record<CopyCondition, number>
}

/** One loan in a copy's lending history. */
export interface CopyLoan {
  id: number
  memberId: number
  memberName: string
  memberCard: string
  checkedOutAt: string
  dueAt: string
  returnedAt: string | null
  status: LoanStatus
  returnCondition: ReturnCondition | null
}

export interface BulkCopyChange {
  ids: number[]
  shelfLocation?: string
  clearShelf?: boolean
  condition?: CopyCondition
  status?: 'AVAILABLE' | 'DAMAGED' | 'WITHDRAWN'
}

export interface BookSummary {
  id: number
  isbn: string | null
  title: string
  subtitle: string | null
  authors: string
  genre: string | null
  language: string | null
  publishedYear: number | null
  coverUrl: string | null
  totalCopies: number
  availableCopies: number
  averageRating: number
  ratingCount: number
  /** A free edition that opens in the reader. */
  freeOnline?: boolean
  /** What the book costs to buy, in the library's currency. Null for books that aren't sold. */
  price?: number | null
}

export interface Review {
  id: number
  bookId: number
  rating: number
  comment: string | null
  memberName: string
  createdAt: string
  mine: boolean
}

export type LoanStatus = 'ACTIVE' | 'RETURNED' | 'LOST'

export interface Loan {
  id: number
  bookId: number
  bookTitle: string
  bookAuthors: string
  coverUrl: string | null
  copyId: number
  barcode: string
  memberId: number
  memberName: string
  memberCard: string
  checkedOutAt: string
  dueAt: string
  returnedAt: string | null
  renewals: number
  maxRenewals: number
  status: LoanStatus
  overdue: boolean
  daysOverdue: number
  accruedFine: number
  canRenew: boolean
  /** Why an active loan can't be renewed right now, in words for the reader; null when it can (or the loan has ended). */
  renewBlockedReason: string | null
  /** The librarian who issued it; null for loans from before the desk kept this. */
  issuedByName: string | null
  /** The librarian who checked it in or marked it lost. */
  returnedByName: string | null
  returnCondition: ReturnCondition | null
}

export type ReturnCondition = 'GOOD' | 'DAMAGED' | 'LOST'

export interface LoanRenewal {
  renewedAt: string
  renewedByName: string | null
  /** True when the borrower renewed it themselves, false when it was renewed at the desk. */
  byMember: boolean
  oldDueAt: string
  newDueAt: string
}

/** A librarian who has issued or checked in at least one loan, for filtering the transaction history. */
export interface LoanLibrarian {
  id: number
  fullName: string
}

/** What renewing a loan would do, and every reason it can't, before anything changes. */
export interface RenewalPreview {
  loan: Loan
  eligible: boolean
  problems: string[]
  /** The due date after renewing; null when the loan has ended. */
  newDueAt: string | null
  renewalDays: number
  renewalsLeft: number
  /** Other members waiting for this book. */
  waitingHolds: number
}

/** One loan with its renewals and charges, for the transaction history and receipts. */
export interface LoanDetail extends Loan {
  renewalHistory: LoanRenewal[]
  fines: Fine[]
}

export interface CheckoutPreviewMember {
  id: number
  fullName: string
  cardNumber: string
  status: 'ACTIVE' | 'SUSPENDED'
  activeLoans: number
  overdueLoans: number
  outstandingFines: number
}

export interface CheckoutPreviewCopy {
  id: number
  barcode: string
  status: CopyStatus
  shelfLocation: string | null
  bookId: number
  bookTitle: string
  bookAuthors: string
  coverUrl: string | null
}

/** What an issue would do, worked out by the server without changing anything. */
export interface CheckoutPreview {
  member: CheckoutPreviewMember
  copy: CheckoutPreviewCopy
  dueAt: string
  loanDays: number
  maxActiveLoans: number
  /** Lending it collects the member's own hold on the book. */
  fulfilsHold: boolean
  /** Every reason it can't be issued now; empty when it can. */
  problems: string[]
}

/** What a return would do, including the late fee the server would charge. */
export interface ReturnPreview {
  loan: Loan
  daysLate: number
  overdueFine: number
  /** The member first in the hold queue, who gets the copy if it comes back in good condition. */
  nextInLine: string | null
}

export type HoldStatus = 'WAITING' | 'READY' | 'FULFILLED' | 'CANCELLED' | 'EXPIRED'

export interface Hold {
  id: number
  bookId: number
  bookTitle: string
  bookAuthors: string
  coverUrl: string | null
  memberId: number
  memberName: string
  memberCard: string
  status: HoldStatus
  placedAt: string
  readyAt: string | null
  expiresAt: string | null
  position: number
  copyBarcode: string | null
}

export interface BookDetail extends BookSummary {
  publisher: string | null
  pages: number | null
  description: string | null
  tags: string[]
  createdAt: string
  copies: Copy[]
  holdQueueLength: number
  myHold: Hold | null
  myLoan: Loan | null
  myReview: Review | null
  readUrl: string | null
  /** Where to buy a paid book (an https address set by the staff). */
  buyUrl?: string | null
  readable: boolean
  favorite: boolean
  myProgress: number | null
  file?: BookFile | null
}

export interface BookFile {
  name: string
  type: string
  size: number
}

export interface FileLink extends BookFile {
  url: string
  expiresAt: string
}

export interface StorageStatus {
  /** neon: Neon storage; s3: an S3 bucket of your own; memory: kept until the server restarts; local: the demo. */
  kind: 'neon' | 's3' | 'memory' | 'local'
  location: string
  bookFiles: number
  uploadedCovers: number
}

export interface BookRequest {
  isbn?: string | null
  title: string
  subtitle?: string | null
  authors: string
  publisher?: string | null
  publishedYear?: number | null
  genre?: string | null
  language?: string | null
  pages?: number | null
  description?: string | null
  coverUrl?: string | null
  tags?: string[]
  copies?: number
  shelfLocation?: string | null
  readUrl?: string | null
  price?: number | null
  buyUrl?: string | null
}

export type FineReason = 'OVERDUE' | 'LOST' | 'DAMAGE' | 'OTHER'
export type FineStatus = 'UNPAID' | 'PAID' | 'WAIVED'

export interface Fine {
  id: number
  memberId: number
  memberName: string
  memberCard: string
  loanId: number | null
  bookTitle: string | null
  /** The whole charge. */
  amount: number
  /** What has been paid towards it so far. */
  paidAmount: number
  /** What is still owed: nothing once it is paid or waived. */
  balance: number
  reason: FineReason
  status: FineStatus
  note: string | null
  createdAt: string
  resolvedAt: string | null
  /** The staff member who took the last payment or waived it. */
  resolvedByName: string | null
}

export type PaymentMethod = 'CASH' | 'CARD' | 'TRANSFER' | 'OTHER'

/** One payment taken at the desk against a fine. */
export interface FinePayment {
  id: number
  fineId: number
  memberId: number
  memberName: string
  memberCard: string
  amount: number
  method: PaymentMethod
  reference: string | null
  /** What was still owed on the fine after this payment. */
  balanceAfter: number
  fineAmount: number
  fineReason: FineReason
  bookTitle: string | null
  receivedByName: string | null
  paidAt: string
}

export interface PaymentResult {
  fine: Fine
  payment: FinePayment
}

export interface FineDetail {
  fine: Fine
  payments: FinePayment[]
}

export interface MoneyTotal {
  count: number
  amount: number
}

/** What is owed now, and what was charged, collected and waived between two dates (yyyy-mm-dd, both included). */
export interface FineSummary {
  from: string
  to: string
  outstanding: MoneyTotal
  partlyPaid: number
  outstandingOverdue: number
  outstandingLost: number
  outstandingOther: number
  charged: MoneyTotal
  collected: MoneyTotal
  paidInFull: number
  waived: MoneyTotal
}

export interface ReturnResult {
  loan: Loan
  fine: Fine | null
  damageFine: Fine | null
  holdReadyFor: { holdId: number; memberName: string } | null
}

export interface MeSummary {
  activeLoans: number
  overdueLoans: number
  holdsReady: number
  holdsWaiting: number
  outstandingFines: number
  dueSoon: number
}

export type StaffAlertType =
  | 'STAFF_OVERDUE'
  | 'STAFF_HOLD_REQUEST'
  | 'STAFF_AWAITING'
  | 'STAFF_EXPIRING'
  | 'STAFF_INVENTORY'
  | 'STAFF_DAMAGED'
  | 'STAFF_LOST'
  | 'STAFF_PAYMENT'
  | 'STAFF_ANNOUNCE'

export type NotificationType =
  | 'DUE_SOON'
  | 'OVERDUE'
  | 'HOLD_PLACED'
  | 'HOLD_READY'
  | 'HOLD_REMINDER'
  | 'HOLD_EXPIRED'
  | 'HOLD_CANCELLED'
  | 'FINE'
  | 'INFO'
  | StaffAlertType

/** A staff member's own preferences. Library-wide lending rules stay in the admin's settings. */
export interface StaffPreferences {
  tableDensity: 'comfortable' | 'compact'
  catalogueView: 'grid' | 'list'
  circulationTab: 'ACTIVE' | 'OVERDUE' | 'RETURNED' | 'LOST' | 'ALL'
  dashboardRange: '7' | '30' | '90' | '365'
  mutedAlerts: StaffAlertType[]
  reduceMotion: boolean
  largerText: boolean
}

/** `personal` is everything that isn't a staff alert. */
export type NotificationCategory = 'personal' | StaffAlertType

/** Unread notifications in all, and for each kind. */
export interface NotificationCounts {
  unread: number
  byType: Partial<Record<NotificationType, number>>
}

export interface AppNotification {
  id: number
  type: NotificationType
  title: string
  message: string
  link: string | null
  read: boolean
  createdAt: string
}

export interface Dashboard {
  totals: {
    titles: number
    copies: number
    availableCopies: number
    members: number
    activeLoans: number
    titlesOnLoan: number
    overdueLoans: number
    dueToday: number
    holdsWaiting: number
    holdsReady: number
    outstandingFines: number
  }
  loansByDay: { date: string; checkouts: number; returns: number }[]
  popularBooks: { bookId: number; title: string; authors: string; coverUrl: string | null; loans: number }[]
  genreBreakdown: { genre: string; count: number }[]
  recentActivity: ActivityEntry[]
}

/** Figures for the staff overview's charts, over a date range and optionally one genre. */
export interface DashboardAnalytics {
  from: string
  to: string
  genre: string | null
  summary: { checkouts: number; returns: number; holdsPlaced: number; newMembers: number }
  days: { date: string; checkouts: number; returns: number; overdue: number; holdsPlaced: number }[]
  months: { month: string; checkouts: number; returns: number }[]
  popularBooks: { bookId: number; title: string; authors: string; coverUrl: string | null; loans: number }[]
  activeMembers: { memberId: number; name: string; loans: number }[]
  genres: { genre: string; titles: number; checkouts: number }[]
  inventory: { status: CopyStatus; count: number }[]
  holdDemand: { bookId: number; title: string; authors: string; coverUrl: string | null; waiting: number; availableCopies: number }[]
}

export type ActivityCategory = 'all' | 'circulation' | 'reservations' | 'members' | 'fines' | 'inventory'

export interface Settings {
  libraryName: string
  currency: string
  loanDays: number
  renewalDays: number
  maxRenewals: number
  maxActiveLoans: number
  finePerDay: number
  maxFinePerLoan: number
  lostItemFee: number
  holdPickupDays: number
  fineBlockThreshold: number
  announcement?: string | null
  allowRegistration?: boolean
  readerEnabled?: boolean
}

export interface Chapter {
  title: string
  offset: number
}

export interface Illustration {
  /** The picture on www.gutenberg.org. */
  src: string
  alt: string
  caption: string | null
  /** Text just before and just after the picture, used to find its place in the text. */
  before: string
  after: string
}

export interface BookText {
  bookId: number
  title: string
  authors: string
  text: string
  chapters: Chapter[]
  sourceUrl: string
  illustrations: Illustration[]
}

export interface Reading {
  bookId: number
  title: string
  authors: string
  coverUrl: string | null
  genre: string | null
  position: number
  percent: number
  startedAt: string
  updatedAt: string
  finishedAt: string | null
}

export interface ReadingStats {
  readingGoal: number | null
  finishedThisYear: number
  finishedTotal: number
  inProgress: number
  saved: number
  /** Days in a row with some reading, counting today or yesterday. */
  streakDays: number
  bestStreak: number
  /** Days with reading in the last five weeks, as YYYY-MM-DD. */
  recentDays: string[]
  genresFinished: number
}

export type HighlightColor = 'yellow' | 'green' | 'blue' | 'pink'

/** A marked passage. Places are a block (its offset in the book) and a character in that block's shown text. */
export interface Highlight {
  id: number
  bookId: number
  title: string
  authors: string
  startBlock: number
  startChar: number
  endBlock: number
  endChar: number
  quote: string
  note: string | null
  color: HighlightColor
  createdAt: string
  updatedAt: string
}

export interface ChallengeLeader {
  name: string
  finished: number
  you: boolean
}

export interface Challenge {
  id: number
  title: string
  description: string | null
  goal: number
  startsOn: string
  endsOn: string
  status: 'UPCOMING' | 'ACTIVE' | 'ENDED'
  members: number
  joined: boolean
  finished: number
  leaders: ChallengeLeader[]
}

export interface AdminOverview {
  users: { total: number; admins: number; librarians: number; members: number; suspended: number }
  books: { titles: number; copies: number; freeBooks: number; textsStored: number }
  reading: { readers: number; booksStarted: number; booksFinished: number }
  reviews: number
  signupsByDay: { date: string; count: number }[]
  mostRead: { bookId: number; title: string; authors: string; coverUrl: string | null; readers: number }[]
}

export interface ActivityEntry {
  id: number
  actorName: string
  action: string
  details: string
  createdAt: string
  /** What the activity is about, for a link; null on older entries and for things since deleted. */
  entityType: 'BOOK' | 'MEMBER' | null
  entityId: number | null
}

export interface AdminReview {
  id: number
  bookId: number
  bookTitle: string
  memberId: number
  memberName: string
  rating: number
  comment: string | null
  createdAt: string
}

export type BulkAction = 'DELETE' | 'SET_GENRE' | 'ADD_COPY'

export interface BulkResult {
  done: number
  skipped: number
  errors: string[]
}

export interface TextStoreStatus {
  freeBooks: number
  stored: number
  running: boolean
  queued: number
  done: number
  failed: number
  lastError: string | null
}

export interface ImportResult {
  imported: number
  skipped: number
  errors: string[]
  /** Set when the file was only checked: nothing was saved. */
  dryRun?: boolean
}

export interface LibrarianStatus {
  enabled: boolean
  /** Questions each member can ask a day, when the library pays for AI answers. */
  dailyLimit: number | null
  /** The demo site matches words instead of asking an AI. */
  keywordsOnly?: boolean
}

export interface LibrarianMessage {
  role: 'user' | 'assistant'
  text: string
}

export interface LibrarianAnswer {
  reply: string
  books: BookSummary[]
}

/** What the library's metadata provider knows about one edition. Every field may be missing. */
export interface BookMetadata {
  title: string | null
  subtitle: string | null
  authors: string | null
  publisher: string | null
  publishedDate: string | null
  publishedYear: number | null
  description: string | null
  language: string | null
  pages: number | null
  coverUrl: string | null
  subjects: string[]
}

/** The answer to an ISBN lookup, with any book already saved under that ISBN in either form. */
export interface IsbnLookup {
  isbn: string
  provider: string
  found: boolean
  metadata: BookMetadata | null
  existing: { id: number; title: string; authors: string } | null
}

/** Whether a member can borrow right now under the library's rules, worked out by the server. */
export interface MemberEligibility {
  canBorrow: boolean
  /** Every reason they can't, in the desk's words. Empty when they can. */
  problems: string[]
  activeLoans: number
  maxActiveLoans: number
  loansLeft: number
  overdueLoans: number
  outstandingFines: number
  /** Unpaid fines at or above this stop borrowing; null when fines never do. */
  fineBlockThreshold: number | null
  loanDays: number
  maxRenewals: number
}

/** Counts for the reservations workspace. */
export interface HoldSummary {
  waiting: number
  ready: number
  active: number
  /** Ready holds whose pickup time ends within a day. */
  expiringWithinDay: number
  expired: number
  cancelled: number
  fulfilled: number
  /** Average days from placing a hold to its copy being ready, over the last 90 days; null with nothing to measure. */
  averageWaitDays: number | null
  waitSample: number
}

export type ReportKind = 'circulation' | 'inventory' | 'members' | 'financial'
export type ReportGroup = 'day' | 'week' | 'month'
export type ReportCell = string | number | null

export interface ReportColumn {
  key: string
  label: string
  kind: 'text' | 'number' | 'money' | 'date' | 'datetime' | 'percent'
}

export interface ReportTable {
  key: string
  title: string
  note: string | null
  columns: ReportColumn[]
  rows: Record<string, ReportCell>[]
}

export interface ReportFigure {
  label: string
  value: number
  kind: 'number' | 'money'
  hint: string | null
}

/** One operational report over a date range (yyyy-mm-dd, both included, in the library's time zone). */
export interface Report {
  kind: ReportKind
  title: string
  from: string
  to: string
  group: ReportGroup
  currency: string
  generatedAt: string
  figures: ReportFigure[]
  tables: ReportTable[]
}
