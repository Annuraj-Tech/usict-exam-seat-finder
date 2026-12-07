import { NextRequest, NextResponse } from "next/server";
import {
  createAdminSessionCookieValue,
  getAdminCookieOptions,
  hashAdminPassword,
  isAdminAuthenticated,
  verifyAdminPassword,
} from "@/lib/auth";
import { setAdminPasswordHash } from "@/lib/storage";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  const authed = await isAdminAuthenticated();
  if (!authed) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: {
    currentPassword?: string;
    newPassword?: string;
    confirmPassword?: string;
  } = {};
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  const currentPassword = (body.currentPassword ?? "").trim();
  const newPassword = (body.newPassword ?? "").trim();
  const confirmPassword = (body.confirmPassword ?? "").trim();

  if (!currentPassword || !newPassword || !confirmPassword) {
    return NextResponse.json(
      { error: "Please fill in all password fields." },
      { status: 400 }
    );
  }

  if (newPassword.length < 6) {
    return NextResponse.json(
      { error: "New password must be at least 6 characters long." },
      { status: 400 }
    );
  }

  if (newPassword !== confirmPassword) {
    return NextResponse.json(
      { error: "New password and confirmation do not match." },
      { status: 400 }
    );
  }

  const check = await verifyAdminPassword(currentPassword);
  if (!check.valid) {
    return NextResponse.json(
      { error: "Current password is incorrect." },
      { status: 401 }
    );
  }

  try {
    const nextHash = hashAdminPassword(newPassword);
    await setAdminPasswordHash(nextHash);
    const nextCookieVal = await createAdminSessionCookieValue(nextHash);

    const res = NextResponse.json({ ok: true });
    if (nextCookieVal) {
      res.cookies.set(getAdminCookieOptions(nextCookieVal));
    }
    return res;
  } catch (err) {
    console.error("Change password error:", err);
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : "Failed to update password.",
      },
      { status: 500 }
    );
  }
}
