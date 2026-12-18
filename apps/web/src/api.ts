import type { ApiErrorBody } from '@cafe-pos/shared';

/** An error from the server, or 'network' when it could not be reached. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly body: ApiErrorBody | { error: 'network' | 'server_error' },
  ) {
    super(body.error);
  }
}

export async function api<T>(method: 'GET' | 'POST' | 'PATCH', path: string, body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      method,
      headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: 'same-origin',
    });
  } catch {
    throw new ApiError(0, { error: 'network' });
  }
  const data = await response.json().catch(() => ({ error: 'server_error' }));
  if (!response.ok) throw new ApiError(response.status, data);
  return data as T;
}
