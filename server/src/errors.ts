/** An error with an HTTP status and a message that is safe to show to the person using the site. */
export class ApiException extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly fieldErrors?: Record<string, string>,
  ) {
    super(message)
  }
}

export const badRequest = (message: string) => new ApiException(400, message)
export const unauthorized = (message = 'Please sign in.') => new ApiException(401, message)
export const forbidden = (message = "You don't have access to this.") => new ApiException(403, message)
export const notFound = (what: string) => new ApiException(404, `${what} not found.`)
export const notFoundMsg = (message: string) => new ApiException(404, message)
export const conflict = (message: string) => new ApiException(409, message)

const REASONS: Record<number, string> = {
  400: 'Bad Request',
  401: 'Unauthorized',
  403: 'Forbidden',
  404: 'Not Found',
  405: 'Method Not Allowed',
  409: 'Conflict',
  413: 'Payload Too Large',
  429: 'Too Many Requests',
  500: 'Internal Server Error',
  502: 'Bad Gateway',
  503: 'Service Unavailable',
}

export function errorBody(status: number, message: string, fieldErrors?: Record<string, string>) {
  return { status, error: REASONS[status] ?? 'Error', message, fieldErrors: fieldErrors ?? null }
}
