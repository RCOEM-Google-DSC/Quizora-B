import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  isConfiguredSecretValue,
  verifyInviteCodeTimingSafe,
} from '../src/lib/admin-invite.ts';
import {
  buildAuthPortalHref,
  resolveInitialAuthRoleMode,
} from '../src/lib/auth-redirect.ts';

const policiesSql = readFileSync(resolve('supabase/policies.sql'), 'utf8');
const inviteMigrationSql = readFileSync(
  resolve('supabase/migrations/20261222010000_admin_invite_signup.sql'),
  'utf8'
);
const loginFormSource = readFileSync(resolve('src/components/auth/LoginForm.tsx'), 'utf8');
const registerFormSource = readFileSync(resolve('src/components/auth/RegisterForm.tsx'), 'utf8');
const adminSignupRouteSource = readFileSync(
  resolve('src/app/api/auth/admin-signup/route.ts'),
  'utf8'
);
const adminClaimRouteSource = readFileSync(
  resolve('src/app/api/auth/admin-claim/route.ts'),
  'utf8'
);

describe('Admin & User Login/Signup separation', () => {
  test('verifies invite codes safely without leaking length', () => {
    assert.equal(verifyInviteCodeTimingSafe('RCOEM-ADMIN-2026', 'RCOEM-ADMIN-2026'), true);
    assert.equal(verifyInviteCodeTimingSafe('  RCOEM-ADMIN-2026  ', 'RCOEM-ADMIN-2026'), true);
    assert.equal(verifyInviteCodeTimingSafe('short', 'much-longer-secret-code'), false);
    assert.equal(verifyInviteCodeTimingSafe('rcoem-admin-2026', 'RCOEM-ADMIN-2026'), false);
  });

  test('rejects placeholder or blank secret env values', () => {
    assert.equal(isConfiguredSecretValue(undefined), false);
    assert.equal(isConfiguredSecretValue('   '), false);
    assert.equal(isConfiguredSecretValue('your-admin-invite-code'), false);
    assert.equal(isConfiguredSecretValue('your-service-role-or-secret-key'), false);
    assert.equal(isConfiguredSecretValue('real-invite-secret-9482'), true);
  });

  test('resolves initial role mode and preserves mode across login/register links', () => {
    assert.equal(resolveInitialAuthRoleMode('admin', null), 'admin');
    assert.equal(resolveInitialAuthRoleMode(null, '/admin'), 'admin');
    assert.equal(resolveInitialAuthRoleMode(null, '/quizzes'), 'user');

    assert.equal(
      buildAuthPortalHref('/register', { roleMode: 'admin', redirectParam: '/admin' }),
      '/register?redirect=%2Fadmin&mode=admin'
    );
    assert.equal(
      buildAuthPortalHref('/login', { roleMode: 'admin', email: 'lead@rcoem.edu' }),
      '/login?email=lead%40rcoem.edu&mode=admin'
    );
    assert.equal(buildAuthPortalHref('/login', { roleMode: 'user' }), '/login');
  });

  test('locks admin_invite_codes table and validates SHA-256 hash inside SECURITY DEFINER RPC', () => {
    for (const sql of [policiesSql, inviteMigrationSql]) {
      assert.match(sql, /ALTER TABLE public\.admin_invite_codes ENABLE ROW LEVEL SECURITY/);
      assert.match(sql, /REVOKE ALL ON public\.admin_invite_codes FROM PUBLIC, anon, authenticated/);
      assert.match(sql, /CREATE OR REPLACE FUNCTION public\.claim_admin_role_with_code/);
      assert.match(sql, /SECURITY DEFINER/);
      assert.match(sql, /encode\(sha256\(convert_to\(/);
      assert.match(sql, /REVOKE ALL ON FUNCTION public\.claim_admin_role_with_code\(text\) FROM PUBLIC, anon/);
      assert.match(sql, /GRANT EXECUTE ON FUNCTION public\.claim_admin_role_with_code\(text\) TO authenticated/);
      assert.match(sql, /CREATE OR REPLACE FUNCTION public\.verify_admin_invite_code/);
      assert.match(sql, /GRANT EXECUTE ON FUNCTION public\.verify_admin_invite_code\(text\) TO anon, authenticated/);
    }
  });

  test('enforces Admin role verification on Admin Login and invite validation on Admin Signup', () => {
    assert.match(loginFormSource, /<AuthRoleToggle[\s\S]*context="login"/);
    assert.match(loginFormSource, /fetch\("\/api\/auth\/admin-claim"/);
    assert.match(loginFormSource, /fetch\("\/api\/admin\/me"/);
    assert.match(loginFormSource, /!payload\?\.data\?\.isAdmin/);
    assert.match(loginFormSource, /await logout\(\)/);

    assert.match(registerFormSource, /<AuthRoleToggle[\s\S]*context="register"/);
    assert.match(registerFormSource, /fetch\("\/api\/auth\/admin-signup"/);
    assert.match(registerFormSource, /fetch\("\/api\/auth\/admin-claim"/);

    assert.match(adminSignupRouteSource, /verifyInviteCodeTimingSafe/);
    assert.match(adminSignupRouteSource, /verify_admin_invite_code/);
    assert.match(adminClaimRouteSource, /claim_admin_role_with_code/);
  });
});
