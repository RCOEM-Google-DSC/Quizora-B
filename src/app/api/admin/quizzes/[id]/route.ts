import { NextRequest } from 'next/server';
import { AdminService } from '@/services/admin.service';
import { apiError, apiSuccess, handleApiError } from '@/lib/api-response';
import type { UpdateQuizPayload } from '@/types/admin';

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    if (!id) {
      return apiError('Quiz ID is required.', 400, 'bad_request');
    }
    const detail = await AdminService.getQuizDetail(id);
    return apiSuccess(detail, 200);
  } catch (err: unknown) {
    return handleApiError(err);
  }
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    if (!id) {
      return apiError('Quiz ID is required.', 400, 'bad_request');
    }

    const body = (await request.json().catch(() => null)) as UpdateQuizPayload | null;
    if (!body) {
      return apiError('Invalid JSON request body.', 400, 'bad_request');
    }

    const updated = await AdminService.updateQuiz(id, body);
    return apiSuccess(updated, 200);
  } catch (err: unknown) {
    return handleApiError(err);
  }
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    if (!id) {
      return apiError('Quiz ID is required.', 400, 'bad_request');
    }

    const result = await AdminService.deleteQuiz(id);
    return apiSuccess(result, 200);
  } catch (err: unknown) {
    return handleApiError(err);
  }
}
