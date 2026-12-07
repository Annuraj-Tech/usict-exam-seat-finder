import crypto from "node:crypto";
import { cookies } from "next/headers";

const COOKIE_NAME = "exam_admin_session";
const SESSION_MAX_AGE_SEC = 60 * 60 * 24 * 7; // 7 days

export function getAdminPasswordConfig(): {
  password: string | null;
  isDevFallback: boolean;
} {
  const envPw = process.env.ADMIN_PASSWORD?.trim();
  if (envPw) {
    return { password: envPw, isDevFallback: false };
  }
  if (process.env.NODE_ENV !== "production" && process.env.VERCEL !== "1") {
    return { password: "admin123", isDevFallback: true };
  }
  return { password: null, isDevFallback: false };
}

function signToken(exp: number, secret: string): string {
  const payload = `admin:${exp}`;
  const sig = crypto.createHmac("sha256", secret).update(payload).digest("hex");
  return `${payload}:${sig}`;
}

function verifyToken(token: string, secret: string): boolean {
  const parts = token.split(":");
  if (parts.length !== 3 || parts[0] !== "admin") return false;
  const exp = Number(parts[1]);
  if (!Number.isFinite(exp) || Date.now() > exp) return false;
  const expected = signToken(exp, secret);
  const a = Buffer.from(token);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function createAdminSessionCookieValue(): string | null {
  const { password } = getAdminPasswordConfig();
  if (!password) return null;
  const exp = Date.now() + SESSION_MAX_AGE_SEC * 1000;
  return signToken(exp, password);
}

export async function isAdminAuthenticated(): Promise<boolean> {
  const { password } = getAdminPasswordConfig();
  if (!password) return false;
  const cookieStore = await cookies();
  const token = cookieStore.get(COOKIE_NAME)?.value;
  if (!token) return false;
  return verifyToken(token, password);
}

export function getAdminCookieOptions(value: string) {
  return {
    name: COOKIE_NAME,
    value,
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_MAX_AGE_SEC,
  };
}

export function getClearAdminCookieOptions() {
  return {
    name: COOKIE_NAME,
    value: "",
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  };
}
