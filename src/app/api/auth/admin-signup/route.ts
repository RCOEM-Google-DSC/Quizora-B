import { NextRequest } from 'next/server'
import { createClient as createSupabaseClient } from '@supabase/supabase-js'
import { createClient } from '@/lib/server'
import { apiError, apiSuccess, handleApiError } from '@/lib/api-response'
import { getSupabaseConfig } from '@/lib/supabase'
import {
  getAdminSignupServerConfig,
  verifyInviteCodeTimingSafe,
} from '@/lib/admin-invite'

interface AdminSignupBody {
  name?: string
  email?: string
  password?: string
  inviteCode?: string
}

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as AdminSignupBody
    const name = body.name?.trim() || ''
    const email = body.email?.trim() || ''
    const password = body.password || ''
    const inviteCode = body.inviteCode?.trim() || ''

    if (name.length < 2) {
      return apiError('Name must be at least 2 characters.', 400)
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return apiError('Please enter a valid email address.', 400)
    }
    if (password.length < 6) {
      return apiError('Password must be at least 6 characters.', 400)
    }
    if (!inviteCode) {
      return apiError('Admin invite code is required.', 400)
    }

    const { hasEnvInviteCode, inviteCode: expectedCode, hasServiceRoleKey, serviceRoleKey } =
      getAdminSignupServerConfig()

    if (hasEnvInviteCode && !verifyInviteCodeTimingSafe(inviteCode, expectedCode)) {
      return apiError('Invalid admin invite code.', 403)
    }

    const { supabaseUrl, isConfigured } = getSupabaseConfig()
    if (!isConfigured) {
      return apiError('Supabase is not configured on the server.', 503)
    }

    // Preferred path when SUPABASE_SERVICE_ROLE_KEY + ADMIN_INVITE_CODE are set:
    // creates an immediate verified quiz_admin account directly on the server.
    if (hasServiceRoleKey) {
      if (!hasEnvInviteCode) {
        return apiError(
          'Admin signup requires ADMIN_INVITE_CODE to be configured on the server.',
          503
        )
      }

      const adminClient = createSupabaseClient(supabaseUrl, serviceRoleKey, {
        auth: {
          autoRefreshToken: false,
          persistSession: false,
        },
      })

      const { data: created, error: createError } = await adminClient.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: {
          full_name: name,
          name,
        },
      })

      if (createError) {
        const msg = createError.message.toLowerCase()
        if (
          msg.includes('already been registered') ||
          msg.includes('already registered') ||
          msg.includes('already exists') ||
          createError.status === 422
        ) {
          return apiError(
            'An account with this email already exists. Please sign in or ask a Super Admin to promote your role.',
            409
          )
        }
        return apiError(createError.message || 'Failed to create admin account.', 400)
      }

      if (!created.user) {
        return apiError('Failed to create admin account.', 500)
      }

      const { error: profileError } = await adminClient
        .from('profiles')
        .update({ role: 'quiz_admin', full_name: name })
        .eq('id', created.user.id)

      if (profileError) {
        return apiError(`Account created, but failed to assign admin role: ${profileError.message}`, 500)
      }

      return apiSuccess(
        {
          mode: 'service_role',
          role: 'quiz_admin',
          email,
        },
        201
      )
    }

    // Fallback when SUPABASE_SERVICE_ROLE_KEY is absent:
    // validate the invite hash in PostgreSQL before auth.signUp() creates a user,
    // then client registers (with email confirmation intact) and claims via /api/auth/admin-claim.
    const supabase = await createClient()
    const { data: isCodeValid, error: verifyError } = await supabase.rpc(
      'verify_admin_invite_code',
      { p_invite_code: inviteCode }
    )

    if (verifyError) {
      const msg = verifyError.message || 'Failed to verify admin invite code.'
      if (
        msg.toLowerCase().includes('could not find the function') ||
        msg.toLowerCase().includes('does not exist')
      ) {
        return apiError(
          'Admin invite verification is not configured in Supabase yet. Run migration 20261222010000_admin_invite_signup.sql and insert your invite code hash.',
          503
        )
      }
      return apiError(msg, 400)
    }

    if (!isCodeValid && !hasEnvInviteCode) {
      return apiError('Invalid or inactive admin invite code.', 403)
    }

    return apiSuccess(
      {
        mode: 'client_claim',
      },
      200
    )
  } catch (err: unknown) {
    return handleApiError(err)
  }
}
