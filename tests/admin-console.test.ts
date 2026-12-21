import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  canEditQuiz,
  computeQuizLifecycleStatus,
  validateQuestionsForDraft,
  validateQuestionsForPublish,
  validateQuizMetadata,
} from '../src/lib/admin-validation.ts';

const policiesSql = readFileSync(resolve('supabase/policies.sql'), 'utf8');
const migrationSql = readFileSync(
  resolve('supabase/migrations/20261220010000_admin_console_rpcs.sql'),
  'utf8'
);
const adminServiceSource = readFileSync(resolve('src/services/admin.service.ts'), 'utf8');
const middlewareSource = readFileSync(resolve('src/lib/middleware.ts'), 'utf8');

describe('Admin Console & Quiz Authoring Tests', () => {
  describe('1. Lifecycle & Editability Rules', () => {
    test('identifies draft, upcoming, live, and finished quiz states accurately', () => {
      const now = new Date('2026-12-20T12:00:00Z');
      assert.equal(
        computeQuizLifecycleStatus(false, '2026-12-20T10:00:00Z', '2026-12-20T14:00:00Z', now),
        'draft'
      );
      assert.equal(
        computeQuizLifecycleStatus(true, '2026-12-20T13:00:00Z', '2026-12-20T15:00:00Z', now),
        'upcoming'
      );
      assert.equal(
        computeQuizLifecycleStatus(true, '2026-12-20T11:00:00Z', '2026-12-20T15:00:00Z', now),
        'live'
      );
      assert.equal(
        computeQuizLifecycleStatus(true, '2026-12-20T09:00:00Z', '2026-12-20T11:30:00Z', now),
        'finished'
      );
    });

    test('permits editing drafts and scheduled upcoming quizzes, locks once live', () => {
      const now = new Date('2026-12-20T12:00:00Z');
      assert.equal(canEditQuiz(false, '2026-12-20T10:00:00Z', now), true);
      assert.equal(canEditQuiz(true, '2026-12-20T13:00:00Z', now), true);
      assert.equal(canEditQuiz(true, '2026-12-20T11:00:00Z', now), false);
    });
  });

  describe('2. Quiz Metadata & Publish Validation', () => {
    test('rejects invalid titles, negative marks/duration, or inverted date windows', () => {
      assert.throws(() => validateQuizMetadata({ title: '   ' }), /cannot be empty/);
      assert.throws(() => validateQuizMetadata({ marksPerQuestion: 0 }), /positive integer/);
      assert.throws(() => validateQuizMetadata({ durationSeconds: -10 }), /positive integer/);
      assert.throws(
        () =>
          validateQuizMetadata({
            startsAt: '2026-12-20T15:00:00Z',
            endsAt: '2026-12-20T14:00:00Z',
          }),
        /must be after start time/
      );
    });

    test('allows saving drafts with non-empty question/option text before publish checks', () => {
      assert.doesNotThrow(() =>
        validateQuestionsForDraft([
          {
            text: 'Draft question without correct key picked yet',
            position: 1,
            options: [{ text: 'Option A', isCorrect: false, position: 1 }],
          },
        ])
      );
    });

    test('blocks publishing empty quizzes, <2 options, 0 correct options, or >1 correct options', () => {
      assert.throws(() => validateQuestionsForPublish([]), /at least one question/);

      assert.throws(
        () =>
          validateQuestionsForPublish([
            {
              text: 'Only one option',
              position: 1,
              options: [{ text: 'Only A', isCorrect: true, position: 1 }],
            },
          ]),
        /at least 2 options/
      );

      assert.throws(
        () =>
          validateQuestionsForPublish([
            {
              text: 'No correct option marked',
              position: 1,
              options: [
                { text: 'A', isCorrect: false, position: 1 },
                { text: 'B', isCorrect: false, position: 2 },
              ],
            },
          ]),
        /exactly 1 correct option/
      );

      assert.throws(
        () =>
          validateQuestionsForPublish([
            {
              text: 'Two correct options marked',
              position: 1,
              options: [
                { text: 'A', isCorrect: true, position: 1 },
                { text: 'B', isCorrect: true, position: 2 },
              ],
            },
          ]),
        /exactly 1 correct option/
      );

      assert.doesNotThrow(() =>
        validateQuestionsForPublish([
          {
            text: 'Valid published question',
            explanation: 'Because A is correct.',
            position: 1,
            options: [
              { text: 'A', isCorrect: true, position: 1 },
              { text: 'B', isCorrect: false, position: 2 },
            ],
          },
        ])
      );
    });
  });

  describe('3. Security, RLS, Role Management & Admin RPC Contracts', () => {
    test('defines get_admin_quiz_details and admin_update_user_role in both policies.sql and migration', () => {
      for (const sql of [policiesSql, migrationSql]) {
        assert.match(sql, /CREATE OR REPLACE FUNCTION public\.get_admin_quiz_details/);
        assert.match(sql, /v_role NOT IN \('super_admin', 'quiz_admin', 'quiz_host'\)/);
        assert.match(sql, /CREATE OR REPLACE FUNCTION public\.admin_update_user_role/);
        assert.match(sql, /v_caller_role <> 'super_admin'/);
        assert.match(sql, /Cannot demote the last remaining super_admin/);
      }
    });

    test('enforces requireAdmin for quiz authoring and super_admin for role management', () => {
      assert.match(adminServiceSource, /await requireAdmin\(\)/);
      assert.match(adminServiceSource, /await requireRole\(\["super_admin"\]\)/);
      assert.match(middlewareSource, /pathname\.startsWith\('\/admin'\)/);
    });
  });
});
