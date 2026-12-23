import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createClient } from '@supabase/supabase-js';

const url = process.env.SUPABASE_TEST_URL;
const key = process.env.SUPABASE_TEST_ANON_KEY;
const email = process.env.SUPABASE_TEST_PLAYER_EMAIL;
const password = process.env.SUPABASE_TEST_PLAYER_PASSWORD;
const quizId = process.env.SUPABASE_TEST_LIVE_QUIZ_ID;

async function withTimeout(
  promise: Promise<void>,
  milliseconds: number,
  message: string
): Promise<void> {
  let timeout: NodeJS.Timeout | undefined;

  try {
    await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timeout = setTimeout(() => reject(new Error(message)), milliseconds);
      }),
    ]);
  } finally {
    if (timeout) clearTimeout(timeout);
  }
}

test('completes a player attempt journey against disposable Supabase', async (context) => {
  if (!url || !key || !email || !password || !quizId) {
    context.skip(
      'Set SUPABASE_TEST_URL, SUPABASE_TEST_ANON_KEY, SUPABASE_TEST_PLAYER_EMAIL, SUPABASE_TEST_PLAYER_PASSWORD, and SUPABASE_TEST_LIVE_QUIZ_ID.'
    );
    return;
  }

  const supabase = createClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data: authData, error: authError } = await supabase.auth.signInWithPassword({
    email,
    password,
  });
  assert.ifError(authError);
  assert.ok(authData.user);

  const { data: quiz, error: quizError } = await supabase
    .from('quizzes')
    .select('id, is_published, starts_at, ends_at')
    .eq('id', quizId)
    .single();
  assert.ifError(quizError);
  assert.ok(quiz);
  assert.equal(quiz.is_published, true);
  assert.ok(Date.now() >= new Date(quiz.starts_at).getTime());
  assert.ok(Date.now() < new Date(quiz.ends_at).getTime());

  const { data: questions, error: questionsError } = await supabase
    .from('questions')
    .select('id')
    .eq('quiz_id', quizId)
    .order('position', { ascending: true })
    .limit(1);
  assert.ifError(questionsError);
  assert.ok(questions?.[0], 'The live test quiz must contain a question.');

  const { data: options, error: optionsError } = await supabase
    .from('question_options')
    .select('id')
    .eq('question_id', questions[0].id)
    .order('position', { ascending: true })
    .limit(1);
  assert.ifError(optionsError);
  assert.ok(options?.[0], 'The test question must contain an option.');

  const { data: existingAttempt, error: existingAttemptError } = await supabase
    .from('attempts')
    .select('id')
    .eq('quiz_id', quizId)
    .eq('user_id', authData.user.id)
    .eq('status', 'in_progress')
    .maybeSingle();
  assert.ifError(existingAttemptError);

  let attemptId = existingAttempt?.id;
  if (!attemptId) {
    const { data: createdAttempt, error: createAttemptError } = await supabase
      .from('attempts')
      .insert({ quiz_id: quizId, user_id: authData.user.id })
      .select('id')
      .single();
    assert.ifError(createAttemptError);
    assert.ok(createdAttempt);
    attemptId = createdAttempt.id;
  }

  const { data: existingAnswer, error: existingAnswerError } = await supabase
    .from('answers')
    .select('id')
    .eq('attempt_id', attemptId)
    .eq('question_id', questions[0].id)
    .maybeSingle();
  assert.ifError(existingAnswerError);

  if (existingAnswer) {
    const { error } = await supabase
      .from('answers')
      .update({ option_id: options[0].id })
      .eq('id', existingAnswer.id);
    assert.ifError(error);
  } else {
    const { error } = await supabase.from('answers').insert({
      attempt_id: attemptId,
      question_id: questions[0].id,
      option_id: options[0].id,
    });
    assert.ifError(error);
  }

  const { data: recoveredAnswers, error: recoveryError } = await supabase
    .from('answers')
    .select('question_id, option_id')
    .eq('attempt_id', attemptId);
  assert.ifError(recoveryError);
  assert.ok(
    recoveredAnswers?.some(
      (answer) => answer.question_id === questions[0].id && answer.option_id === options[0].id
    ),
    'Saved answers should be recoverable after resuming the attempt.'
  );

  let resolveSubscribed: () => void = () => {};
  let rejectSubscribed: (error: Error) => void = () => {};
  let resolveScoreEvent: () => void = () => {};
  const subscribed = new Promise<void>((resolve, reject) => {
    resolveSubscribed = resolve;
    rejectSubscribed = reject;
  });
  const scoreEvent = new Promise<void>((resolve) => {
    resolveScoreEvent = resolve;
  });

  const channel = supabase
    .channel(`player-journey:${attemptId}`)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'scores',
        filter: `attempt_id=eq.${attemptId}`,
      },
      () => resolveScoreEvent()
    )
    .subscribe((status, error) => {
      if (status === 'SUBSCRIBED') resolveSubscribed();
      if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
        rejectSubscribed(error ?? new Error(`Realtime subscription ${status.toLowerCase()}.`));
      }
    });

  try {
    await withTimeout(subscribed, 10000, 'Timed out subscribing to the scores Realtime channel.');

    const { data: submission, error: submitError } = await supabase.rpc('submit_quiz_attempt', {
      target_attempt_id: attemptId,
    });
    assert.ifError(submitError);
    assert.ok(submission);
    assert.equal(submission.attempt_id, attemptId);
    assert.equal(submission.status, 'submitted');
    assert.equal(submission.is_duplicate, false);

    await withTimeout(scoreEvent, 10000, 'Timed out waiting for the score Realtime event.');

    const { data: repeatedSubmission, error: repeatedSubmitError } = await supabase.rpc(
      'submit_quiz_attempt',
      { target_attempt_id: attemptId }
    );
    assert.ifError(repeatedSubmitError);
    assert.equal(repeatedSubmission?.status, 'submitted');
    assert.equal(repeatedSubmission?.is_duplicate, true);

    const { data: review, error: reviewError } = await supabase.rpc(
      'get_submitted_quiz_review',
      { target_attempt_id: attemptId }
    );
    assert.ifError(reviewError);
    assert.ok(
      (review as Array<{ question_id: string }> | null)?.some(
        (row) => row.question_id === questions[0].id
      ),
      'Submitted attempt review should include the attempted question.'
    );
  } finally {
    await supabase.removeChannel(channel);
  }
});
