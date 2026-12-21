import { NextRequest } from 'next/server';
import { AdminService } from '@/services/admin.service';
import { apiError, apiSuccess, handleApiError } from '@/lib/api-response';

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    if (!id) {
      return apiError('Quiz ID is required.', 400, 'bad_request');
    }

    const body = (await request.json().catch(() => ({}))) as { publish?: boolean } | null;
    const publish = body?.publish ?? true;

    const updated = await AdminService.setPublishState(id, publish);
    return apiSuccess(updated, 200);
  } catch (err: unknown) {
    return handleApiError(err);
  }
}
