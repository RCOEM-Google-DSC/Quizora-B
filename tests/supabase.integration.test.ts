import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createClient } from '@supabase/supabase-js';

const url = process.env.SUPABASE_TEST_URL;
const key = process.env.SUPABASE_TEST_ANON_KEY;
const participantEmail = process.env.SUPABASE_TEST_PARTICIPANT_EMAIL;
const participantPassword = process.env.SUPABASE_TEST_PARTICIPANT_PASSWORD;
const otherParticipantEmail = process.env.SUPABASE_TEST_OTHER_PARTICIPANT_EMAIL;
const otherParticipantPassword = process.env.SUPABASE_TEST_OTHER_PARTICIPANT_PASSWORD;
const adminEmail = process.env.SUPABASE_TEST_ADMIN_EMAIL;
const adminPassword = process.env.SUPABASE_TEST_ADMIN_PASSWORD;
const upcomingQuizId = process.env.SUPABASE_TEST_UPCOMING_QUIZ_ID;
const upcomingQuestionId = process.env.SUPABASE_TEST_UPCOMING_QUESTION_ID;
const unpublishedQuizId = process.env.SUPABASE_TEST_UNPUBLISHED_QUIZ_ID;
const unpublishedQuestionId = process.env.SUPABASE_TEST_UNPUBLISHED_QUESTION_ID;
const participantAttemptId = process.env.SUPABASE_TEST_PARTICIPANT_ATTEMPT_ID;
const otherParticipantAttemptId = process.env.SUPABASE_TEST_OTHER_ATTEMPT_ID;

function createTestClient() {
  if (!url || !key) {
    throw new Error('Supabase integration test URL and anon key are required.');
  }

  return createClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

async function signIn(email: string, password: string) {
  const client = createTestClient();
  const { error } = await client.auth.signInWithPassword({ email, password });
  assert.ifError(error);
  return client;
}

test('executes a live Supabase database query when test credentials are configured', async (context) => {
  if (!url || !key) {
    context.skip('Set SUPABASE_TEST_URL and SUPABASE_TEST_ANON_KEY for live integration checks.');
    return;
  }

  const supabase = createTestClient();
  const { error } = await supabase.from('quizzes').select('id').limit(1);

  assert.ifError(error);
});

test('hides upcoming quiz questions and options from players but allows admin review', async (context) => {
  if (
    !url ||
    !key ||
    !upcomingQuizId ||
    !upcomingQuestionId ||
    !unpublishedQuizId ||
    !unpublishedQuestionId ||
    !adminEmail ||
    !adminPassword
  ) {
    context.skip(
      'Configure test-project credentials, upcoming quiz/question IDs, and admin credentials to verify quiz-content RLS.'
    );
    return;
  }

  const anonymousClient = createTestClient();
  const { data: publicQuestions, error: publicQuestionError } = await anonymousClient
    .from('questions')
    .select('id')
    .eq('quiz_id', upcomingQuizId);
  assert.ifError(publicQuestionError);
  assert.deepEqual(publicQuestions, []);

  const { data: publicOptions, error: publicOptionError } = await anonymousClient
    .from('question_options')
    .select('id')
    .eq('question_id', upcomingQuestionId);
  assert.ifError(publicOptionError);
  assert.deepEqual(publicOptions, []);

  const { data: unpublishedQuiz, error: unpublishedQuizError } = await anonymousClient
    .from('quizzes')
    .select('id')
    .eq('id', unpublishedQuizId);
  assert.ifError(unpublishedQuizError);
  assert.deepEqual(unpublishedQuiz, []);

  const { data: unpublishedQuestions, error: unpublishedQuestionError } =
    await anonymousClient
      .from('questions')
      .select('id')
      .eq('id', unpublishedQuestionId);
  assert.ifError(unpublishedQuestionError);
  assert.deepEqual(unpublishedQuestions, []);

  const { data: unpublishedOptions, error: unpublishedOptionError } =
    await anonymousClient
      .from('question_options')
      .select('id')
      .eq('question_id', unpublishedQuestionId);
  assert.ifError(unpublishedOptionError);
  assert.deepEqual(unpublishedOptions, []);

  const adminClient = await signIn(adminEmail, adminPassword);
  const { data: adminQuestions, error: adminQuestionError } = await adminClient
    .from('questions')
    .select('id')
    .eq('id', upcomingQuestionId);
  assert.ifError(adminQuestionError);
  assert.equal(adminQuestions?.length, 1);
});

test('participants can read their own attempts but not another participants attempts or answers', async (context) => {
  if (
    !url ||
    !key ||
    !participantEmail ||
    !participantPassword ||
    !otherParticipantEmail ||
    !otherParticipantPassword ||
    !participantAttemptId ||
    !otherParticipantAttemptId
  ) {
    context.skip(
      'Configure two disposable participant accounts and their attempt IDs to verify attempt-ownership RLS.'
    );
    return;
  }

  const participantClient = await signIn(participantEmail, participantPassword);
  const otherParticipantClient = await signIn(
    otherParticipantEmail,
    otherParticipantPassword
  );

  const { data: ownAttempt, error: ownAttemptError } = await participantClient
    .from('attempts')
    .select('id')
    .eq('id', participantAttemptId);
  assert.ifError(ownAttemptError);
  assert.equal(ownAttempt?.length, 1);

  const { data: otherAttempt, error: otherAttemptError } = await participantClient
    .from('attempts')
    .select('id')
    .eq('id', otherParticipantAttemptId);
  assert.ifError(otherAttemptError);
  assert.deepEqual(otherAttempt, []);

  const { data: otherParticipantOwnAttempt, error: otherParticipantOwnAttemptError } =
    await otherParticipantClient
      .from('attempts')
      .select('id')
      .eq('id', otherParticipantAttemptId);
  assert.ifError(otherParticipantOwnAttemptError);
  assert.equal(otherParticipantOwnAttempt?.length, 1);

  const { data: otherAnswers, error: otherAnswersError } = await participantClient
    .from('answers')
    .select('id')
    .eq('attempt_id', otherParticipantAttemptId);
  assert.ifError(otherAnswersError);
  assert.deepEqual(otherAnswers, []);
});
