import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const middlewareSource = readFileSync(resolve('src/lib/middleware.ts'), 'utf8');
const landingPageSource = readFileSync(resolve('src/components/landing/LandingPage.tsx'), 'utf8');
const landingHeaderSource = readFileSync(resolve('src/components/landing/LandingHeader.tsx'), 'utf8');
const navbarSource = readFileSync(resolve('src/components/layout/Navbar.tsx'), 'utf8');

describe('Navbar auth state and OAuth root callback handling', () => {
  test('forwards root OAuth/OTP callback params to /auth/callback in middleware', () => {
    assert.match(middlewareSource, /pathname === '\/'/);
    assert.match(middlewareSource, /searchParams\.has\('code'\)/);
    assert.match(middlewareSource, /searchParams\.has\('token_hash'\)/);
    assert.match(middlewareSource, /callbackUrl\.pathname = '\/auth\/callback'/);
    assert.match(middlewareSource, /NextResponse\.redirect\(callbackUrl\)/);
  });

  test('renders auth-aware LandingHeader instead of static Login/Sign Up in LandingPage', () => {
    assert.match(landingPageSource, /<LandingHeader\s*\/>/);
    assert.doesNotMatch(landingPageSource, /href="\/login"/);
    assert.doesNotMatch(landingPageSource, /href="\/register"/);
  });

  test('shows Profile and account menu in LandingHeader when authenticated', () => {
    assert.match(landingHeaderSource, /useAuth\(\)/);
    assert.match(landingHeaderSource, /isLoading/);
    assert.match(landingHeaderSource, /isAuthenticated && user/);
    assert.match(landingHeaderSource, /href="\/profile"/);
    assert.match(landingHeaderSource, /My Profile/);
    assert.match(landingHeaderSource, /Logout/);
  });

  test('prevents Login/Sign Up flash during session hydration in Navbar', () => {
    assert.match(navbarSource, /isLoading/);
    assert.match(navbarSource, /isLoading \?/);
    assert.match(navbarSource, /isAuthenticated && user/);
  });
});
