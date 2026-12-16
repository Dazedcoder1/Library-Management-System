import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import type { Hono } from 'hono'
import { dropStored } from '../books'
import { count, one } from '../db'
import { ApiException, badRequest, forbidden, notFound } from '../errors'
import type { AppEnv } from '../http'
import { activeUser, admin, deps, staff } from '../http'
import { bookDetail, loadSettings, record, requireBook } from '../model'
import { prepare } from '../startup'
import { attachment } from '../storage'
import { idParam } from '../validate'

const MAX_COVER_BYTES = 5 * 1024 * 1024
const MAX_BOOK_FILE_BYTES = 50 * 1024 * 1024
const LINK_TTL_SECONDS = 15 * 60
const COVER_LINK_TTL_SECONDS = 60 * 60
const COVER_PREFIX = '/api/files/'
const UNREADABLE = "The request couldn't be read. Please check the values and try again."

const COVER_TYPES: Record<string, string> = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif',
}
const BOOK_TYPES: Record<string, string> = {
  pdf: 'application/pdf', epub: 'application/epub+zip', txt: 'text/plain; charset=utf-8',
}

/** The extension in lower case without the dot, or an empty string. */
export function extension(name: string | null | undefined): string {
  if (!name) return ''
  const dot = name.lastIndexOf('.')
  return dot < 0 ? '' : name.slice(dot + 1).toLowerCase()
}

/** A name that is safe in a storage key: letters, digits, dots, dashes and underscores. */
export function safeName(name: string | null | undefined): string {
  let base = (name ?? 'file').replace(/\\/g, '/')
  base = base.slice(base.lastIndexOf('/') + 1)
  base = base.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/-{2,}/g, '-').replace(/^[-.]+/, '')
  if (base.trim() === '') base = 'file'
  return base.length > 120 ? base.slice(base.length - 120) : base
}

const starts = (d: Uint8Array, ...magic: number[]) => d.length >= magic.length && magic.every((m, i) => d[i] === m)
const ch = (s: string) => [...s].map((x) => x.charCodeAt(0))

export function looksLikeImage(d: Uint8Array, ext: string): boolean {
  switch (ext) {
    case 'jpg': return starts(d, 0xff, 0xd8, 0xff)
    case 'png': return starts(d, 0x89, ...ch('PNG'))
    case 'gif': return starts(d, ...ch('GIF8'))
    case 'webp': return starts(d, ...ch('RIFF')) && d.length > 12 && String.fromCharCode(...d.slice(8, 12)) === 'WEBP'
    default: return false
  }
}

export function looksLikeBookFile(d: Uint8Array, ext: string): boolean {
  switch (ext) {
    case 'pdf': return starts(d, ...ch('%PDF'))
    case 'epub': return starts(d, ...ch('PK'), 3, 4)
    case 'txt': return !d.slice(0, 4096).includes(0)
    default: return false
  }
}

/** The uploaded file in the multipart field "file", checked against a size limit. */
async function readUpload(req: Request, max: number, label: string): Promise<{ name: string; data: Uint8Array }> {
  const type = req.headers.get('content-type') ?? ''
  if (!type.toLowerCase().startsWith('multipart/form-data')) throw new ApiException(400, UNREADABLE)
  const length = Number(req.headers.get('content-length'))
  if (Number.isFinite(length) && length > MAX_BOOK_FILE_BYTES + 1024 * 1024) {
    throw new ApiException(413, 'That file is too large. The limit is 50 MB.')
  }
  let form: FormData
  try {
    form = await req.formData()
  } catch {
    throw new ApiException(400, UNREADABLE)
  }
  const file = form.get('file')
  if (file === null) throw new ApiException(400, UNREADABLE)
  if (typeof file === 'string' || file.size === 0) throw badRequest('Choose a file to upload.')
  if (file.size > max) throw badRequest(`That file is too large. The limit is ${label}.`)
  return { name: file.name, data: new Uint8Array(await file.arrayBuffer()) }
}

const token = () => randomBytes(6).toString('hex')

function sign(secret: string, key: string, name: string, exp: number) {
  return createHmac('sha256', `files|${secret}`).update(`${key}\n${name}\n${exp}`).digest('hex')
}

export function fileRoutes(app: Hono<AppEnv>) {
  app.post('/api/books/:id/cover', async (c) => {
    const actor = staff(c)
    const { db, storage, now } = deps(c)
    const id = idParam(c.req.param('id'))
    await requireBook(db, id)
    const upload = await readUpload(c.req.raw, MAX_COVER_BYTES, '5 MB')
    let ext = extension(upload.name)
    if (ext === 'jpeg') ext = 'jpg'
    const type = COVER_TYPES[ext]
    if (!type || !looksLikeImage(upload.data, ext)) throw badRequest('Choose a JPEG, PNG, WebP or GIF picture for the cover.')
    const key = `covers/${id}-${token()}.${ext}`
    await storage.put(key, upload.data, type)
    let old: string | null = null
    try {
      const detail = await db.tx(async (tx) => {
        const b = await one(tx, 'select id, title, cover_key from books where id = $1 for update', [id])
        if (!b) throw notFound('Book')
        old = b.cover_key
        await tx.query('update books set cover_key = $2, cover_url = $3, updated_at = $4 where id = $1', [id, key, COVER_PREFIX + key, now()])
        await record(tx, actor, 'COVER_UPLOADED', `uploaded a cover for ${b.title}`, now(), { type: 'BOOK', id })
        return bookDetail(tx, id, actor, await loadSettings(tx), now())
      })
      await dropStored(storage, [old])
      return c.json(detail)
    } catch (e) {
      await dropStored(storage, [key])
      throw e
    }
  })

  app.post('/api/books/:id/file', async (c) => {
    const actor = staff(c)
    const { db, storage, now } = deps(c)
    const id = idParam(c.req.param('id'))
    await requireBook(db, id)
    const upload = await readUpload(c.req.raw, MAX_BOOK_FILE_BYTES, '50 MB')
    const ext = extension(upload.name)
    const type = BOOK_TYPES[ext]
    if (!type || !looksLikeBookFile(upload.data, ext)) throw badRequest('Choose a PDF, EPUB or plain text file.')
    const name = safeName(upload.name)
    const key = `books/${id}-${token()}/${name}`
    await storage.put(key, upload.data, type)
    let old: string | null = null
    try {
      const detail = await db.tx(async (tx) => {
        const b = await one(tx, 'select id, title, file_key from books where id = $1 for update', [id])
        if (!b) throw notFound('Book')
        old = b.file_key
        await tx.query('update books set file_key = $2, file_name = $3, file_type = $4, file_size = $5, updated_at = $6 where id = $1',
          [id, key, name, type, upload.data.length, now()])
        await record(tx, actor, 'BOOK_FILE_UPLOADED', `added the file ${name} to ${b.title}`, now())
        return bookDetail(tx, id, actor, await loadSettings(tx), now())
      })
      await dropStored(storage, [old])
      return c.json(detail)
    } catch (e) {
      await dropStored(storage, [key])
      throw e
    }
  })

  app.delete('/api/books/:id/file', async (c) => {
    const actor = staff(c)
    const { db, storage, now } = deps(c)
    const id = idParam(c.req.param('id'))
    let old: string | null = null
    const detail = await db.tx(async (tx) => {
      const b = await one(tx, 'select id, title, file_key, file_name from books where id = $1 for update', [id])
      if (!b) throw notFound('Book')
      if (!b.file_key) throw notFound('Book file')
      old = b.file_key
      await tx.query('update books set file_key = null, file_name = null, file_type = null, file_size = null, updated_at = $2 where id = $1', [id, now()])
      await record(tx, actor, 'BOOK_FILE_REMOVED', `removed the file ${b.file_name} from ${b.title}`, now())
      return bookDetail(tx, id, actor, await loadSettings(tx), now())
    })
    await dropStored(storage, [old])
    return c.json(detail)
  })

  // A short-lived download link for a signed-in reader.
  app.get('/api/books/:id/file', async (c) => {
    activeUser(c)
    const d = deps(c)
    const b = await requireBook(d.db, idParam(c.req.param('id')))
    if (!b.file_key) throw notFound('Book file')
    const expires = new Date(d.now().getTime() + LINK_TTL_SECONDS * 1000)
    let url = await d.storage.presignedUrl(b.file_key, b.file_name, b.file_type, LINK_TTL_SECONDS)
    if (url === null) {
      const { secret } = await prepare(d)
      const exp = Math.floor(expires.getTime() / 1000)
      url = `/api/files/download?key=${encodeURIComponent(b.file_key)}&name=${encodeURIComponent(b.file_name)}&exp=${exp}`
        + `&sig=${sign(secret, b.file_key, b.file_name, exp)}`
    }
    return c.json({ url, name: b.file_name, type: b.file_type, size: b.file_size === null ? null : Number(b.file_size), expiresAt: expires })
  })

  // Uploaded covers: public, like the rest of the catalogue.
  app.get('/api/files/covers/:name', async (c) => {
    const { storage } = deps(c)
    const name = c.req.param('name')
    if (name.includes('/') || name.includes('..')) throw notFound('Cover')
    const key = `covers/${name}`
    const type = COVER_TYPES[extension(key)] ?? 'application/octet-stream'
    const presigned = await storage.presignedUrl(key, null, type, COVER_LINK_TTL_SECONDS)
    if (presigned !== null) {
      return c.body(null, 302, { Location: presigned, 'Cache-Control': 'max-age=3000, private' })
    }
    const data = await storage.get(key)
    if (data === null) throw notFound('File')
    return c.body(data as Uint8Array<ArrayBuffer>, 200, {
      'Content-Type': type, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'max-age=2592000, public, immutable',
    })
  })

  // Downloads through the server, for links made when files aren't kept in a bucket.
  app.get('/api/files/download', async (c) => {
    const d = deps(c)
    const { key, name, exp, sig } = c.req.query()
    if (key === undefined || name === undefined || exp === undefined || sig === undefined || !/^-?\d+$/.test(exp)) {
      throw new ApiException(400, UNREADABLE)
    }
    const { secret } = await prepare(d)
    const expected = Buffer.from(sign(secret, key, name, Number(exp)))
    const given = Buffer.from(sig)
    const valid = Math.floor(d.now().getTime() / 1000) <= Number(exp) && expected.length === given.length && timingSafeEqual(expected, given)
    if (!valid) throw forbidden('This download link has expired. Open the book again to get a new one.')
    const data = await d.storage.get(key)
    if (data === null) throw notFound('File')
    return c.body(data as Uint8Array<ArrayBuffer>, 200, {
      'Content-Type': BOOK_TYPES[extension(name)] ?? 'application/octet-stream',
      'Content-Disposition': attachment(name),
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-store',
    })
  })

  app.get('/api/admin/storage', async (c) => {
    admin(c)
    const { db, storage } = deps(c)
    return c.json({
      kind: storage.kind,
      location: storage.location,
      bookFiles: await count(db, 'select count(*) as n from books where file_key is not null'),
      uploadedCovers: await count(db, 'select count(*) as n from books where cover_key is not null'),
    })
  })
}
