/** 쓰기 암호(APP_PASSWORD)에서 쿠키에 넣을 값을 만든다. 암호 자체는 쿠키에 두지 않는다. */
export const APP_KEY_COOKIE = "sf_key";

export async function appKeyFor(password: string) {
  const bytes = new TextEncoder().encode(`smart-farm:${password}`);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}
