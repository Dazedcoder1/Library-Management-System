import { createHmac, timingSafeEqual } from 'node:crypto'

const b64url = (buf: Buffer | string) => Buffer.from(buf).toString('base64url')

export interface Claims {
  sub: string
  iss: string
  iat: number
  exp: number
  email: string
  name: string
  roles: string[]
}

/** Signs a login token with HS256, the same kind of token the old server gave out. */
export function sign(claims: Claims, secret: string): string {
  const head = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))
  const body = b64url(JSON.stringify(claims))
  const sig = createHmac('sha256', secret).update(`${head}.${body}`).digest('base64url')
  return `${head}.${body}.${sig}`
}

/** The token's claims when its signature is right and it hasn't expired, else null. */
export function verify(token: string, secret: string, nowSeconds: number): Claims | null {
  const parts = token.split('.')
  if (parts.length !== 3) return null
  const [head, body, sig] = parts
  let header: { alg?: string }
  try {
    header = JSON.parse(Buffer.from(head, 'base64url').toString('utf8'))
  } catch {
    return null
  }
  if (header.alg !== 'HS256') return null
  const expected = createHmac('sha256', secret).update(`${head}.${body}`).digest()
  const given = Buffer.from(sig, 'base64url')
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null
  try {
    const claims = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as Claims
    if (typeof claims.exp !== 'number' || claims.exp <= nowSeconds) return null
    return claims
  } catch {
    return null
  }
}
