import crypto from "node:crypto";
import { cookies } from "next/headers";
import { getAdminPasswordHash } from "./storage";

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

export function hashAdminPassword(plainPassword: string): string {
  const saltHex = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(plainPassword, saltHex, 64).toString("hex");
  return `scrypt:${saltHex}:${derived}`;
}

function verifyScryptHash(plainPassword: string, storedHash: string): boolean {
  const parts = storedHash.split(":");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;
  const [, saltHex, keyHex] = parts;
  if (!saltHex || !keyHex) return false;
  try {
    const expected = Buffer.from(keyHex, "hex");
    const actual = crypto.scryptSync(plainPassword, saltHex, expected.length);
    if (actual.length !== expected.length) return false;
    return crypto.timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

async function getSafeDbPasswordHash(): Promise<string | null> {
  try {
    return await getAdminPasswordHash();
  } catch {
    return null;
  }
}

export async function getAuthConfigStatus(): Promise<{
  passwordConfigured: boolean;
  isDevFallback: boolean;
  hasCustomDbPassword: boolean;
}> {
  const dbHash = await getSafeDbPasswordHash();
  if (dbHash) {
    return {
      passwordConfigured: true,
      isDevFallback: false,
      hasCustomDbPassword: true,
    };
  }
  const { password, isDevFallback } = getAdminPasswordConfig();
  return {
    passwordConfigured: password !== null,
    isDevFallback,
    hasCustomDbPassword: false,
  };
}

async function getSessionSigningSecret(): Promise<string | null> {
  const dbHash = await getSafeDbPasswordHash();
  if (dbHash) return dbHash;
  return getAdminPasswordConfig().password;
}

export async function verifyAdminPassword(submitted: string): Promise<{
  valid: boolean;
  passwordConfigured: boolean;
  isDevFallback: boolean;
}> {
  const dbHash = await getSafeDbPasswordHash();
  if (dbHash) {
    return {
      valid: verifyScryptHash(submitted, dbHash),
      passwordConfigured: true,
      isDevFallback: false,
    };
  }

  const { password, isDevFallback } = getAdminPasswordConfig();
  if (!password) {
    return { valid: false, passwordConfigured: false, isDevFallback: false };
  }

  const a = Buffer.from(submitted);
  const b = Buffer.from(password);
  const valid = a.length === b.length && crypto.timingSafeEqual(a, b);
  return { valid, passwordConfigured: true, isDevFallback };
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

export async function createAdminSessionCookieValue(
  overrideSecret?: string
): Promise<string | null> {
  const secret = overrideSecret ?? (await getSessionSigningSecret());
  if (!secret) return null;
  const exp = Date.now() + SESSION_MAX_AGE_SEC * 1000;
  return signToken(exp, secret);
}

export async function isAdminAuthenticated(): Promise<boolean> {
  const secret = await getSessionSigningSecret();
  if (!secret) return false;
  const cookieStore = await cookies();
  const token = cookieStore.get(COOKIE_NAME)?.value;
  if (!token) return false;
  return verifyToken(token, secret);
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
