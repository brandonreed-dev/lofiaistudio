import type { ApiResponse } from '@lofiaistudio/shared';
import { getAuthToken } from './authToken';
import { getStudioOrigin } from './studioOrigin';
import { getTransportToken } from './transportToken';
import { studioApiUrl } from './studioUrl';

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly response?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const token = getAuthToken();
  const launchToken = getTransportToken();
  // A multipart body must not carry a Content-Type header of its own: the
  // browser has to set it so the boundary matches the payload it builds.
  const isFormData = typeof FormData !== 'undefined' && init?.body instanceof FormData;
  const response = await fetch(studioApiUrl(getStudioOrigin(), path), {
    ...init,
    headers: {
      ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      // The launcher's transport token, unrelated to the user session above. The
      // app-wide interceptor also adds it (see lib/transportFetch.ts); setting it
      // here keeps `api()` correct on its own, including in tests.
      ...(launchToken ? { 'X-LoFi-Studio-Token': launchToken } : {}),
      ...init?.headers,
    },
  });

  const payload = (await response.json()) as ApiResponse<T>;
  if (!response.ok || !payload.success) {
    throw new ApiError(payload.error ?? `Request failed with ${response.status}`, response.status, payload);
  }
  return payload.data as T;
}
