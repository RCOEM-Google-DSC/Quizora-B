import { NextRequest } from 'next/server';
import { createClient } from '@/lib/server';
import { apiSuccess, apiError } from '@/lib/api-response';

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface RawOption {
  id: string;
  question_id: string;
  text: string;
  position: number;
}

interface RawQuestion {
  id: string;
  quiz_id: string;
  text: string;
  position: number;
  question_options?: RawOption[];
}

interface QuizQuestionCount {
  quiz_id: string;
  question_count: number | string;
}

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id: quizId } = await params;

    if (!UUID_PATTERN.test(quizId)) {
      return apiError('Invalid quiz ID', 400, 'INVALID_QUIZ_ID');
    }

    const supabase = await createClient();
    const { data: quiz, error: quizError } = await supabase
      .from('quizzes')
      .select(
        'id, title, description, category, difficulty, instructions, marks_per_question, seconds_per_question, duration_seconds, starts_at, ends_at, is_published'
      )
      .eq('id', quizId)
      .maybeSingle();

    if (quizError) {
      console.error('Failed to load quiz details', quizError);
      return apiError('Unable to load quiz', 500, 'QUIZ_UNAVAILABLE');
    }

    if (!quiz || !quiz.is_published) {
      return apiError('Quiz not found', 404, 'QUIZ_NOT_FOUND');
    }

    const now = new Date();
    const startsAt = new Date(quiz.starts_at);
    const endsAt = new Date(quiz.ends_at);

    let availability: 'live' | 'upcoming' | 'finished' = 'live';
    if (now < startsAt) {
      availability = 'upcoming';
    } else if (now >= endsAt) {
      availability = 'finished';
    }

    const { data: questionCounts, error: countError } = await supabase.rpc(
      'get_published_quiz_question_counts'
    );

    if (countError) {
      console.error('Failed to load published quiz question counts', countError);
      return apiError('Unable to load quiz', 500, 'QUIZ_UNAVAILABLE');
    }

    const countRow = ((questionCounts || []) as QuizQuestionCount[]).find(
      (row) => row.quiz_id === quizId
    );
    if (!countRow) {
      console.error('Published quiz is missing its question count', { quizId });
      return apiError('Unable to load quiz', 500, 'QUIZ_UNAVAILABLE');
    }
    const questionCount = Number(countRow.question_count);
    if (!Number.isSafeInteger(questionCount) || questionCount < 0) {
      console.error('Published quiz question count is invalid', { quizId });
      return apiError('Unable to load quiz', 500, 'QUIZ_UNAVAILABLE');
    }

    let questions: {
      id: string;
      quizId: string;
      text: string;
      position: number;
      options: { id: string; text: string; position: number }[];
    }[] = [];

    if (availability !== 'upcoming') {
      const { data: rawQuestions, error: questionsError } = await supabase
        .from('questions')
        .select('id, quiz_id, text, position, question_options(id, question_id, text, position)')
        .eq('quiz_id', quizId)
        .order('position', { ascending: true });

      if (questionsError) {
        console.error('Failed to load live quiz questions', questionsError);
        return apiError('Unable to load quiz questions', 500, 'QUIZ_QUESTIONS_UNAVAILABLE');
      }

      questions = ((rawQuestions || []) as unknown as RawQuestion[]).map((question) => {
        const options = Array.isArray(question.question_options)
          ? [...question.question_options].sort((a, b) => a.position - b.position)
          : [];

        return {
          id: question.id,
          quizId: question.quiz_id,
          text: question.text,
          position: question.position,
          options: options.map((option) => ({
            id: option.id,
            text: option.text,
            position: option.position,
          })),
        };
      });
    }

    return apiSuccess({
      quiz: {
        id: quiz.id,
        title: quiz.title,
        description: quiz.description,
        category: quiz.category,
        difficulty: quiz.difficulty,
        instructions: quiz.instructions,
        marksPerQuestion: quiz.marks_per_question,
        secondsPerQuestion: quiz.seconds_per_question,
        durationSeconds: quiz.duration_seconds,
        startsAt: quiz.starts_at,
        endsAt: quiz.ends_at,
        isPublished: quiz.is_published,
        availability,
        questionCount,
      },
      questions,
    });
  } catch (err: unknown) {
    console.error('Unexpected error while loading quiz details', err);
    return apiError('Unable to load quiz', 500, 'QUIZ_UNAVAILABLE');
  }
}
