export const OAUTH_NEXT_COOKIE = 'quizora_oauth_next'

export interface OriginRequestLike {
  url: string
  headers: Pick<Headers, 'get'>
}

function firstHeaderValue(value: string | null): string | null {
  if (!value) return null
  const first = value.split(',')[0]?.trim()
  return first || null
}

/**
 * Resolves the public-facing origin (protocol + host) for redirects behind
 * reverse proxies such as Vercel or AWS Nginx/EC2 over plain HTTP.
 */
export function getPublicOrigin(request: OriginRequestLike): string {
  const parsedUrl = new URL(request.url)
  const forwardedHost = firstHeaderValue(request.headers.get('x-forwarded-host'))
  const hostHeader = firstHeaderValue(request.headers.get('host'))
  const forwardedProto = firstHeaderValue(request.headers.get('x-forwarded-proto'))?.toLowerCase()

  const fallbackProto = parsedUrl.protocol.replace(':', '').toLowerCase() === 'https' ? 'https' : 'http'
  const protocol = forwardedProto === 'http' || forwardedProto === 'https' ? forwardedProto : fallbackProto
  const targetHost = forwardedHost || hostHeader

  if (targetHost) {
    return `${protocol}://${targetHost}`
  }

  return parsedUrl.origin
}

/**
 * Ensures post-auth redirects stay on same-origin relative paths and blocks
 * protocol-relative or external URLs.
 */
export function sanitizeRedirectPath(
  nextPath: string | null | undefined,
  fallback = '/quizzes'
): string {
  if (!nextPath) return fallback
  const trimmed = nextPath.trim()
  if (!trimmed.startsWith('/') || trimmed.startsWith('//')) {
    return fallback
  }
  return trimmed
}

/**
 * Replaces internal PKCE/SSR error details with an actionable user message.
 */
export function formatAuthCallbackError(message: string | null | undefined): string | null {
  if (!message) return null
  const normalized = message.toLowerCase()
  if (normalized.includes('pkce') || normalized.includes('code verifier')) {
    return 'Your sign-in session expired or started in a different browser or domain. Please try signing in again.'
  }
  return message
}

export type AuthRoleMode = 'user' | 'admin'

export function resolveInitialAuthRoleMode(
  modeParam: string | null,
  redirectParam: string | null
): AuthRoleMode {
  if (modeParam === 'admin' || redirectParam?.startsWith('/admin')) {
    return 'admin'
  }
  return 'user'
}

export function buildAuthPortalHref(
  basePath: '/login' | '/register',
  options: {
    redirectParam?: string | null
    email?: string
    roleMode?: AuthRoleMode
  } = {}
): string {
  const params = new URLSearchParams()
  if (options.redirectParam) {
    params.set('redirect', options.redirectParam)
  }
  if (options.email?.trim()) {
    params.set('email', options.email.trim())
  }
  if (options.roleMode === 'admin') {
    params.set('mode', 'admin')
  }
  const query = params.toString()
  return query ? `${basePath}?${query}` : basePath
}
