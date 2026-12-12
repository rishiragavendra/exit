import type { ContentfulStatusCode } from 'hono/utils/http-status';

export class ApiError extends Error {
  constructor(
    public readonly status: ContentfulStatusCode,
    public readonly code: string,
    message: string,
    public readonly detail?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export const badRequest = (message: string, detail?: unknown) => new ApiError(400, 'bad_request', message, detail);
export const unauthorized = (message = 'Please verify your phone number again.') => new ApiError(401, 'unauthorized', message);
export const forbidden = (message: string) => new ApiError(403, 'forbidden', message);
export const notFound = (message: string) => new ApiError(404, 'not_found', message);
export const conflict = (message: string) => new ApiError(409, 'conflict', message);
export const tooMany = (message = 'Too many attempts. Please wait a few minutes and try again.') =>
  new ApiError(429, 'rate_limited', message);
export const unavailable = (message: string, detail?: unknown) => new ApiError(503, 'unavailable', message, detail);
