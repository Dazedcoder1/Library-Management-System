import type { Context } from 'hono'
import type { Deps, User } from './context'
import { isStaff } from './context'
import { ApiException, forbidden, unauthorized } from './errors'

export type AppEnv = {
  Variables: {
    deps: Deps
    /** The signed-in person, or null. Undefined until the token is read. */
    user: User | null
  }
}

export type Ctx = Context<AppEnv>

/** The JSON body, or null when there is none. Anything that isn't JSON is unreadable. */
export async function readJson(c: Ctx): Promise<unknown> {
  const text = await c.req.text()
  if (text.trim() === '') return null
  try {
    return JSON.parse(text)
  } catch {
    throw new ApiException(400, "The request couldn't be read. Please check the values and try again.")
  }
}

export function signedIn(c: Ctx): User {
  const user = c.get('user')
  if (!user) throw unauthorized('Please sign in.')
  return user
}

/** The signed-in person, who must not be suspended. Suspended accounts can still see their account. */
export function activeUser(c: Ctx): User {
  const user = signedIn(c)
  if (user.status !== 'ACTIVE') throw forbidden('Your account is suspended. Please contact the library.')
  return user
}

export function staff(c: Ctx): User {
  const user = signedIn(c)
  if (!isStaff(user)) throw forbidden()
  return user
}

export function admin(c: Ctx): User {
  const user = signedIn(c)
  if (user.role !== 'ADMIN') throw forbidden()
  return user
}

export const deps = (c: Ctx) => c.get('deps')
