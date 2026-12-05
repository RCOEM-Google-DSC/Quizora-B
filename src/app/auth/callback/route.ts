import { type EmailOtpType } from '@supabase/supabase-js'
import { type NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/server'

export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url)
  const code = searchParams.get('code')
  const token_hash = searchParams.get('token_hash')
  const type = searchParams.get('type') as EmailOtpType | null
  const next = searchParams.get('next') ?? '/quizzes'
  const oauthError = searchParams.get('error_description') || searchParams.get('error')

  const forwardedHost = request.headers.get('x-forwarded-host')
  const isLocalEnv = process.env.NODE_ENV === 'development'
  const baseUrl = isLocalEnv || !forwardedHost ? origin : `https://${forwardedHost}`
  const redirectUrl = `${baseUrl}${next.startsWith('/') ? next : `/${next}`}`

  if (oauthError) {
    console.error('OAuth callback error from provider:', oauthError)
    return NextResponse.redirect(`${baseUrl}/login?error=${encodeURIComponent(oauthError)}`)
  }

  const supabase = await createClient()

  // 1. Handle code exchange (PKCE / OAuth)
  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code)
    if (!error) {
      return NextResponse.redirect(redirectUrl)
    }
    console.error('OAuth code exchange failed:', error.message)
    return NextResponse.redirect(`${baseUrl}/login?error=${encodeURIComponent(error.message)}`)
  }

  // 2. Handle token_hash verification (OTP / Email confirmation)
  if (token_hash && type) {
    const { error } = await supabase.auth.verifyOtp({
      type,
      token_hash,
    })
    if (!error) {
      return NextResponse.redirect(redirectUrl)
    }
    console.error('OTP verification failed:', error.message)
    return NextResponse.redirect(`${baseUrl}/login?error=${encodeURIComponent(error.message)}`)
  }

  return NextResponse.redirect(`${baseUrl}/login`)
}
