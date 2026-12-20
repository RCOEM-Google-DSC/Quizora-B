import { NextRequest } from 'next/server';
import { AdminService } from '@/services/admin.service';
import { apiError, apiSuccess, handleApiError } from '@/lib/api-response';
import type { CreateQuizPayload } from '@/types/admin';

export async function GET() {
  try {
    const quizzes = await AdminService.listQuizzes();
    return apiSuccess(quizzes, 200);
  } catch (err: unknown) {
    return handleApiError(err);
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json().catch(() => null)) as CreateQuizPayload | null;
    if (!body) {
      return apiError('Invalid JSON request body.', 400, 'bad_request');
    }

    const created = await AdminService.createQuiz(body);
    return apiSuccess(created, 201);
  } catch (err: unknown) {
    return handleApiError(err);
  }
}
