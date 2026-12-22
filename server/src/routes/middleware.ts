import type { Request, Response, NextFunction } from "express";
import { bearerFromHeader, verifyToken } from "../lib/auth.js";
import { HttpError } from "../commerce/users.js";
import { ZodError } from "zod";

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      userId?: string;
      email?: string;
    }
  }
}

/** Requires a valid bearer token; sets req.userId. */
export function requireAuth(req: Request, _res: Response, next: NextFunction): void {
  const token = bearerFromHeader(req.headers.authorization);
  const payload = token ? verifyToken(token) : null;
  if (!payload) {
    next(new HttpError(401, "Missing or invalid bearer token"));
    return;
  }
  req.userId = payload.userId;
  req.email = payload.email;
  next();
}

/** Central error handler — translates HttpError and anything else to JSON. */
export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction,
): void {
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.message });
    return;
  }
  if (err instanceof ZodError) {
    res.status(400).json({ error: err.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") });
    return;
  }
  console.error("[error]", err);
  const message = err instanceof Error ? err.message : "Internal server error";
  res.status(500).json({ error: message });
}
