/**
 * 돌봄 — 분갈이·비료처럼 자주 남기는 일.
 *
 * 따로 칸을 두지 않고 **메모가 돌봄 낱말로 시작하면 그 돌봄**으로 본다.
 * 규칙이 하나라서, 단추로 남긴 기록("분갈이")과 손으로 쓴 옛 기록("분갈이함")이
 * 같은 것으로 잡히고, 화면에 보이는 글이 곧 저장된 값이다.
 */

import { memo } from "react";
import type { JSX } from "react";

export const CARE_KINDS = ["분갈이", "비료", "가지치기", "수확", "새순", "꽃", "병충해"] as const;
export type CareKind = (typeof CARE_KINDS)[number];

/** 그림만 있는 것까지. 물주기는 급수 기록이라 돌봄 낱말은 아니지만 그림은 같이 둔다. */
export type CareArtKind = CareKind | "물주기";

/** 메모가 가리키는 돌봄. 없으면 null. */
export function careOf(note: string | null | undefined): CareKind | null {
  const text = (note ?? "").trimStart();
  return CARE_KINDS.find((kind) => text.startsWith(kind)) ?? null;
}

/** 낱말 뒤에 붙는 구분 글자. "분갈이 · 큰 화분" 의 가운데 부분. */
const SEPARATOR = /^[\s·,:;\-—]+/;

/**
 * 메모 맨 앞의 돌봄 낱말을 바꾼다. null이면 뺀다.
 * "분갈이함"처럼 낱말이 뒷말과 붙어 있으면 사용자가 쓴 문장이므로 건드리지 않고 앞에 덧붙인다.
 */
export function withCare(note: string, kind: CareKind | null): string {
  const text = note.trim();
  const current = careOf(text);
  let rest = text;
  if (current) {
    const after = text.slice(current.length);
    if (after === "" || SEPARATOR.test(after)) rest = after.replace(SEPARATOR, "");
    else if (kind === null || kind === current) return text;
  }
  if (!kind) return rest;
  return rest ? `${kind} · ${rest}` : kind;
}

/* 색은 식물 삽화(lib/plantArt.tsx)와 같은 변수. 굵은 외곽선 + 납작한 색. */
const LEAF = "var(--toon-leaf)";
const PALE = "var(--toon-leaf-pale)";
const SILVER = "var(--toon-silver)";
const CREAM = "var(--toon-cream)";
const ORANGE = "var(--toon-orange)";
const RED = "var(--toon-red)";
const BLUE = "var(--toon-blue)";
const PINK = "var(--toon-pink)";
const POT = "var(--toon-pot)";
const POT_DEEP = "var(--toon-pot-deep)";

const ART: Record<CareArtKind, () => JSX.Element> = {
  /* 물뿌리개 */
  물주기: () => (
    <>
      <path fill={BLUE} d="M19 21 H37 L35.4 38 Q35.2 40.5 32.7 40.5 H23.3 Q20.8 40.5 20.6 38 Z" />
      <path fill={BLUE} d="M19.9 31 L9.5 18.5 L12.5 16 L19.4 24.5 Z" />
      <path fill={SILVER} d="M6.5 17.5 L11.5 12.5 L14.5 15.5 L9.5 20.5 Z" />
      <path d="M36.6 25 C44 25 43.5 36 35.6 35.5" />
      <path fill={BLUE} strokeWidth="1.6" d="M5.5 25.5 q-1.8 2.8 0 3.9 q1.8 -1.1 0 -3.9Z" />
      <path fill={BLUE} strokeWidth="1.6" d="M11 30 q-1.8 2.8 0 3.9 q1.8 -1.1 0 -3.9Z" />
    </>
  ),
  /* 화분과 모종삽 */
  분갈이: () => (
    <>
      <path d="M22 22 V13" />
      <path fill={LEAF} d="M22 16 C17.5 16 14.5 13 14.5 8.5 C19 8.5 22 11.5 22 16Z" />
      <path fill={PALE} d="M22 14 C22 10 24.8 7 29.3 7 C29.3 11.2 26.5 14 22 14Z" />
      <path fill={POT} d="M13 26 H31 L29.4 39 Q29.1 41.5 26.6 41.5 H17.4 Q14.9 41.5 14.6 39 Z" />
      <path
        fill={POT_DEEP}
        d="M11 21 H33 Q34.5 21 34.5 22.5 V25 Q34.5 26.5 33 26.5 H11 Q9.5 26.5 9.5 25 V22.5 Q9.5 21 11 21Z"
      />
      <path fill={ORANGE} d="M41.4 7.5 L44.2 8.7 L42 15.2 L39.2 14 Z" />
      <path fill={SILVER} d="M37.6 14.2 L43.2 16.6 Q43.4 24 39 30.5 Q36 23 37.6 14.2Z" />
    </>
  ),
  /* 잎 무늬가 찍힌 자루 */
  비료: () => (
    <>
      <path fill={CREAM} d="M15 14 L13.4 8.2 Q24 11 34.6 8.2 L33 14 Q24 16.5 15 14Z" />
      <path fill={CREAM} d="M15 14 Q24 16.5 33 14 L36 37 Q36.4 41 32.4 41 H15.6 Q11.6 41 12 37 Z" />
      <path d="M24 33 V36.5" />
      <path fill={LEAF} d="M24 33 C24 27 20.5 24 16.5 24 C16.5 29 19.5 33 24 33Z" />
      <path fill={PALE} d="M24 33 C24 27 27.5 24 31.5 24 C31.5 29 28.5 33 24 33Z" />
    </>
  ),
  /* 전지가위 */
  가지치기: () => (
    <>
      <path fill={SILVER} d="M22.5 24 L15 7.5 Q20.5 9 26.5 21.5 Z" />
      <path fill={SILVER} d="M25.5 24 L33 7.5 Q27.5 9 21.5 21.5 Z" />
      <path fill={RED} d="M21.6 23.6 L26 26 L19.6 41 Q18.4 43.4 16 42.4 Q13.8 41.4 14.6 39 Z" />
      <path fill={RED} d="M26.4 23.6 L22 26 L28.4 41 Q29.6 43.4 32 42.4 Q34.2 41.4 33.4 39 Z" />
      <circle cx="24" cy="24.4" r="1.3" fill="currentColor" />
    </>
  ),
  /* 거둔 것이 담긴 바구니 */
  수확: () => (
    <>
      <path d="M13 25 C13 7 35 7 35 25" />
      <circle cx="29.5" cy="21" r="5" fill={RED} />
      <path fill={LEAF} d="M20 25 C15 22 14.5 16.5 17.5 13 C21.5 15.5 23 20.5 20 25Z" />
      <path fill={PALE} d="M22 25 C20.5 19.5 23 15 27 13.5 C28.5 18 26.5 22.5 22 25Z" />
      <path fill={CREAM} d="M9.5 25 H38.5 L35.6 38 Q35 41 32 41 H16 Q13 41 12.4 38 Z" />
      <path strokeWidth="1.5" opacity=".5" d="M11.5 30.5 H36.5 M12.8 35.5 H35.2" />
    </>
  ),
  /* 흙에서 올라온 떡잎 */
  새순: () => (
    <>
      <path d="M24 36 V19" />
      <path fill={LEAF} d="M24 23 C16.5 23 11 18.5 11 11 C18.5 11 24 15.5 24 23Z" />
      <path fill={PALE} d="M24 20 C24 13.5 28.5 9 36 9 C36 15.5 31.5 20 24 20Z" />
      <path fill={POT_DEEP} d="M8 40.5 Q24 28 40 40.5 Z" />
    </>
  ),
  /* 꽃 한 송이 */
  꽃: () => (
    <>
      <path d="M24 27 V42" />
      <path fill={LEAF} d="M24 37 C28.5 37 32.5 34.5 33.5 30 C28.5 30 25 32.5 24 37Z" />
      <circle cx="24" cy="10.4" r="5.2" fill={PINK} />
      <circle cx="30.3" cy="15" r="5.2" fill={PINK} />
      <circle cx="27.9" cy="22.3" r="5.2" fill={PINK} />
      <circle cx="20.1" cy="22.3" r="5.2" fill={PINK} />
      <circle cx="17.7" cy="15" r="5.2" fill={PINK} />
      <circle cx="24" cy="17" r="3.6" fill={ORANGE} />
    </>
  ),
  /* 잎 위의 벌레 */
  병충해: () => (
    <>
      <path fill={LEAF} d="M5 37 C8 26 20 20 43 24 C39 36 23 43 5 37Z" />
      <path strokeWidth="1.5" opacity=".5" d="M8 36 C18 31 28 28 40 25.5" />
      <path strokeWidth="1.8" d="M16.5 17 L13.5 13.5 M16 20.5 L12.5 22" />
      <circle cx="18.5" cy="19" r="3.4" fill="currentColor" />
      <ellipse cx="27" cy="18" rx="8.5" ry="7.5" fill={RED} />
      <path strokeWidth="1.6" d="M19 18 H35.5" />
      <circle cx="25" cy="14.6" r="1.3" fill="currentColor" stroke="none" />
      <circle cx="30.4" cy="14.6" r="1.3" fill="currentColor" stroke="none" />
      <circle cx="25" cy="21.4" r="1.3" fill="currentColor" stroke="none" />
      <circle cx="30.4" cy="21.4" r="1.3" fill="currentColor" stroke="none" />
    </>
  ),
};

/** 돌봄 그림. 옆에 늘 낱말이 글자로 있으므로 aria-hidden. 크기는 CSS(width)로 정한다. */
export const CareArt = memo(function CareArt({ kind, className }: { kind: CareArtKind; className?: string }) {
  const Draw = ART[kind];
  return (
    <svg
      className={`care-art${className ? ` ${className}` : ""}`}
      viewBox="0 0 48 48"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <Draw />
    </svg>
  );
});
