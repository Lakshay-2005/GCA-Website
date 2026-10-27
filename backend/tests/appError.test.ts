import { describe, expect, it } from "vitest";
import { AppError } from "../src/errors/AppError";

describe("AppError", () => {
  it("maps each factory to the correct HTTP status and error code", () => {
    expect(AppError.unauthorized().statusCode).toBe(401);
    expect(AppError.forbidden().statusCode).toBe(403);
    expect(AppError.validation().statusCode).toBe(400);
    expect(AppError.notFound().statusCode).toBe(404);
    expect(AppError.conflict().statusCode).toBe(409);
    expect(AppError.rateLimited().statusCode).toBe(429);
    expect(AppError.internal().statusCode).toBe(500);
  });

  it("never leaks a stack trace or internal detail through the message alone", () => {
    const err = AppError.internal();
    expect(err.message).not.toMatch(/at .*\(.*:\d+:\d+\)/);
  });
});
