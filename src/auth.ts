import { createHmac, createHash, timingSafeEqual } from "node:crypto";
import type { Request, Response, NextFunction } from "express";

const cookieName = "anika_admin_session";
const sessionSeconds = 8 * 60 * 60;

function signature(value: string, secret: string): string {
  return createHmac("sha256", secret).update(value).digest("base64url");
}

export function safeEqual(left: string, right: string): boolean {
  const leftHash = createHash("sha256").update(left).digest();
  const rightHash = createHash("sha256").update(right).digest();
  return timingSafeEqual(leftHash, rightHash);
}

export function createSessionToken(email: string, secret: string, now = Date.now()): string {
  const payload = Buffer.from(JSON.stringify({ email, exp: Math.floor(now / 1000) + sessionSeconds })).toString("base64url");
  return `${payload}.${signature(payload, secret)}`;
}

export function verifySessionToken(token: string | undefined, secret: string, now = Date.now()): string | undefined {
  if (!token) return undefined;
  const [payload, providedSignature, extra] = token.split(".");
  if (!payload || !providedSignature || extra) return undefined;
  if (!safeEqual(providedSignature, signature(payload, secret))) return undefined;
  try {
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { email?: unknown; exp?: unknown };
    if (typeof parsed.email !== "string" || typeof parsed.exp !== "number" || parsed.exp <= Math.floor(now / 1000)) return undefined;
    return parsed.email;
  } catch {
    return undefined;
  }
}

export function issueSession(res: Response, email: string, secret: string, secure: boolean, sameSite: "lax" | "strict" | "none" = secure ? "none" : "strict"): void {
  res.cookie(cookieName, createSessionToken(email, secret), {
    httpOnly: true,
    secure,
    sameSite,
    path: "/",
    maxAge: sessionSeconds * 1000,
  });
}

export function clearSession(res: Response, secure: boolean, sameSite: "lax" | "strict" | "none" = secure ? "none" : "strict"): void {
  res.clearCookie(cookieName, { httpOnly: true, secure, sameSite, path: "/" });
}

export function requireAdmin(secret: string, adminEmail: string) {
  return (req: Request, res: Response, next: NextFunction) => {
    const email = verifySessionToken(req.cookies?.[cookieName], secret);
    if (!email || email.toLowerCase() !== adminEmail.toLowerCase()) {
      res.status(401).json({ error: "Admin session required." });
      return;
    }
    next();
  };
}
