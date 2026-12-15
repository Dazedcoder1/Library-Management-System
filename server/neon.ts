import { defineConfig } from '@neon/config/v1'

/**
 * Shelfwise on Neon: the Postgres database, one function that serves the whole API, a private bucket for
 * uploaded covers and book files, and a schedule that runs housekeeping every 15 minutes.
 * `neon deploy` (run in this folder) creates or updates all of it.
 */
export default defineConfig({
  functions: {
    api: {
      name: 'Shelfwise API',
      source: './functions/api.ts',
      env: {
        // Optional. Without it the server makes its own sign-in key and keeps it in the database.
        JWT_SECRET: { value: process.env.JWT_SECRET, required: false, onUndefined: 'skip' },
        // Optional. Web addresses allowed to use the API, comma separated. The GitHub Pages site is allowed by default.
        CORS_ORIGINS: { value: process.env.CORS_ORIGINS, required: false, onUndefined: 'skip' },
        APP_TIME_ZONE: process.env.APP_TIME_ZONE ?? 'Asia/Kolkata',
      },
    },
  },
  buckets: {
    'shelfwise-files': { access: 'private' },
  },
  triggers: {
    housekeeping: { type: 'schedule', function: 'api', cron: '*/15 * * * *', functionPath: '/jobs/housekeeping' },
  },
})
