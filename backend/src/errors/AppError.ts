/**
 * Normalized backend error taxonomy (docs/08 §13, docs/10 §20).
 * Controllers/middleware map these to the standard API error envelope
 * and never leak internal details (stack traces, queries, secrets) to clients.
 */

export type ErrorCode =
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "VALIDATION_ERROR"
  | "NOT_FOUND"
  | "CONFLICT"
  | "RATE_LIMITED"
  | "DEVICE_OFFLINE"
  | "TELEMETRY_UNAVAILABLE"
  | "INTERNAL_ERROR"
  | "SERVICE_UNAVAILABLE";

const STATUS_BY_CODE: Record<ErrorCode, number> = {
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  VALIDATION_ERROR: 400,
  NOT_FOUND: 404,
  CONFLICT: 409,
  RATE_LIMITED: 429,
  DEVICE_OFFLINE: 409,
  TELEMETRY_UNAVAILABLE: 503,
  INTERNAL_ERROR: 500,
  SERVICE_UNAVAILABLE: 503,
};

export class AppError extends Error {
  public readonly code: ErrorCode;
  public readonly statusCode: number;
  public readonly details?: unknown;

  constructor(code: ErrorCode, message: string, details?: unknown) {
    super(message);
    this.name = "AppError";
    this.code = code;
    this.statusCode = STATUS_BY_CODE[code];
    this.details = details;
  }

  static unauthorized(message = "Authentication is required.") {
    return new AppError("UNAUTHORIZED", message);
  }

  static forbidden(message = "You are not authorized to access this resource.") {
    return new AppError("FORBIDDEN", message);
  }

  static validation(message = "The request could not be validated.", details?: unknown) {
    return new AppError("VALIDATION_ERROR", message, details);
  }

  static notFound(message = "The requested resource was not found.") {
    return new AppError("NOT_FOUND", message);
  }

  static conflict(message = "The request conflicts with the current state.") {
    return new AppError("CONFLICT", message);
  }

  static rateLimited(message = "Too many requests. Please try again later.") {
    return new AppError("RATE_LIMITED", message);
  }

  static deviceOffline(message = "The device is currently offline.") {
    return new AppError("DEVICE_OFFLINE", message);
  }

  static telemetryUnavailable(message = "Telemetry is currently unavailable.") {
    return new AppError("TELEMETRY_UNAVAILABLE", message);
  }

  static internal(message = "An unexpected error occurred.") {
    return new AppError("INTERNAL_ERROR", message);
  }

  static serviceUnavailable(message = "A required service is currently unavailable.") {
    return new AppError("SERVICE_UNAVAILABLE", message);
  }
}
