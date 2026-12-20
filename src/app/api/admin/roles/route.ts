import { NextRequest } from 'next/server';
import { AdminService } from '@/services/admin.service';
import { apiError, apiSuccess, handleApiError } from '@/lib/api-response';
import type { UserRole } from '@/types';

export async function GET() {
  try {
    const users = await AdminService.listUsers();
    return apiSuccess(users, 200);
  } catch (err: unknown) {
    return handleApiError(err);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const body = (await request.json().catch(() => null)) as {
      userId?: string;
      role?: UserRole;
    } | null;

    if (!body?.userId || !body?.role) {
      return apiError('Missing required fields: userId and role.', 400, 'bad_request');
    }

    const updated = await AdminService.updateUserRole(body.userId, body.role);
    return apiSuccess(updated, 200);
  } catch (err: unknown) {
    return handleApiError(err);
  }
}
