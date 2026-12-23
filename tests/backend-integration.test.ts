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
const quizCatalogRoute = readFileSync(resolve('src/app/api/quizzes/route.ts'), 'utf8');
const quizDetailsRoute = readFileSync(resolve('src/app/api/quizzes/[id]/route.ts'), 'utf8');
const quizAttemptView = readFileSync(resolve('src/components/quiz/QuizAttemptView.tsx'), 'utf8');
const difficultyMigration = readFileSync(
  resolve('supabase/migrations/20261220000000_add_quiz_difficulty.sql'),
  'utf8'
);
const attemptIntegrityMigration = readFileSync(
  resolve('supabase/migrations/20261222010000_harden_attempt_integrity.sql'),
  'utf8'
);
const playerRateLimitsMigration = readFileSync(
  resolve('supabase/migrations/20261222020000_player_api_rate_limits.sql'),
  'utf8'
);
const quizVisibilityMigration = readFileSync(
  resolve('supabase/migrations/20261222000000_restrict_upcoming_quiz_content.sql'),
  'utf8'
);

describe('Backend database integration and security contracts', () => {
  describe('Database integrity', () => {
    test('persists validated quiz difficulty and serves it from Supabase', () => {
      assert.match(schema, /difficulty text NOT NULL DEFAULT 'medium'/);
      assert.match(schema, /CONSTRAINT quizzes_difficulty_check/);
      assert.match(difficultyMigration, /UPDATE public\.quizzes\s+SET difficulty = CASE/);
      assert.match(quizCatalogRoute, /difficulty:\s*q\.difficulty/);
      assert.match(quizDetailsRoute, /difficulty:\s*quiz\.difficulty/);
      assert.match(quizAttemptView, /difficulty:\s*quizData\.data\.quiz\.difficulty/);
      assert.doesNotMatch(quizCatalogRoute, /duration_seconds\s*<=\s*300/);
    });

    test('restricts player question content to published quizzes in their live window', () => {
      for (const sql of [policies, quizVisibilityMigration]) {
        assert.match(sql, /get_published_quiz_question_counts/);
        assert.match(sql, /quiz\.is_published\s+AND statement_timestamp\(\) >= quiz\.starts_at\s+AND statement_timestamp\(\) < quiz\.ends_at/);
        assert.match(sql, /quiz\.created_by = \(SELECT auth\.uid\(\)\)/);
      }
      assert.match(quizDetailsRoute, /quiz\.is_published && availability === 'live'/);
      assert.match(quizDetailsRoute, /get_published_quiz_question_counts/);
      assert.match(quizCatalogRoute, /get_published_quiz_question_counts/);
    });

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

    test('serializes answer saves and submissions for an attempt', () => {
      assert.match(
        attemptIntegrityMigration,
        /FROM public\.attempts\s+WHERE id = target_attempt_id AND user_id = v_user_id\s+FOR UPDATE/
      );
      assert.match(
        attemptIntegrityMigration,
        /FROM public\.attempts AS attempt[\s\S]+?FOR UPDATE;[\s\S]+?INSERT INTO public\.answers[\s\S]+?ON CONFLICT \(attempt_id, question_id\) DO UPDATE/
      );
      assert.match(attemptIntegrityMigration, /save_quiz_attempt_answer\(uuid, uuid, uuid\)/);
    });

    test('enforces database-backed limits for attempt starts, answer writes, and submissions', () => {
      for (const sql of [policies, playerRateLimitsMigration]) {
        assert.match(sql, /PRIMARY KEY \(user_id, action\)/);
        assert.match(sql, /WHEN 'attempt_start' THEN\s+v_limit := 5;\s+v_window_seconds := 600/);
        assert.match(sql, /WHEN 'answer_save' THEN\s+v_limit := 60;\s+v_window_seconds := 60/);
        assert.match(sql, /WHEN 'attempt_submit' THEN\s+v_limit := 10;\s+v_window_seconds := 60/);
        assert.match(sql, /quiz_attempt_start_rate_limit/);
        assert.match(sql, /quiz_answer_save_rate_limit/);
        assert.match(sql, /quiz_attempt_submit_rate_limit/);
        assert.match(sql, /Rate limit exceeded\. Retry after % seconds\./);
        assert.match(sql, /REVOKE ALL ON TABLE public\.quiz_api_rate_limits FROM PUBLIC, anon, authenticated/);
      }
      assert.match(
        playerRateLimitsMigration,
        /TG_TABLE_NAME = 'answers' AND TG_OP = 'INSERT'[\s\S]+?existing_answer\.question_id = NEW\.question_id/
      );
    });

    test('locks published quizzes and validates answer keys', () => {
      assert.match(schema, /CONSTRAINT quizzes_valid_window CHECK/);
      assert.match(schema, /assert_published_question_has_one_correct_option/);
      assert.match(schema, /CREATE CONSTRAINT TRIGGER question_options_answer_key_guard/);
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
    test('uses the atomic answer RPC and recovers a concurrent active-attempt insert', () => {
      assert.match(attemptsService, /rpc\('save_quiz_attempt_answer'/);
      assert.match(attemptsService, /insertError\?\.code === '23505'/);
      assert.doesNotMatch(attemptsService, /duration_seconds \+ 10/);
    });

    test('returns HTTP 429 when a player rate limit is reached', () => {
      assert.match(attemptsService, /case 'P0003':\s+throw new Error\(error\.message\)/);
      for (const routePath of [
        'src/app/api/attempts/route.ts',
        'src/app/api/attempts/[id]/answers/route.ts',
        'src/app/api/attempts/[id]/submit/route.ts',
      ]) {
        const route = readFileSync(resolve(routePath), 'utf8');
        assert.match(route, /message\.includes\('Rate limit exceeded'\)/);
        assert.match(route, /apiError\(message, status, isRateLimited \? 'rate_limited'/);
      }
    });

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
  });
});
