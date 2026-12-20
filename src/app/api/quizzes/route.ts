import { createClient } from '@/lib/server';
import { apiSuccess, apiError } from '@/lib/api-response';

interface QuizQuestionCount {
  quiz_id: string;
  question_count: number | string;
}

export async function GET() {
  try {
    const supabase = await createClient();

    const [quizResult, countResult] = await Promise.all([
      supabase
        .from('quizzes')
        .select(
          'id, title, description, category, difficulty, marks_per_question, duration_seconds, seconds_per_question, starts_at, ends_at, is_featured, created_at'
        )
        .eq('is_published', true)
        .order('created_at', { ascending: false }),
      supabase.rpc('get_published_quiz_question_counts'),
    ]);

    if (quizResult.error) {
      console.error('Failed to load quiz catalog', quizResult.error);
      return apiError('Unable to load quizzes', 500, 'QUIZ_CATALOG_UNAVAILABLE');
    }

    if (countResult.error) {
      console.error('Failed to load published quiz question counts', countResult.error);
      return apiError('Unable to load quizzes', 500, 'QUIZ_CATALOG_UNAVAILABLE');
    }

    const countRows = (countResult.data || []) as QuizQuestionCount[];
    const questionCounts = new Map<string, number>();
    for (const row of countRows) {
      const questionCount = Number(row.question_count);
      if (!Number.isSafeInteger(questionCount) || questionCount < 0) {
        console.error('Published quiz question count is invalid', { quizId: row.quiz_id });
        return apiError('Unable to load quizzes', 500, 'QUIZ_CATALOG_UNAVAILABLE');
      }
      questionCounts.set(row.quiz_id, questionCount);
    }

    const missingCountQuiz = (quizResult.data || []).find(
      (quiz) => !questionCounts.has(quiz.id)
    );
    if (missingCountQuiz) {
      console.error('Published quiz is missing its question count', {
        quizId: missingCountQuiz.id,
      });
      return apiError('Unable to load quizzes', 500, 'QUIZ_CATALOG_UNAVAILABLE');
    }

    const now = new Date();

    const formatted = (quizResult.data || []).map((quiz) => {
      const startsAt = new Date(quiz.starts_at);
      const endsAt = new Date(quiz.ends_at);

      let availability: 'live' | 'upcoming' | 'finished' = 'live';
      if (now < startsAt) {
        availability = 'upcoming';
      } else if (now >= endsAt) {
        availability = 'finished';
      }

      return {
        id: quiz.id,
        title: quiz.title,
        description: quiz.description || '',
        category: quiz.category || 'General',
        difficulty: quiz.difficulty,
        marksPerQuestion: quiz.marks_per_question,
        durationSeconds: quiz.duration_seconds,
        timeLimit: quiz.duration_seconds,
        secondsPerQuestion: quiz.seconds_per_question,
        startsAt: quiz.starts_at,
        endsAt: quiz.ends_at,
        isFeatured: quiz.is_featured,
        availability,
        questionCount: questionCounts.get(quiz.id)!,
        createdAt: quiz.created_at,
      };
    });

    return apiSuccess(formatted);
  } catch (err: unknown) {
    console.error('Unexpected error while loading quiz catalog', err);
    return apiError('Unable to load quizzes', 500, 'QUIZ_CATALOG_UNAVAILABLE');
  }
}
