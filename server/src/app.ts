import { Hono } from 'hono'
import { cors } from 'hono/cors'
import type { Deps, User } from './context'
import { one, isIntegrityError } from './db'
import { ApiException, errorBody } from './errors'
import type { AppEnv } from './http'
import { verify } from './jwt'
import { prepare } from './startup'
import { authRoutes } from './routes/auth'
import { userRoutes } from './routes/users'
import { bookRoutes } from './routes/books'
import { circulationRoutes } from './routes/circulation'
import { readingRoutes } from './routes/reading'
import { adminRoutes } from './routes/admin'
import { fileRoutes } from './routes/files'
import { miscRoutes } from './routes/misc'
import { highlightRoutes } from './routes/highlights'
import { challengeRoutes } from './routes/challenges'
import { librarianRoutes } from './routes/librarian'
import { dashboardRoutes } from './routes/dashboard'
import { inventoryRoutes } from './routes/inventory'
import { isbnRoutes } from './routes/isbn'
import { fineRoutes } from './routes/fines'
import { preferenceRoutes } from './routes/preferences'
import { reportRoutes } from './routes/reports'
import { runJobs } from './jobs'

/** The whole API as one Hono app. Neon runs it as a function; tests and `npm run dev` run it in Node. */
export function createApp(deps: Deps) {
  const app = new Hono<AppEnv>()
  const allowed = new Set(deps.config.corsOrigins)

  app.use('*', cors({
    origin: (origin) => (allowed.has(origin) || allowed.has('*') ? origin : null),
    allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowHeaders: ['Authorization', 'Content-Type'],
    exposeHeaders: ['Content-Disposition'],
    maxAge: 3600,
  }))

  // Safe defaults for every answer: no sniffing file types, no framing, no referrer sent on, and personal data not
  // kept in shared caches. A route that sets its own Cache-Control (book files, covers) keeps it.
  app.use('*', async (c, next) => {
    await next()
    c.header('X-Content-Type-Options', 'nosniff')
    c.header('X-Frame-Options', 'DENY')
    c.header('Referrer-Policy', 'no-referrer')
    c.header('Cross-Origin-Resource-Policy', 'cross-origin')
    if (!c.res.headers.has('Cache-Control')) c.header('Cache-Control', 'no-store')
  })

  app.onError((err, c) => {
    if (err instanceof ApiException) {
      return c.json(errorBody(err.status, err.message, err.fieldErrors), err.status as 400)
    }
    if (isIntegrityError(err)) {
      console.warn('Data integrity violation:', (err as Error).message)
      return c.json(errorBody(409, 'That change conflicts with existing records.'), 409)
    }
    console.error('Unexpected error', err)
    return c.json(errorBody(500, 'Something went wrong on our side. Please try again.'), 500)
  })

  app.notFound((c) => c.json(errorBody(404, 'Not found.'), 404))

  app.get('/', (c) => c.json({ name: 'Shelfwise API', health: '/api/health' }))
  app.get('/api/health', (c) => c.json({ status: 'UP' }))

  // Every other request waits for the database to be ready, then reads the login token.
  app.use('*', async (c, next) => {
    const { secret } = await prepare(deps)
    c.set('deps', deps)
    c.set('user', null)
    const header = c.req.header('Authorization')
    if (header?.startsWith('Bearer ')) {
      const claims = verify(header.slice(7).trim(), secret, Math.floor(deps.now().getTime() / 1000))
      const id = claims ? Number(claims.sub) : NaN
      const user = Number.isInteger(id) ? await one<User>(deps.db, 'select * from users where id = $1', [id]) : null
      if (!user) throw new ApiException(401, 'Please sign in again.')
      c.set('user', user)
    }
    await next()
  })

  authRoutes(app)
  userRoutes(app)
  bookRoutes(app)
  circulationRoutes(app)
  readingRoutes(app)
  adminRoutes(app)
  fileRoutes(app)
  miscRoutes(app)
  highlightRoutes(app)
  challengeRoutes(app)
  librarianRoutes(app)
  dashboardRoutes(app)
  inventoryRoutes(app)
  isbnRoutes(app)
  fineRoutes(app)
  preferenceRoutes(app)
  reportRoutes(app)

  // Run by Neon's schedule trigger: reminders for due and overdue books, and expiry of uncollected holds.
  // It only does what is already due, so an extra call does no harm.
  app.post('/jobs/housekeeping', async (c) => c.json(await runJobs(deps)))

  return app
}
