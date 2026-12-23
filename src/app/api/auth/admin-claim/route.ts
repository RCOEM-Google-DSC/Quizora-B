import { NextRequest } from 'next/server'
import { createClient } from '@/lib/server'
import { getAuthenticatedUser } from '@/lib/auth'
import { apiError, apiSuccess, handleApiError } from '@/lib/api-response'
import {
  getAdminSignupServerConfig,
  verifyInviteCodeTimingSafe,
} from '@/lib/admin-invite'

export async function POST(request: NextRequest) {
  try {
    const user = await getAuthenticatedUser()
    const body = (await request.json()) as { inviteCode?: string }
    const inviteCode = body.inviteCode?.trim() || ''

    if (!inviteCode) {
      return apiError('Admin invite code is required.', 400)
    }

    const { hasEnvInviteCode, inviteCode: expectedCode } = getAdminSignupServerConfig()
    if (hasEnvInviteCode && !verifyInviteCodeTimingSafe(inviteCode, expectedCode)) {
      return apiError('Invalid admin invite code.', 403)
    }

    const supabase = await createClient()
    const { data, error } = await supabase.rpc('claim_admin_role_with_code', {
      p_invite_code: inviteCode,
    })

    if (error) {
      const message = error.message || 'Failed to verify admin invite code.'
      if (message.toLowerCase().includes('invalid or inactive admin invite code')) {
        return apiError('Invalid or inactive admin invite code.', 403)
      }
      if (
        message.toLowerCase().includes('could not find the function') ||
        message.toLowerCase().includes('does not exist')
      ) {
        return apiError(
          'Admin invite verification is not configured in the database yet. Ask a Super Admin to run migration 20261222010000_admin_invite_signup.sql or set SUPABASE_SERVICE_ROLE_KEY + ADMIN_INVITE_CODE on the server.',
          503
        )
      }
      return apiError(message, 400)
    }

    return apiSuccess(
      {
        userId: user.id,
        role: data || 'quiz_admin',
      },
      200
    )
  } catch (err: unknown) {
    return handleApiError(err)
  }
}
