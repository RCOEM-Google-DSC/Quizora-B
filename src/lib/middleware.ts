import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'
import { getPublicOrigin } from '@/lib/auth-redirect'
import { getSupabaseConfig } from '@/lib/supabase'

export async function updateSession(request: NextRequest) {
  const { pathname, searchParams } = request.nextUrl

  // Forward OAuth/OTP callback parameters that land on root "/" (e.g. site URL fallback) to "/auth/callback"
  if (pathname === '/' && (searchParams.has('code') || searchParams.has('token_hash'))) {
    const publicOrigin = new URL(getPublicOrigin(request))
    const callbackUrl = request.nextUrl.clone()
    callbackUrl.protocol = publicOrigin.protocol
    callbackUrl.host = publicOrigin.host
    callbackUrl.pathname = '/auth/callback'
    return NextResponse.redirect(callbackUrl)
  }

  // Allow auth callback handlers to exchange codes/tokens without middleware mutating auth cookies first
  if (pathname.startsWith('/auth/callback') || pathname.startsWith('/auth/confirm')) {
    return NextResponse.next({
      request,
    })
  }

  let supabaseResponse = NextResponse.next({
    request,
  })

  const { supabaseUrl, supabaseKey, isConfigured } = getSupabaseConfig()

  if (!isConfigured) {
    return supabaseResponse
  }

  const supabase = createServerClient(supabaseUrl, supabaseKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll()
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value))
        supabaseResponse = NextResponse.next({
          request,
        })
        cookiesToSet.forEach(({ name, value, options }) =>
          supabaseResponse.cookies.set(name, value, options)
        )
      },
    },
  })

  const {
    data: { user },
  } = await supabase.auth.getUser()

  // Protected routes that strictly require authentication
  const isProtectedRoute = pathname.startsWith('/profile') || pathname.startsWith('/admin')

  if (!user && isProtectedRoute) {
    const url = request.nextUrl.clone()
    url.pathname = '/login'
    url.searchParams.set('redirect', pathname)
    return NextResponse.redirect(url)
  }

  return supabaseResponse
}
