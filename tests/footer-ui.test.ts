import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const footerSource = readFileSync(resolve('src/components/layout/Footer.tsx'), 'utf8');

describe('Footer auth visibility and wordmark layout fixes', () => {
  test('hides Login and Sign Up when authenticated and shows My Profile instead', () => {
    assert.match(footerSource, /"use client"/);
    assert.match(footerSource, /useAuth\(\)/);
    assert.match(footerSource, /isAuthenticated/);
    assert.match(footerSource, /isLoading/);
    assert.match(footerSource, /href:\s*"\/profile",\s*label:\s*"My Profile"/);
    assert.match(footerSource, /isLoading\s*\?\s*baseLinks\s*:\s*isAuthenticated\s*\?\s*\[\.\.\.baseLinks,\s*\.\.\.authLinks\]/);
  });

  test('renders full unclipped quizora-B wordmark without fixed fractional height', () => {
    assert.doesNotMatch(footerSource, /height:\s*"0\.62em"/);
    assert.match(footerSource, /leading-\[1\.05\]/);
    assert.match(footerSource, /quizora-B/);
  });
});
