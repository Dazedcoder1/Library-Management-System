import { randomBytes } from 'node:crypto'
import { PGlite, types } from '@electric-sql/pglite'
import pg from 'pg'
import { afterEach, beforeEach, expect } from 'vitest'
import { createApp } from '../src/app'
import type { Config, Deps } from '../src/context'
import { poolDb, type Db, type Row } from '../src/db'
import type { GutenbergClient } from '../src/gutenberg'
import type { BookMetadata, MetadataClient } from '../src/metadata'
import { ApiException } from '../src/errors'
import { MemoryStorage } from '../src/storage'
import { clearTextCache } from '../src/texts'

export const START = new Date('2026-03-02T09:00:00Z')
export const DAY = 24 * 60 * 60 * 1000

type Conn = {
  query: (sql: string, params?: unknown[]) => Promise<{ rows: Row[] }>
  exec: (sql: string) => Promise<{ rows: Row[] }[]>
}

async function run(conn: Conn, sql: string, params?: unknown[]): Promise<Row[]> {
  if (!params || params.length === 0) {
    // Like node-postgres, a query without parameters may hold several statements (the migrations do).
    const results = await conn.exec(sql)
    return results.at(-1)?.rows ?? []
  }
  return (await conn.query(sql, params)).rows
}

/**
 * A database in memory (PGlite, real Postgres compiled to WebAssembly). It has one connection, so queries and
 * transactions take turns, the way they would queue for a pool of one.
 */
export async function memoryDb(): Promise<{ db: Db; close: () => Promise<void> }> {
  const pg = new PGlite({ parsers: { [types.INT8]: (v: string) => Number(v), [types.NUMERIC]: (v: string) => Number(v) } })
  let queue: Promise<unknown> = Promise.resolve()
  const turn = <T>(fn: () => Promise<T>): Promise<T> => {
    const p = queue.then(fn)
    queue = p.catch(() => undefined)
    return p
  }
  const inTx = (conn: Conn): Db => {
    const db: Db = {
      query: async <T>(sql: string, params?: unknown[]) => (await run(conn, sql, params)) as T[],
      tx: (fn) => fn(db),
    }
    return db
  }
  const db: Db = {
    query: <T>(sql: string, params?: unknown[]) => turn(async () => (await run(pg as unknown as Conn, sql, params)) as T[]),
    tx: (fn) => turn(() => pg.transaction((tx) => fn(inTx(tx as unknown as Conn)))),
  }
  return { db, close: () => pg.close() }
}

/**
 * With TEST_DATABASE_URL set (a Postgres user who may create databases), each test gets its own new database on
 * that server instead, so the same tests also run against real Postgres through node-postgres, as on Neon.
 */
async function postgresDb(url: string): Promise<{ db: Db; close: () => Promise<void> }> {
  const name = `shelfwise_test_${randomBytes(6).toString('hex')}`
  const admin = new pg.Client({ connectionString: url })
  await admin.connect()
  await admin.query(`create database ${name}`)
  const target = new URL(url)
  target.pathname = `/${name}`
  const pool = new pg.Pool({ connectionString: target.toString(), max: 5 })
  return {
    db: poolDb(pool),
    close: async () => {
      await pool.end()
      await admin.query(`drop database if exists ${name}`)
      await admin.end()
    },
  }
}

export function testDb() {
  const url = process.env.TEST_DATABASE_URL
  return url ? postgresDb(url) : memoryDb()
}

export class FakeGutenberg implements GutenbergClient {
  texts = new Map<number, string>()
  records = new Map<number, string>()
  textCalls = 0
  async fetchText(id: number) {
    this.textCalls++
    return this.texts.get(id) ?? null
  }
  async fetchRdf(id: number) {
    return this.records.get(id) ?? null
  }
  htmls = new Map<number, string>()
  htmlCalls = 0
  async fetchHtml(id: number) {
    this.htmlCalls++
    return this.htmls.get(id) ?? null
  }
}

/** Book details by ISBN, set by each test. A record of null makes the provider fail. */
export class FakeMetadata implements MetadataClient {
  readonly name = 'Open Library'
  records = new Map<string, BookMetadata | null>()
  calls = 0
  async lookup(isbn: string) {
    this.calls++
    if (!this.records.has(isbn)) return null
    const r = this.records.get(isbn)
    if (r === null) throw new ApiException(502, "Open Library didn't answer. Try again in a minute, or type the details in.")
    return r!
  }
}

export interface Res {
  status: number
  body: any // eslint-disable-line @typescript-eslint/no-explicit-any
  headers: Headers
  bytes: Uint8Array
}

let seq = 0

/** A fresh library for each test: its own database, a clock the test moves, and fake Project Gutenberg. */
export class TestLibrary {
  now = START.getTime()
  gutenberg = new FakeGutenberg()
  metadata = new FakeMetadata()
  storage = new MemoryStorage()
  deferred: Promise<unknown>[] = []
  deps!: Deps
  app!: ReturnType<typeof createApp>
  admin = ''
  private closeDb: () => Promise<void> = async () => {}

  async start(config: Partial<Config> = {}, setUpAdmin = true) {
    this.now = START.getTime()
    this.gutenberg = new FakeGutenberg()
    this.metadata = new FakeMetadata()
    this.storage = new MemoryStorage()
    this.deferred = []
    const { db, close } = await testDb()
    this.closeDb = close
    this.deps = {
      db,
      storage: this.storage,
      gutenberg: this.gutenberg,
      metadata: this.metadata,
      config: { timeZone: 'UTC', jwtTtlHours: 12, corsOrigins: ['http://localhost:5173'], seedFreeBooks: false, jwtSecret: 'test-secret', ...config },
      now: () => new Date(this.now),
      defer: (p) => { this.deferred.push(p) },
    }
    this.app = createApp(this.deps)
    clearTextCache()
    if (setUpAdmin) {
      const res = await this.post('/auth/setup', null, { fullName: 'Admin', email: 'admin@library.local', password: 'admin-password' })
      expect(res.status, JSON.stringify(res.body)).toBe(200)
      this.admin = res.body.token
    }
    return this
  }

  async stop() {
    await Promise.allSettled(this.deferred)
    await this.closeDb()
  }

  advance(ms: number) {
    this.now += ms
  }

  /** Waits for background work, such as storing book texts. */
  async settle() {
    while (this.deferred.length) await this.deferred.shift()
  }

  async raw(url: string, init: RequestInit = {}): Promise<Res> {
    const res = await this.app.request(url, init)
    const bytes = new Uint8Array(await res.arrayBuffer())
    const text = new TextDecoder().decode(bytes)
    let body: unknown = null
    if (text && (res.headers.get('content-type') ?? '').includes('json')) body = JSON.parse(text)
    else if (text) body = text
    return { status: res.status, body, headers: res.headers, bytes }
  }

  call(method: string, path: string, token: string | null, body?: unknown) {
    const headers: Record<string, string> = {}
    if (token) headers.Authorization = `Bearer ${token}`
    if (body !== undefined && body !== null) headers['Content-Type'] = 'application/json'
    return this.raw(`/api${path}`, { method, headers, body: body == null ? undefined : JSON.stringify(body) })
  }
  get(path: string, token: string | null = null) { return this.call('GET', path, token) }
  post(path: string, token: string | null, body?: unknown) { return this.call('POST', path, token, body) }
  put(path: string, token: string | null, body?: unknown) { return this.call('PUT', path, token, body) }
  patch(path: string, token: string | null, body?: unknown) { return this.call('PATCH', path, token, body) }
  delete(path: string, token: string | null) { return this.call('DELETE', path, token) }

  upload(path: string, token: string | null, name: string, data: Uint8Array | string) {
    const form = new FormData()
    form.append('file', new Blob([typeof data === 'string' ? data : new Uint8Array(data)]), name)
    const headers: Record<string, string> = {}
    if (token) headers.Authorization = `Bearer ${token}`
    return this.raw(`/api${path}`, { method: 'POST', headers, body: form })
  }

  async login(email: string, password: string): Promise<string> {
    return ok(await this.post('/auth/login', null, { email, password })).token
  }

  /** Registers a new member and returns their token, id and card number. */
  async newMember(name: string) {
    const body = ok(await this.post('/auth/register', null, { fullName: name, email: `m${++seq}@test.local`, password: 'password1' }), 201)
    return { token: body.token as string, id: body.user.id as number, card: body.user.cardNumber as string }
  }

  /** Creates a book with the given number of copies and returns its detail. */
  async newBook(title: string, authors: string, genre: string, copies: number) {
    return ok(await this.post('/books', this.admin, { title, authors, genre, copies, language: 'English' }), 201)
  }
}

/** Checks the status and returns the body. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function ok(res: Res, status = 200): any {
  expect(res.status, `body: ${typeof res.body === 'string' ? res.body : JSON.stringify(res.body)}`).toBe(status)
  return res.body
}

/** Starts a fresh library before each test in the file and stops it after. */
export function library(config: Partial<Config> = {}): TestLibrary {
  const lib = new TestLibrary()
  beforeEach(async () => {
    await lib.start(config)
  })
  afterEach(() => lib.stop())
  return lib
}
