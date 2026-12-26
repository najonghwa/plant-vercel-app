import { NextResponse, type NextRequest } from "next/server";
import { APP_KEY_COOKIE, appKeyFor } from "@/lib/appKey";

/**
 * 기록을 바꾸는 요청(GET 이 아닌 /api)은 암호를 거친다.
 * 환경변수 APP_PASSWORD 가 없으면 잠그지 않는다(설정 전에는 지금처럼 열려 있음).
 * 기기(ESP32)가 쓰는 경로는 자기 토큰(DEVICE_API_TOKEN)으로 따로 지킨다.
 */
const DEVICE_PATHS = ["/api/sensor-readings", "/api/pump-test", "/api/rucola-auto-setup"];

export async function middleware(request: NextRequest) {
  const password = process.env.APP_PASSWORD;
  if (!password) return NextResponse.next();

  const { pathname } = request.nextUrl;
  const method = request.method;
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") return NextResponse.next();
  if (pathname === "/api/login") return NextResponse.next();
  if (DEVICE_PATHS.some((path) => pathname.startsWith(path))) return NextResponse.next();
  if (pathname.startsWith("/api/pump-commands") && method === "PATCH") return NextResponse.next();

  // 브라우저는 쿠키, PC 도구(tools/advice/push.mjs)는 머리글로 낸다.
  if (request.headers.get("x-app-key") === password) return NextResponse.next();
  if (request.cookies.get(APP_KEY_COOKIE)?.value === (await appKeyFor(password))) return NextResponse.next();

  return NextResponse.json({ error: "암호 필요", needKey: true }, { status: 401 });
}

export const config = { matcher: "/api/:path*" };
