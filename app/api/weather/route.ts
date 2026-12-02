import { NextResponse } from "next/server";

/**
 * 창가 화분의 급수 간격을 바깥 기온으로 늘이고 줄이는 데 쓰는 날씨(lib/wateringInterval.ts).
 * 집이 있는 동네(동탄) 좌표로 Open-Meteo에서 받는다. 키가 필요 없다.
 * - 지난날: 기록 보관 API(닷새쯤 늦게 채워진다), 최근 200일
 * - 최근·앞날: 예보 API(지난 14일 + 앞으로 16일). 보관 API에 없는 날만 채운다.
 * 하루 평균기온만 돌려준다. 여섯 시간마다 새로 받는다.
 */
const PLACE = "동탄";
const LATITUDE = 37.2;
const LONGITUDE = 127.1;
const PAST_DAYS = 200;
const REVALIDATE_SECONDS = 6 * 3600;

type OpenMeteoDaily = { daily?: { time?: string[]; temperature_2m_mean?: (number | null)[] } };

function seoulDate(offsetDays = 0) {
  return new Date(Date.now() + 9 * 3600000 + offsetDays * 86400000).toISOString().slice(0, 10);
}

async function dailyMeans(url: string) {
  const response = await fetch(url, { next: { revalidate: REVALIDATE_SECONDS } });
  if (!response.ok) throw new Error(`날씨 ${response.status}`);
  const data = (await response.json()) as OpenMeteoDaily;
  const out: Record<string, number> = {};
  const times = data.daily?.time ?? [];
  const means = data.daily?.temperature_2m_mean ?? [];
  times.forEach((time, index) => {
    const value = means[index];
    if (typeof value === "number") out[time] = value;
  });
  return out;
}

export async function GET() {
  const common = `latitude=${LATITUDE}&longitude=${LONGITUDE}&daily=temperature_2m_mean&timezone=Asia%2FSeoul`;
  const [archive, forecast] = await Promise.allSettled([
    dailyMeans(
      `https://archive-api.open-meteo.com/v1/archive?${common}&start_date=${seoulDate(-PAST_DAYS)}&end_date=${seoulDate(-6)}`,
    ),
    dailyMeans(`https://api.open-meteo.com/v1/forecast?${common}&past_days=14&forecast_days=16`),
  ]);
  if (archive.status === "rejected" && forecast.status === "rejected") {
    return NextResponse.json({ error: "날씨를 받지 못했습니다." }, { status: 502 });
  }
  const temps = {
    ...(forecast.status === "fulfilled" ? forecast.value : {}),
    ...(archive.status === "fulfilled" ? archive.value : {}),
  };
  return NextResponse.json(
    { place: PLACE, temps },
    { headers: { "cache-control": `public, s-maxage=${REVALIDATE_SECONDS}, stale-while-revalidate=86400` } },
  );
}
