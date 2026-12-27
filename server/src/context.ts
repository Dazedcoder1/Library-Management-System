import type { Db } from './db'
import type { GutenbergClient } from './gutenberg'
import type { MetadataClient } from './metadata'
import type { FileStorage } from './storage'

export interface Config {
  /** Time zone for "due today" and the daily charts. */
  timeZone: string
  jwtTtlHours: number
  /** Web addresses allowed to call the API from a browser. */
  corsOrigins: string[]
  /** Start an empty library with the bundled free Project Gutenberg books. */
  seedFreeBooks: boolean
  /** The key that signs login tokens. When unset, the server makes one and keeps it in the database. */
  jwtSecret?: string
  /**
   * The AI librarian, switched on only when the library's own Anthropic API key is set (ANTHROPIC_API_KEY).
   * Each question is billed to that key, so members get a few questions a day.
   */
  librarian?: { model: string; dailyLimit: number }
}

export interface Deps {
  db: Db
  storage: FileStorage
  gutenberg: GutenbergClient
  /** Where ISBN lookups go. Open Library when unset. */
  metadata?: MetadataClient
  config: Config
  now: () => Date
  /** Keeps background work alive after the response (Neon's waitUntil). */
  defer: (work: Promise<unknown>) => void
}

export type Role = 'ADMIN' | 'LIBRARIAN' | 'MEMBER'
export const ROLES: readonly Role[] = ['ADMIN', 'LIBRARIAN', 'MEMBER']
export type UserStatus = 'ACTIVE' | 'SUSPENDED'
export const USER_STATUSES: readonly UserStatus[] = ['ACTIVE', 'SUSPENDED']

export interface User {
  id: number
  email: string
  password_hash: string
  full_name: string
  phone: string | null
  role: Role
  card_number: string
  status: UserStatus
  created_at: Date
  reading_goal: number | null
}

export const isStaff = (u: User) => u.role === 'ADMIN' || u.role === 'LIBRARIAN'

export function configFromEnv(env: NodeJS.ProcessEnv): Config {
  const origins = env.CORS_ORIGINS ?? env.APP_CORS_ORIGINS ?? 'https://dazedcoder1.github.io,http://localhost:5173'
  return {
    timeZone: env.APP_TIME_ZONE || 'Asia/Kolkata',
    jwtTtlHours: Math.max(1, Number(env.APP_JWT_TTL_HOURS) || 12),
    corsOrigins: origins.split(',').map((s) => s.trim().replace(/\/+$/, '')).filter(Boolean),
    seedFreeBooks: env.APP_SEED_FREE_BOOKS !== 'false',
    jwtSecret: env.JWT_SECRET || env.APP_JWT_SECRET || undefined,
    librarian: env.ANTHROPIC_API_KEY
      ? { model: env.LIBRARIAN_MODEL || 'claude-opus-5-5', dailyLimit: Math.max(1, Number(env.LIBRARIAN_DAILY_LIMIT) || 20) }
      : undefined,
  }
}
