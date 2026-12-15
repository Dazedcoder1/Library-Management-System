/**
 * Runs the API on this computer at http://localhost:8080 against the Postgres in DATABASE_URL
 * (a Neon branch or a local Postgres). Files are kept in memory unless S3_* settings are given.
 */
import { serve } from '@hono/node-server'
import pg from 'pg'
import { createApp } from '../src/app'
import { configFromEnv } from '../src/context'
import { poolDb } from '../src/db'
import { HttpGutenbergClient } from '../src/gutenberg'
import { storageFromEnv } from '../src/storage'

if (!process.env.DATABASE_URL) {
  console.error('Set DATABASE_URL to a Postgres connection string first.')
  process.exit(1)
}
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL })
const app = createApp({
  db: poolDb(pool),
  storage: storageFromEnv(process.env),
  gutenberg: new HttpGutenbergClient(),
  config: configFromEnv(process.env),
  now: () => new Date(),
  defer: (work) => void work.catch((e) => console.error(e)),
})
const port = Number(process.env.PORT) || 8080
serve({ fetch: app.fetch, port }, () => console.log(`Shelfwise API on http://localhost:${port}`))
