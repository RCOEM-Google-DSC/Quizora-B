import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  assignCompetitionRanks,
  selectBestAttempts,
} from '../src/services/leaderboard.service.ts';

const schema = readFileSync(resolve('supabase/schema.sql'), 'utf8');
const policies = readFileSync(resolve('supabase/policies.sql'), 'utf8');
const attemptsService = readFileSync(resolve('src/services/attempts.service.ts'), 'utf8');
const difficultyMigration = readFileSync(
  resolve('supabase/migrations/20261220000000_add_quiz_difficulty.sql'),
  'utf8'
);
const quizCatalogRoute = readFileSync(resolve('src/app/api/quizzes/route.ts'), 'utf8');
const quizDetailsRoute = readFileSync(resolve('src/app/api/quizzes/[id]/route.ts'), 'utf8');
const quizSeed = readFileSync(resolve('supabase/seed.sql'), 'utf8');
const tenQuizSeed = readFileSync(resolve('supabase/seed_10_quizzes.sql'), 'utf8');

describe('Backend database integration and security contracts', () => {
  describe('Database integrity', () => {
    test('keeps submitted attempts internally consistent', () => {
      assert.match(schema, /CONSTRAINT attempts_submission_state CHECK/);
      assert.match(schema, /status = 'submitted' AND submitted_at IS NOT NULL/);
      assert.match(schema, /CONSTRAINT attempts_score_within_total CHECK/);
      assert.match(schema, /CONSTRAINT scores_attempt_matches_quiz_and_user/);
    });

    test('allows only one active attempt per user and quiz', () => {
      assert.match(
        schema,
        /CREATE UNIQUE INDEX IF NOT EXISTS idx_one_active_attempt_per_user_quiz/
      );
      assert.match(schema, /WHERE \(status = 'in_progress'\)/);
    });

    test('locks published quizzes and validates answer keys', () => {
      assert.match(schema, /CONSTRAINT quizzes_valid_window CHECK/);
      assert.match(schema, /assert_published_question_has_one_correct_option/);
      assert.match(schema, /CREATE CONSTRAINT TRIGGER question_options_answer_key_guard/);
    });

    test('persists and constrains quiz difficulty with a legacy-data backfill', () => {
      assert.match(schema, /difficulty text NOT NULL DEFAULT 'medium'/);
      assert.match(schema, /CONSTRAINT quizzes_difficulty_valid CHECK/);
      assert.match(difficultyMigration, /ADD COLUMN IF NOT EXISTS difficulty text/);
      assert.match(difficultyMigration, /WHERE difficulty IS NULL/);
      assert.match(difficultyMigration, /ALTER COLUMN difficulty SET NOT NULL/);
      assert.match(difficultyMigration, /quizzes_difficulty_valid/);
    });

    test('sets difficulty in both repeatable seed scripts', () => {
      assert.match(quizSeed, /category,\s+difficulty,\s+instructions/);
      assert.match(quizSeed, /difficulty = EXCLUDED\.difficulty/);
      assert.match(tenQuizSeed, /category, difficulty, instructions/);
      assert.match(tenQuizSeed, /difficulty = EXCLUDED\.difficulty/);
    });
  });

  describe('Row-level security and answer-key protection', () => {
    test('enables RLS on every user-facing table', () => {
      for (const table of [
        'profiles',
        'quizzes',
        'questions',
        'question_options',
        'attempts',
        'answers',
        'scores',
      ]) {
        assert.match(policies, new RegExp(`ALTER TABLE public\\.${table} ENABLE ROW LEVEL SECURITY`));
      }
    });

    test('restricts attempts and answers to the authenticated owner', () => {
      assert.match(policies, /CREATE POLICY attempts_read_own/);
      assert.match(policies, /USING \(user_id = \(SELECT auth\.uid\(\)\)\)/);
      assert.match(policies, /CREATE POLICY answers_read_own/);
      assert.match(policies, /attempt\.user_id = \(SELECT auth\.uid\(\)\)/);
    });

    test('does not grant answer keys during active quiz access', () => {
      assert.match(policies, /REVOKE SELECT \(explanation\)/);
      assert.match(policies, /REVOKE SELECT \(is_correct\)/);
      assert.match(policies, /CREATE OR REPLACE FUNCTION public\.get_submitted_quiz_review/);
      assert.match(policies, /attempt\.status = 'submitted'/);
      assert.match(policies, /GRANT EXECUTE ON FUNCTION public\.get_submitted_quiz_review/);
    });

    test('validates answer ownership and question-option relationships', () => {
      assert.match(policies, /CREATE POLICY answers_insert_during_own_attempt/);
      assert.match(policies, /answer_option\.question_id = answers\.question_id/);
      assert.match(policies, /CREATE POLICY answers_update_during_own_attempt/);
    });

    test('hides upcoming question content while preserving safe question counts', () => {
      assert.match(
        policies,
        /questions_read_available_quizzes[\s\S]*?quiz\.is_published AND statement_timestamp\(\) >= quiz\.starts_at/
      );
      assert.match(
        policies,
        /question_options_read_available_quizzes[\s\S]*?quiz\.is_published AND statement_timestamp\(\) >= quiz\.starts_at/
      );
      assert.match(
        policies,
        /FUNCTION public\.get_published_quiz_question_counts\(\)[\s\S]*?SECURITY DEFINER[\s\S]*?WHERE quiz\.is_published/
      );
      assert.match(
        policies,
        /GRANT EXECUTE ON FUNCTION public\.get_published_quiz_question_counts\(\)\s+TO anon, authenticated/
      );
    });
  });

  describe('Production leaderboard behavior', () => {
    test('selects the best attempt when a worse attempt appears first', () => {
      const scores = [
        { id: 'bob-worse', user_id: 'bob', score: 6, time_taken_seconds: 20, submitted_at: '2026-01-02', },
        { id: 'alice', user_id: 'alice', score: 8, time_taken_seconds: 50, submitted_at: '2026-01-01', },
        { id: 'bob-best', user_id: 'bob', score: 10, time_taken_seconds: 90, submitted_at: '2026-01-03', },
      ];

      const best = selectBestAttempts(scores);

      assert.deepEqual(best.map(({ id }) => id), ['bob-best', 'alice']);
      assert.equal(best[0].score, 10);
    });

    test('sorts unsorted results and assigns production competition ranks', () => {
      const scores = [
        { id: 'third', user_id: 'third', score: 8, time_taken_seconds: 30, submitted_at: '2026-01-03' },
        { id: 'second', user_id: 'second', score: 10, time_taken_seconds: 40, submitted_at: '2026-01-02' },
        { id: 'first', user_id: 'first', score: 10, time_taken_seconds: 40, submitted_at: '2026-01-01' },
      ];

      const ranked = assignCompetitionRanks(selectBestAttempts(scores));

      assert.deepEqual(ranked.map(({ id, rank }) => ({ id, rank })), [
        { id: 'first', rank: 1 },
        { id: 'second', rank: 1 },
        { id: 'third', rank: 3 },
      ]);
    });
  });

  describe('API input and authorization contracts', () => {
    test('requires authentication for profile and attempt data', () => {
      assert.match(policies, /CREATE POLICY attempts_read_own/);
      assert.match(policies, /TO authenticated/);
      assert.match(attemptsService, /Authentication required/);
    });

    test('exposes submitted review data through a restricted RPC', () => {
      assert.match(policies, /LANGUAGE sql/);
      assert.match(policies, /STABLE/);
      assert.match(policies, /SECURITY DEFINER/);
      assert.match(policies, /REVOKE ALL ON FUNCTION public\.get_submitted_quiz_review/);
    });

    test('catalog and details APIs use persisted difficulty and safe counts', () => {
      assert.match(quizCatalogRoute, /difficulty, marks_per_question/);
      assert.match(quizCatalogRoute, /rpc\('get_published_quiz_question_counts'\)/);
      assert.doesNotMatch(quizCatalogRoute, /duration_seconds <= 300/);
      assert.match(quizCatalogRoute, /Number\.isSafeInteger\(questionCount\)/);
      assert.doesNotMatch(quizCatalogRoute, /questionCounts\.get\(quiz\.id\) \?\? 0/);
      assert.match(quizDetailsRoute, /difficulty: quiz\.difficulty/);
      assert.match(quizDetailsRoute, /availability !== 'upcoming'/);
      assert.match(quizDetailsRoute, /UUID_PATTERN\.test\(quizId\)/);
      assert.match(quizDetailsRoute, /rpc\(\s*'get_published_quiz_question_counts'/);
      assert.match(quizDetailsRoute, /Number\.isSafeInteger\(questionCount\)/);
      assert.doesNotMatch(quizCatalogRoute, /apiError\(error\.message/);
      assert.doesNotMatch(quizDetailsRoute, /apiError\(questionsError\.message/);
    });
  });
});
