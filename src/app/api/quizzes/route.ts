import { createClient } from '@/lib/server';
import { apiSuccess, apiError } from '@/lib/api-response';

interface PublishedQuizQuestionCount {
  quiz_id: string;
  question_count: number | string;
}

export async function GET() {
  try {
    const supabase = await createClient();

    const { data: quizzes, error } = await supabase
      .from('quizzes')
      .select('*')
      .eq('is_published', true)
      .order('created_at', { ascending: false });

    if (error) {
      return apiError(error.message, 500);
    }

    const { data: questionCounts, error: questionCountsError } = await supabase.rpc(
      'get_published_quiz_question_counts'
    );

    if (questionCountsError) {
      return apiError('Failed to load quiz question counts', 500);
    }

    const now = new Date();
    const questionCountByQuizId = new Map(
      ((questionCounts || []) as PublishedQuizQuestionCount[]).map((row) => [
        row.quiz_id,
        Number(row.question_count),
      ])
    );

    const formatted = (quizzes || []).map((q) => {
      const startsAt = new Date(q.starts_at);
      const endsAt = new Date(q.ends_at);

      let availability: 'live' | 'upcoming' | 'finished' = 'live';
      if (now < startsAt) {
        availability = 'upcoming';
      } else if (now >= endsAt) {
        availability = 'finished';
      }

      return {
        id: q.id,
        title: q.title,
        description: q.description || '',
        category: q.category || 'General',
        difficulty: q.difficulty,
        marksPerQuestion: q.marks_per_question,
        durationSeconds: q.duration_seconds,
        timeLimit: q.duration_seconds,
        secondsPerQuestion: q.seconds_per_question,
        startsAt: q.starts_at,
        endsAt: q.ends_at,
        isFeatured: q.is_featured,
        availability,
        questionCount: questionCountByQuizId.get(q.id) || 0,
        createdAt: q.created_at,
      };
    });

    return apiSuccess(formatted);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Internal Server Error';
    return apiError(message, 500);
  }
}
