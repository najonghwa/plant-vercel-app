import { NextResponse } from "next/server";
import { APP_KEY_COOKIE, appKeyFor } from "@/lib/appKey";

/** 암호가 맞으면 이 브라우저에 1년짜리 쿠키를 심는다. 암호는 환경변수 APP_PASSWORD. */
export async function POST(request: Request) {
  const expected = process.env.APP_PASSWORD;
  if (!expected) return NextResponse.json({ ok: true });

  const body = (await request.json().catch(() => ({}))) as { password?: unknown };
  if (typeof body.password !== "string" || body.password !== expected) {
    // 마구 넣어 보는 것을 늦춘다.
    await new Promise((resolve) => setTimeout(resolve, 800));
    return NextResponse.json({ error: "암호 틀림" }, { status: 401 });
  }

  const response = NextResponse.json({ ok: true });
  response.cookies.set(APP_KEY_COOKIE, await appKeyFor(expected), {
    httpOnly: true,
    secure: true,
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
  });
  return response;
}
