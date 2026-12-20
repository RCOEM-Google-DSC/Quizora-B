import { AdminService } from '@/services/admin.service';
import { apiSuccess, handleApiError } from '@/lib/api-response';

export async function GET() {
  try {
    const context = await AdminService.getMe();
    return apiSuccess(context, 200);
  } catch (err: unknown) {
    return handleApiError(err);
  }
}
