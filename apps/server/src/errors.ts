import type { ApiErrorBody } from '@cafe-pos/shared';

/** Throw this from a route to send a clear error code to the screens. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly body: ApiErrorBody,
  ) {
    super(body.error);
  }
}
