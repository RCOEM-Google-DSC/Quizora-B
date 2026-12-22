import { createHash, timingSafeEqual } from 'node:crypto'

export function isConfiguredSecretValue(value: string | undefined): boolean {
  if (!value) return false
  const trimmed = value.trim()
  if (!trimmed) return false
  const normalized = trimmed.toLowerCase()
  return (
    !normalized.includes('your-service-role') &&
    !normalized.includes('your-admin-invite') &&
    !normalized.includes('replace-me') &&
    !normalized.includes('changeme') &&
    !normalized.includes('placeholder')
  )
}

export function getAdminSignupServerConfig() {
  const inviteCode = (process.env.ADMIN_INVITE_CODE || '').trim()
  const serviceRoleKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim()

  return {
    hasEnvInviteCode: isConfiguredSecretValue(inviteCode),
    inviteCode,
    hasServiceRoleKey: isConfiguredSecretValue(serviceRoleKey),
    serviceRoleKey,
  }
}

/**
 * Compares two invite codes in constant time using SHA-256 digests so
 * input length does not leak timing information.
 */
export function verifyInviteCodeTimingSafe(submitted: string, expected: string): boolean {
  const a = createHash('sha256').update(submitted.trim(), 'utf8').digest()
  const b = createHash('sha256').update(expected.trim(), 'utf8').digest()
  return timingSafeEqual(a, b)
}
