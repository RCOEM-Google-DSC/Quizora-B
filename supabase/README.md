# Supabase database

This folder contains the database schema, access policies, and development seed
data for Quizora-B.

## Apply scripts

Run the scripts in this order in the Supabase SQL Editor:

1. `schema.sql` — core schema, tables, constraints, unique active attempt index, triggers, and Realtime publication.
2. `policies.sql` — row-level security, grants, answer-key protection, database-backed player rate limits, atomic answer saves (`save_quiz_attempt_answer()`), serialized submission (`submit_quiz_attempt()`), secure solution review (`get_submitted_quiz_review()`), and Admin Console RPCs (`get_admin_quiz_details()`, `admin_update_user_role()`).
3. `seed.sql` or `seed_10_quizzes.sql` — repeatable development fixtures.

If upgrading an existing database where `policies.sql` was previously applied, run `supabase/migrations/20261220010000_admin_console_rpcs.sql` and `supabase/migrations/20261222010000_admin_invite_signup.sql` in the SQL Editor.

The schema and policies must be applied before the seed script. `policies.sql` automatically creates and grants execution on `submit_quiz_attempt()`, `get_submitted_quiz_review()`, `get_admin_quiz_details()`, `admin_update_user_role()`, `claim_admin_role_with_code()`, and `verify_admin_invite_code()`. Run these scripts only in a development or test Supabase project, not in production.

### Admin invite signup setup

To enable self-service **Admin Sign Up** from `/register`, choose either option:
1. **Server env vars**: set `ADMIN_INVITE_CODE` and `SUPABASE_SERVICE_ROLE_KEY` in `.env.local` / Vercel.
2. **Database invite hash (works with Confirm Email ON and no service role key)**: apply `migrations/20261222010000_admin_invite_signup.sql` and insert a SHA-256 hash of your chosen secret code in the Supabase SQL Editor:
   ```sql
   INSERT INTO public.admin_invite_codes (label, code_hash, assigned_role)
   VALUES ('org-admin', encode(sha256(convert_to('<YOUR_SECRET_INVITE_CODE>', 'UTF8')), 'hex'), 'quiz_admin');
   ```

For an existing database, apply `migrations/20261220000000_add_quiz_difficulty.sql`
before the updated policies and seed scripts. It backfills difficulty for existing
quizzes and enforces the supported values. Fresh databases receive the column
through `schema.sql` and do not need this migration.

For existing databases, also apply
`migrations/20261222000000_restrict_upcoming_quiz_content.sql` to prevent players
from reading question and option content before a published quiz starts. The
published-quiz question-count RPC keeps counts available without exposing content.

For existing databases, apply
`migrations/20261222010000_harden_attempt_integrity.sql` after the quiz-content
visibility migration. It serializes answer saves and submissions per attempt
and makes answer retries idempotent.

For existing databases, then apply
`migrations/20261222020000_player_api_rate_limits.sql`. It limits authenticated
users to 5 attempt starts per 10 minutes, 60 answer writes per minute, and 10
submissions per minute. The database enforces these limits for both API and
direct authenticated database writes. Supabase Auth sign-in rate limits are
managed separately in the Supabase Auth settings.

## Seed data

`seed.sql` is safe to rerun: its fixture rows use stable IDs and are upserted.
It creates three published quizzes (upcoming, live, and finished), five sample
questions, and four options per question with one correct option.

Leaderboard fixtures are added only when the project already has profiles with
the usernames `demo_player_one` and `demo_player_two`. Create two disposable
test accounts whose email names produce those usernames, or set those usernames
on disposable test profiles before running the seed script. The script creates
three submitted attempts and corresponding scores: two players have equal scores
with different completion times, and one player has a lower-scoring retake. If
the two demo profiles are absent, it prints a notice and seeds the quiz fixtures
without creating attempts or scores. No auth users or passwords are created by
the seed script.

The seed data uses fixed quiz IDs:

| State | Quiz ID |
| --- | --- |
| Upcoming | `10000000-0000-4000-8000-000000000001` |
| Live | `10000000-0000-4000-8000-000000000002` |
| Finished | `10000000-0000-4000-8000-000000000003` |

Availability dates are relative to the time the script runs, so rerunning the
script resets the three quiz windows relative to the current time.

## Design decisions

- Quizzes use one availability window; a separate sessions table is not part of
  this initial schema.
- Retakes create separate attempt and score rows. The leaderboard uses each
  player's best attempt (highest score, then fastest time).
- Ties with the same score and completion time receive the same competition
  rank, while the next rank accounts for the tied entries.
- `attempts` and `answers` are the private attempt record; `scores` is the
  leaderboard feed.
- Correct options and explanations are protected by database grants in
  `policies.sql` and are revealed through the submitted-attempt review function.
- The client subscribes to score changes through Supabase Realtime and reloads
  the authoritative leaderboard response after a change.

## Acceptance checks

The application test suite also verifies the checked-in database contracts:

```bash
npm test
```

These checks cover RLS ownership, answer-key protection, published-quiz
locking, submitted-attempt consistency, active-attempt uniqueness, and
leaderboard best-attempt ranking. They are contract checks against the SQL
files; run the scripts in a development or test Supabase project to validate
the live database behavior.

### Optional live player-flow check

The player-flow integration test uses a disposable participant account and a
published quiz whose availability window is currently live. It creates or
resumes an attempt, saves and reloads an answer, submits, verifies duplicate
submission behavior and answer review, and waits for the score Realtime event.
The test leaves its attempt and score in the test project, so do not point it at
production. Configure these additional environment variables before running
`npm test`:

- `SUPABASE_TEST_PLAYER_EMAIL` and `SUPABASE_TEST_PLAYER_PASSWORD`
- `SUPABASE_TEST_LIVE_QUIZ_ID`

Google sign-in itself still needs a manual check on the deployed domain; use a
disposable account and confirm the callback returns to the same hostname that
started authentication.

### Optional live RLS checks

The Supabase integration tests can verify upcoming-content visibility and
participant attempt isolation against a disposable test project. Configure
these environment variables in the test shell (do not commit credentials):

- `SUPABASE_TEST_URL` and `SUPABASE_TEST_ANON_KEY`
- `SUPABASE_TEST_UPCOMING_QUIZ_ID` and `SUPABASE_TEST_UPCOMING_QUESTION_ID`
- `SUPABASE_TEST_UNPUBLISHED_QUIZ_ID` and `SUPABASE_TEST_UNPUBLISHED_QUESTION_ID`
- `SUPABASE_TEST_ADMIN_EMAIL` and `SUPABASE_TEST_ADMIN_PASSWORD`
- `SUPABASE_TEST_PARTICIPANT_EMAIL` and `SUPABASE_TEST_PARTICIPANT_PASSWORD`
- `SUPABASE_TEST_OTHER_PARTICIPANT_EMAIL` and `SUPABASE_TEST_OTHER_PARTICIPANT_PASSWORD`
- `SUPABASE_TEST_PARTICIPANT_ATTEMPT_ID` and `SUPABASE_TEST_OTHER_ATTEMPT_ID`

The upcoming fixture must be published but not yet started; the unpublished
fixture must not be published. The two attempt IDs must belong to the
corresponding disposable participant accounts. With those fixtures configured,
run `npm test`.

After applying the scripts, run these checks in the SQL Editor.

Confirm all three quiz states and question counts:

```sql
SELECT
  id,
  title,
  CASE
    WHEN now() < starts_at THEN 'Upcoming'
    WHEN now() < ends_at THEN 'Live'
    ELSE 'Finished'
  END AS status,
  (SELECT count(*) FROM public.questions WHERE quiz_id = quiz.id) AS question_count
FROM public.quizzes AS quiz
WHERE id IN (
  '10000000-0000-4000-8000-000000000001',
  '10000000-0000-4000-8000-000000000002',
  '10000000-0000-4000-8000-000000000003'
)
ORDER BY starts_at;
```

Confirm that every seeded question has four options and exactly one correct
option:

```sql
SELECT
  question.id,
  count(answer_option.id) AS option_count,
  count(*) FILTER (WHERE answer_option.is_correct) AS correct_option_count
FROM public.questions AS question
LEFT JOIN public.question_options AS answer_option
  ON answer_option.question_id = question.id
WHERE question.id BETWEEN
  '20000000-0000-4000-8000-000000000001'::uuid
  AND '20000000-0000-4000-8000-000000000005'::uuid
GROUP BY question.id
ORDER BY question.id;
```

If the demo profiles are present, verify their submitted scores:

```sql
SELECT profile.username, score.score, score.total_points, score.time_taken_seconds
FROM public.scores AS score
JOIN public.profiles AS profile ON profile.id = score.user_id
WHERE score.quiz_id = '10000000-0000-4000-8000-000000000002'
ORDER BY score.score DESC, score.time_taken_seconds ASC;
```
