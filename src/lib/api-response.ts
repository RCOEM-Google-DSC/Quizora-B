import { NextResponse } from 'next/server';
import { ApiError } from '@/lib/api';
import { AdminValidationError } from '@/lib/admin-validation';

export interface ApiResponse<T = unknown> {
  success: boolean;
  data?: T;
  error?: string;
  code?: string;
  details?: unknown;
}

/**
 * Standardized success response helper for Route Handlers
 */
export function apiSuccess<T>(data: T, status = 200, init?: ResponseInit): NextResponse<ApiResponse<T>> {
  return NextResponse.json(
    {
      success: true,
      data,
    },
    {
      status,
      ...init,
    }
  );
}

/**
 * Standardized error response helper for Route Handlers
 */
export function apiError(
  message: string,
  status = 400,
  code?: string,
  details?: unknown
): NextResponse<ApiResponse<never>> {
  return NextResponse.json(
    {
      success: false,
      error: message,
      code,
      details,
    },
    { status }
  );
}

/**
 * Shared error handler converting ApiError or unknown errors to standardized responses.
 */
export function handleApiError(err: unknown): NextResponse<ApiResponse<never>> {
  if (err instanceof ApiError || err instanceof AdminValidationError) {
    return apiError(err.message, err.status, err.code);
  }
  const message = err instanceof Error ? err.message : 'Internal Server Error';
  return apiError(message, 500, 'internal_error');
}
