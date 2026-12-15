import { attachDatabasePool, waitUntil } from '@neon/functions'
import pg from 'pg'
import { createApp } from '../src/app'
import { configFromEnv } from '../src/context'
import { poolDb } from '../src/db'
import { HttpGutenbergClient } from '../src/gutenberg'
import { storageFromEnv } from '../src/storage'

// Neon gives the function DATABASE_URL (pooled) and, for the bucket in neon.ts, its AWS_* storage keys.
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 5 })
attachDatabasePool(pool)

export default createApp({
  db: poolDb(pool),
  storage: storageFromEnv(process.env),
  gutenberg: new HttpGutenbergClient(),
  config: configFromEnv(process.env),
  now: () => new Date(),
  defer: (work) => waitUntil(work),
})
