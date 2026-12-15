import pg from 'pg'

/** The few things the server needs from Postgres. Rows come back with bigint ids as plain numbers. */
export interface Db {
  query<T = Row>(sql: string, params?: unknown[]): Promise<T[]>
  /** Runs fn in one transaction. Inside a transaction, tx just runs fn in the same one. */
  tx<T>(fn: (db: Db) => Promise<T>): Promise<T>
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Row = Record<string, any>

export async function one<T = Row>(db: Db, sql: string, params?: unknown[]): Promise<T | null> {
  const rows = await db.query<T>(sql, params)
  return rows[0] ?? null
}

export async function count(db: Db, sql: string, params?: unknown[]): Promise<number> {
  const rows = await db.query<{ n: number }>(sql, params)
  return Number(rows[0]?.n ?? 0)
}

// Ids and counts are bigint (int8) and amounts are numeric; both fit safely in a JS number here.
pg.types.setTypeParser(20, (v) => Number(v))
pg.types.setTypeParser(1700, (v) => Number(v))

type Queryable = { query: (sql: string, params?: unknown[]) => Promise<{ rows: Row[] }> }

function wrap(conn: Queryable, inTx: boolean, begin: () => Promise<{ conn: Queryable; release: (err?: unknown) => Promise<void> }>): Db {
  const db: Db = {
    async query<T>(sql: string, params?: unknown[]) {
      const res = await conn.query(sql, params)
      return res.rows as T[]
    },
    async tx<T>(fn: (db: Db) => Promise<T>): Promise<T> {
      if (inTx) return fn(db)
      const { conn: c, release } = await begin()
      const inner = wrap(c, true, begin)
      try {
        const result = await fn(inner)
        await release()
        return result
      } catch (e) {
        await release(e)
        throw e
      }
    },
  }
  return db
}

/** A database backed by a node-postgres pool, as used on Neon. */
export function poolDb(pool: pg.Pool): Db {
  return wrap(pool, false, async () => {
    const client = await pool.connect()
    await client.query('begin')
    return {
      conn: client,
      async release(err?: unknown) {
        try {
          await client.query(err ? 'rollback' : 'commit')
        } finally {
          client.release()
        }
      },
    }
  })
}

/** Turns Postgres unique and foreign key errors into the old server's "conflicts" message. */
export function isIntegrityError(e: unknown): boolean {
  const code = (e as { code?: string })?.code
  return code === '23505' || code === '23503'
}
