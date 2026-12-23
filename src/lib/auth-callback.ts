import { createServerClient, type CookieOptions } from '@supabase/ssr'
import { type EmailOtpType } from '@supabase/supabase-js'
import { type NextRequest, NextResponse } from 'next/server'
import { getSupabaseConfig } from '@/lib/supabase'
import {
  OAUTH_NEXT_COOKIE,
  formatAuthCallbackError,
  getPublicOrigin,
  sanitizeRedirectPath,
} from '@/lib/auth-redirect'

interface PendingCookie {
  name: string
  value: string
  options: CookieOptions
}

function redirectWithCookies(url: string, cookiesToApply: PendingCookie[]): NextResponse {
  const response = NextResponse.redirect(url)
  for (const { name, value, options } of cookiesToApply) {
    response.cookies.set(name, value, options)
  }
  response.cookies.set(OAUTH_NEXT_COOKIE, '', { path: '/', maxAge: 0 })
  return response
}

function safeDecodeCookieValue(value: string | undefined): string | null {
  if (!value) return null
  try {
    return decodeURIComponent(value)
  } catch {
    return null
  }
}

const ADMIN_ROLE_SET = new Set(['super_admin', 'quiz_admin', 'quiz_host'])

async function resolvePostAuthRedirectUrl(
  supabase: ReturnType<typeof createServerClient>,
  baseUrl: string,
  explicitNext: string | null
): Promise<string> {
  if (explicitNext) {
    return `${baseUrl}${sanitizeRedirectPath(explicitNext, '/quizzes')}`
  }

  try {
    const {
      data: { user },
    } = await supabase.auth.getUser()
    if (user?.id) {
      const { data: profile } = await supabase
        .from('profiles')
        .select('role')
        .eq('id', user.id)
        .maybeSingle()
      if (profile?.role && ADMIN_ROLE_SET.has(profile.role)) {
        return `${baseUrl}/admin`
      }
    }
  } catch {
    // Fall back cleanly to /quizzes if role lookup fails during callback
  }

  return `${baseUrl}/quizzes`
}

/**
 * Exchanges OAuth PKCE codes or email OTP token hashes for a Supabase session
 * and binds all resulting cookies directly onto the redirect response.
 */
export async function handleSupabaseAuthCallback(request: NextRequest): Promise<NextResponse> {
  const { searchParams } = new URL(request.url)
  const code = searchParams.get('code')
  const tokenHash = searchParams.get('token_hash')
  const type = searchParams.get('type') as EmailOtpType | null
  const cookieNext = safeDecodeCookieValue(request.cookies.get(OAUTH_NEXT_COOKIE)?.value)
  const explicitNext = searchParams.get('next') ?? cookieNext
  const oauthError = searchParams.get('error_description') || searchParams.get('error')

  const baseUrl = getPublicOrigin(request)

  if (oauthError) {
    console.error('OAuth callback error from provider:', oauthError)
    const userMessage = formatAuthCallbackError(oauthError) || oauthError
    return NextResponse.redirect(`${baseUrl}/login?error=${encodeURIComponent(userMessage)}`)
  }

  const { supabaseUrl, supabaseKey, isConfigured } = getSupabaseConfig()
  if (!isConfigured) {
    return NextResponse.redirect(
      `${baseUrl}/login?error=${encodeURIComponent('Authentication service is not configured.')}`
    )
  }

  const pendingCookies: PendingCookie[] = []
  const supabase = createServerClient(supabaseUrl, supabaseKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll()
      },
      setAll(cookiesToSet) {
        for (const { name, value, options } of cookiesToSet) {
          request.cookies.set(name, value)
          pendingCookies.push({ name, value, options })
        }
      },
    },
  })

  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code)
    if (!error) {
      const targetUrl = await resolvePostAuthRedirectUrl(supabase, baseUrl, explicitNext)
      return redirectWithCookies(targetUrl, pendingCookies)
    }

    // Handle duplicate callback hits/back-navigation when session cookies are already valid
    const { data: userData, error: userError } = await supabase.auth.getUser()
    if (!userError && userData?.user) {
      const targetUrl = await resolvePostAuthRedirectUrl(supabase, baseUrl, explicitNext)
      return redirectWithCookies(targetUrl, pendingCookies)
    }

    console.error('OAuth code exchange failed:', error.message)
    const userMessage = formatAuthCallbackError(error.message) || error.message
    return redirectWithCookies(
      `${baseUrl}/login?error=${encodeURIComponent(userMessage)}`,
      pendingCookies
    )
  }

  if (tokenHash && type) {
    const { error } = await supabase.auth.verifyOtp({
      type,
      token_hash: tokenHash,
    })
    if (!error) {
      const targetUrl = await resolvePostAuthRedirectUrl(supabase, baseUrl, explicitNext)
      return redirectWithCookies(targetUrl, pendingCookies)
    }

    console.error('OTP verification failed:', error.message)
    const userMessage = formatAuthCallbackError(error.message) || error.message
    return redirectWithCookies(
      `${baseUrl}/login?error=${encodeURIComponent(userMessage)}`,
      pendingCookies
    )
  }

  return NextResponse.redirect(`${baseUrl}/login`)
}
