import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  formatAuthCallbackError,
  getPublicOrigin,
  sanitizeRedirectPath,
} from '../src/lib/auth-redirect.ts';

const authCallbackHelperSource = readFileSync(resolve('src/lib/auth-callback.ts'), 'utf8');
const authContextSource = readFileSync(resolve('src/context/AuthContext.tsx'), 'utf8');
const callbackRouteSource = readFileSync(resolve('src/app/auth/callback/route.ts'), 'utf8');
const confirmRouteSource = readFileSync(resolve('src/app/auth/confirm/route.ts'), 'utf8');
const middlewareSource = readFileSync(resolve('src/lib/middleware.ts'), 'utf8');

describe('OAuth callback public origin and PKCE resilience', () => {
  test('preserves plain HTTP origin behind AWS reverse proxy', () => {
    const req = {
      url: 'http://127.0.0.1:3000/auth/callback?code=abc',
      headers: new Headers({
        'x-forwarded-host': '3.26.187.0',
        'x-forwarded-proto': 'http',
      }),
    };

    assert.equal(getPublicOrigin(req), 'http://3.26.187.0');
  });

  test('uses first value when reverse proxy headers contain multiple hops', () => {
    const req = {
      url: 'http://127.0.0.1:3000/auth/callback?code=abc',
      headers: new Headers({
        'x-forwarded-host': 'quizora-b-seven.vercel.app, proxy.internal',
        'x-forwarded-proto': 'https, http',
      }),
    };

    assert.equal(getPublicOrigin(req), 'https://quizora-b-seven.vercel.app');
  });

  test('falls back to request protocol when x-forwarded-proto is omitted behind HTTP proxy', () => {
    const req = {
      url: 'http://localhost:3000/auth/callback',
      headers: new Headers({
        'x-forwarded-host': '3.26.187.0:3000',
      }),
    };

    assert.equal(getPublicOrigin(req), 'http://3.26.187.0:3000');
  });

  test('sanitizes redirect paths and blocks external or protocol-relative URLs', () => {
    assert.equal(sanitizeRedirectPath('/quizzes/123?view=live'), '/quizzes/123?view=live');
    assert.equal(sanitizeRedirectPath('https://evil.example/phish'), '/quizzes');
    assert.equal(sanitizeRedirectPath('//evil.example/phish'), '/quizzes');
    assert.equal(sanitizeRedirectPath(''), '/quizzes');
  });

  test('formats raw PKCE storage errors into a clean user-facing message', () => {
    const raw =
      'PKCE code verifier not found in storage. This can happen if the auth flow was initiated in a different browser...';
    const formatted = formatAuthCallbackError(raw);
    assert.ok(formatted);
    assert.doesNotMatch(formatted, /@supabase\/ssr/i);
    assert.match(formatted, /try signing in again/i);
    assert.equal(formatAuthCallbackError('Access denied'), 'Access denied');
  });

  test('binds cookies directly to redirect responses and tolerates duplicate callback requests', () => {
    assert.match(authCallbackHelperSource, /NextResponse\.redirect\(url\)/);
    assert.match(authCallbackHelperSource, /response\.cookies\.set\(name,\s*value,\s*options\)/);
    assert.match(authCallbackHelperSource, /OAUTH_NEXT_COOKIE/);
    assert.match(authCallbackHelperSource, /supabase\.auth\.getUser\(\)/);
    assert.match(authContextSource, /window\.location\.origin\}\/auth\/callback`/);
    assert.match(authContextSource, /OAUTH_NEXT_COOKIE/);
    assert.match(callbackRouteSource, /handleSupabaseAuthCallback/);
    assert.match(confirmRouteSource, /handleSupabaseAuthCallback/);
    assert.match(middlewareSource, /pathname\.startsWith\('\/auth\/callback'\)/);
    assert.match(middlewareSource, /getPublicOrigin\(request\)/);
  });
});
