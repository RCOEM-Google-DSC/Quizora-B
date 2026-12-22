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
  const nextPath = sanitizeRedirectPath(searchParams.get('next') ?? cookieNext, '/quizzes')
  const oauthError = searchParams.get('error_description') || searchParams.get('error')

  const baseUrl = getPublicOrigin(request)
  const redirectUrl = `${baseUrl}${nextPath}`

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
      return redirectWithCookies(redirectUrl, pendingCookies)
    }

    // Handle duplicate callback hits/back-navigation when session cookies are already valid
    const { data: userData, error: userError } = await supabase.auth.getUser()
    if (!userError && userData?.user) {
      return redirectWithCookies(redirectUrl, pendingCookies)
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
      return redirectWithCookies(redirectUrl, pendingCookies)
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
