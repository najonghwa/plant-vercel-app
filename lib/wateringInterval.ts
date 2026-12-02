/**
 * 다음 급수까지의 간격. 2026-12 급수 기록 분석(4~12월 기록, 동탄 바깥 기온)에서 정한 식이다.
 *
 * - 창가: 20°C 기준 간격 × e^(0.03 × (20 − 앞으로 열흘 바깥 평균기온))
 *   20°C 기준 간격 = 최근 10번 간격을 그 기간 바깥 기온으로 20°C 때 값으로 바꾼 뒤의 중앙값.
 *   0.03 = 계절 따라 주기를 늘려 온 네 화분(유칼립투스·블루베리·고무나무미니1·오렌지자스민)
 *   기록의 평균. 1°C 내려갈 때마다 간격 3%, 10°C면 1.35배.
 * - 실내: 자리 옮긴 날 뒤 간격이 3번 이상이면 그 중앙값, 아니면 최근 6번 중앙값.
 *   난방으로 기온이 고르고 실내 센서도 없어 바깥 기온을 넣지 않는다.
 * - 하루 만에 다시 준 기록(간격 1일 이하)은 두 번 누른 것일 때가 많아 뺀다.
 * - 간격이 하나도 없을 때만 물 선호도 기본값. 한 번이라도 있으면 그 화분 값이 일반값보다 낫다(선인장 31일 vs 기본 7일).
 *
 * 화면(app/page.tsx)과 분석 스크립트가 같은 값을 내야 해서 날짜만 다루는 순수 함수로 둔다.
 */

export const TEMP_SLOPE = 0.03;
export const REF_TEMP = 20;
export const AHEAD_DAYS = 10;
const RECENT_WINDOW = 10;
const RECENT_GAPS = 6;
const MIN_GAPS = 1;
const MIN_GAPS_SINCE_MOVE = 3;

/** 날짜(YYYY-MM-DD) → 그날 바깥 평균기온(°C) */
export type DailyTemps = Record<string, number>;
export type Gap = { start: string; end: string; days: number };
export type Spot = "window" | "indoor";
export type IntervalPlan = { days: number; basis: string };

const DAY_MS = 86400000;
const toUtc = (date: string) => Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10)));
const fromUtc = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const diffDays = (a: string, b: string) => Math.round((toUtc(a) - toUtc(b)) / DAY_MS);

function median(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/** after 다음 날부터 until까지(둘째 날 포함) 받은 날의 평균. 하루도 없으면 null. */
export function meanTemp(temps: DailyTemps, after: string, until: string) {
  let sum = 0;
  let count = 0;
  for (let ms = toUtc(after) + DAY_MS; ms <= toUtc(until); ms += DAY_MS) {
    const value = temps[fromUtc(ms)];
    if (typeof value === "number") {
      sum += value;
      count += 1;
    }
  }
  return count ? sum / count : null;
}

/** 정렬된 급수 날짜에서 간격을 만든다. 같은 날·다음 날 다시 준 것은 뺀다. */
export function wateringGaps(dates: string[]): Gap[] {
  const unique = [...new Set(dates)].sort();
  return unique
    .slice(1)
    .map((end, index) => ({ start: unique[index], end, days: diffDays(end, unique[index]) }))
    .filter((gap) => gap.days >= 2);
}

const fmt = (value: number) => (Number.isInteger(value) ? String(value) : value.toFixed(1));

function recentMedian(gaps: Gap[], label = "최근"): IntervalPlan {
  const recent = gaps.slice(-RECENT_GAPS).map((gap) => gap.days);
  const days = median(recent);
  return { days, basis: `${label} ${recent.length}번 중앙값 ${fmt(days)}일` };
}

export function plannedInterval(options: {
  gaps: Gap[];
  spot: Spot;
  /** 지금 자리로 옮긴 날. 모르면 null. */
  since: string | null;
  lastWatered: string;
  /** 날씨를 아직 못 받았으면 null */
  temps: DailyTemps | null;
  /** 기록이 모자랄 때 쓰는 물 선호도 기본값 */
  fallback: number;
}): IntervalPlan {
  const { gaps, spot, since, lastWatered, temps, fallback } = options;
  if (gaps.length < MIN_GAPS) return { days: fallback, basis: `기록이 적어 기본 ${fallback}일` };

  if (spot === "indoor") {
    const moved = since ? gaps.filter((gap) => gap.start >= since) : [];
    if (moved.length >= MIN_GAPS_SINCE_MOVE) {
      const days = median(moved.map((gap) => gap.days));
      return { days, basis: `옮긴 날(${since!.slice(5)}) 뒤 ${moved.length}번 중앙값 ${fmt(days)}일` };
    }
    return recentMedian(gaps);
  }

  if (!temps) return recentMedian(gaps, "날씨 없이 최근");
  const normalized = gaps
    .map((gap) => ({ gap, temp: meanTemp(temps, gap.start, gap.end) }))
    .filter((item): item is { gap: Gap; temp: number } => item.temp !== null)
    .slice(-RECENT_WINDOW)
    .map(({ gap, temp }) => gap.days * Math.exp(-TEMP_SLOPE * (REF_TEMP - temp)));
  if (normalized.length < MIN_GAPS) return recentMedian(gaps, "날씨 없이 최근");

  const base = median(normalized);
  const ahead = meanTemp(temps, lastWatered, fromUtc(toUtc(lastWatered) + AHEAD_DAYS * DAY_MS));
  if (ahead === null) return { days: base, basis: `20°C 기준 ${base.toFixed(1)}일` };
  const factor = Math.exp(TEMP_SLOPE * (REF_TEMP - ahead));
  return {
    days: base * factor,
    basis: `20°C 기준 ${base.toFixed(1)}일 × ${factor.toFixed(2)} (급수 뒤 열흘 바깥 ${ahead.toFixed(1)}°C)`,
  };
}
