// 식물 조언 — 읽어 오기.
// 배포 사이트의 기록을 받아 식물마다 Claude가 읽을 자료(마크다운 + 사진)를 만든다.
// 조언은 사이트가 만들지 않는다. 이 자료를 Claude(구독)가 읽고 pending.json을 채운 뒤
// push.mjs로 넣는다. 순서는 ~/.claude/skills/plant-advice/SKILL.md.
//
// 사용: node tools/advice/pull.mjs [--base URL] [--out 폴더] [--all] [--plant 이름]
//   --all    새 자료가 없는 식물도 전부
//   --plant  그 식물 하나만(새 자료 여부와 상관없이)

import { mkdir, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { plannedInterval, wateringGaps } from "../../lib/wateringInterval.ts";

const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const BASE = opt("--base", "https://plant-vercel-app.vercel.app").replace(/\/$/, "");
const ALL = args.includes("--all");
const ONLY = opt("--plant", "");
const runAt = new Date();
const stamp = runAt.toISOString().slice(0, 16).replace(/[-:T]/g, "");
const OUT = opt("--out", path.join(os.tmpdir(), "plant-advice", stamp));

const DAY = 86400000;
const SENSOR_DAYS = 30;
const STALE_SENSOR_DAYS = 3;
const MAX_PHOTOS = 4;

async function get(pathname) {
  const res = await fetch(BASE + pathname, { headers: { "user-agent": "plant-advice-pull" } });
  if (!res.ok) throw new Error(`${pathname} → ${res.status}`);
  return res.json();
}

async function download(pathname, file) {
  const res = await fetch(BASE + pathname, { headers: { "user-agent": "plant-advice-pull" } });
  if (!res.ok) throw new Error(`${pathname} → ${res.status}`);
  await writeFile(file, Buffer.from(await res.arrayBuffer()));
}

/** 서버 시각(UTC ISO)을 한국 시각 "2026-11-28 14:05"로. */
const kst = (iso) => {
  const d = new Date(new Date(iso).getTime() + 9 * 3600000);
  return d.toISOString().slice(0, 16).replace("T", " ");
};
const daysBetween = (a, b) => Math.round((new Date(`${a}T00:00:00Z`) - new Date(`${b}T00:00:00Z`)) / DAY);
const todayKst = kst(runAt.toISOString()).slice(0, 10);
const cell = (text) => String(text ?? "").replace(/\|/g, "/").replace(/\s*\n\s*/g, " ").trim() || "—";
// 예전 급수 기록에 자동으로 붙던 출처 잡문. 화면도 거른다(page.tsx logNote).
const logMemo = (memo) => (/^대시보드 물주기/.test(String(memo ?? "").trim()) ? "" : memo);
const slug = (name) => name.replace(/[\\/:*?"<>|\s]+/g, "_");

const [{ plants }, { logs }, { daily }, { readings }, { memos }, { advice }, common, weather] = await Promise.all([
  get("/api/plants"),
  get("/api/watering-logs"),
  get(`/api/sensor-readings?days=${SENSOR_DAYS}`),
  get("/api/sensor-readings"),
  get("/api/day-memos"),
  get("/api/plant-advice"),
  get("/api/plant-photos?plant_id=none"),
  get("/api/weather").catch(() => ({ temps: null })),
]);

const lastSensorAt = {};
for (const r of readings) {
  if (!lastSensorAt[r.location] || r.recorded_at > lastSensorAt[r.location]) lastSensorAt[r.location] = r.recorded_at;
}

const recentCutoff = new Date(runAt.getTime() - 30 * DAY);
const commonRecent = common.photos.filter((p) => new Date(`${p.captured_at}T00:00:00Z`) >= recentCutoff);
const memosRecent = memos.filter((m) => new Date(`${m.entry_date}T00:00:00Z`) >= recentCutoff);

await mkdir(OUT, { recursive: true });
const pending = [];
const index = [];

for (const plant of plants) {
  if (ONLY && plant.name !== ONLY) continue;
  if (plant.retired_at) continue; // 정리한 식물은 조언하지 않는다

  const history = advice.filter((a) => a.plant_id === plant.id); // 최신부터
  const last = history[0] ?? null;
  const since = last ? new Date(last.data_until) : null;
  const isNew = (iso) => !since || new Date(iso) > since;

  const plantLogs = logs
    .filter((l) => l.plant_id === plant.id)
    .sort((a, b) => a.watered_at.localeCompare(b.watered_at)); // 오래된 것부터
  const { photos: records } = await get(`/api/plant-photos?plant_id=${plant.id}`); // 최신부터

  const newLogs = plantLogs.filter((l) => isNew(l.created_at));
  const newRecords = records.filter((r) => isNew(r.created_at));
  const needed = ALL || ONLY || !last || newLogs.length > 0 || newRecords.length > 0;
  if (!needed) continue;

  const dir = path.join(OUT, slug(plant.name));
  await mkdir(dir, { recursive: true });

  // 사진: 새로 들어온 것 먼저, 없으면 가장 최근 것 하나 — 지금 모습을 보라고.
  const withImage = records.filter((r) => r.has_image && r.thumb_url);
  const pick = (newRecords.some((r) => r.has_image) ? withImage.filter((r) => isNew(r.created_at)) : withImage)
    .slice(0, MAX_PHOTOS);
  const photoFiles = [];
  for (const r of pick) {
    const file = path.join(dir, `${r.captured_at}_${r.id.slice(0, 8)}.jpg`);
    await download(r.thumb_url, file);
    photoFiles.push({ file, record: r });
  }

  // 급수 간격
  const gaps = plantLogs.slice(1).map((l, i) => ({ ...l, gap: daysBetween(l.watered_at, plantLogs[i].watered_at) }));
  const avg = (xs) => (xs.length ? (xs.reduce((s, x) => s + x, 0) / xs.length).toFixed(1) : "—");
  const byMonth = {};
  for (const g of gaps) (byMonth[g.watered_at.slice(0, 7)] ??= []).push(g.gap);
  const first = plantLogs[0]?.watered_at;

  const sensorLast = lastSensorAt[plant.location];
  const sensorAge = sensorLast ? Math.floor((runAt - new Date(sensorLast)) / DAY) : null;
  const sensorRows = daily.filter((d) => d.location === plant.location);

  const L = [];
  L.push(`# ${plant.name}`);
  L.push("");
  L.push(`- plant_id: ${plant.id}`);
  const spotName = plant.location === "베란다" ? "창가" : "실내";
  L.push(`- 분류 ${cell(plant.category)} · 자리 ${spotName}${plant.location_since ? `(${plant.location_since}부터)` : ""} · 물 선호 ${cell(plant.water_level)} · 빛 선호 ${cell(plant.sunlight)}`);
  if (plant.memo) L.push(`- 메모: ${cell(plant.memo)}`);
  if (plant.care_note || plant.environment_recommendation) {
    L.push(`- 관리 메모: ${cell(plant.care_note)} / 권장 환경: ${cell(plant.environment_recommendation)}`);
  }
  if (plant.automation_enabled) {
    L.push(`- 자동급수 켜짐: 토양수분 ${plant.moisture_min_pct}% 아래면 ${plant.watering_seconds}초, 최소 ${plant.cooldown_hours}시간 간격, 하루 최대 ${plant.max_runs_per_day}번`);
  }
  L.push(`- 오늘 ${todayKst} · 첫 급수 ${first ?? "—"}${first ? ` (${daysBetween(todayKst, first) + 1}일째)` : ""}`);
  L.push("");

  L.push("## 이번에 새로 들어온 것");
  L.push(last ? `지난 조언(${kst(last.created_at)}) 이후 — 급수 ${newLogs.length}회, 기록 ${newRecords.length}건` : "첫 조언(지난 조언 없음)");
  L.push("");

  L.push(`## 급수 (총 ${plantLogs.length}회)`);
  L.push(`평균 간격 — 전체 ${avg(gaps.map((g) => g.gap))}일 · 최근 5회 ${avg(gaps.slice(-5).map((g) => g.gap))}일 · 마지막 급수 ${plantLogs.at(-1)?.watered_at ?? "—"}`);
  // 사이트 관리판과 같은 식(lib/wateringInterval.ts). 조언이 이와 다르게 권하려면 근거를 댄다.
  const lastDate = plantLogs.at(-1)?.watered_at;
  if (lastDate) {
    const plan = plannedInterval({
      gaps: wateringGaps(plantLogs.map((l) => l.watered_at).filter((d) => d <= todayKst)),
      spot: plant.location === "베란다" ? "window" : "indoor",
      since: plant.location_since ?? null,
      lastWatered: lastDate,
      temps: weather.temps,
      fallback: 7,
    });
    const days = Math.max(2, Math.min(60, Math.round(plan.days)));
    const next = new Date(new Date(`${lastDate}T00:00:00Z`).getTime() + days * DAY).toISOString().slice(0, 10);
    L.push(`사이트 계산 — 간격 ${days}일(${plan.basis}) → 다음 ${next}, 오늘은 마지막 급수 뒤 ${daysBetween(todayKst, lastDate)}일째`);
  }
  const months = Object.keys(byMonth).sort().slice(-12);
  if (months.length) L.push(`월별 평균 간격 — ${months.map((m) => `${m.slice(2)} ${avg(byMonth[m])}일(${byMonth[m].length})`).join(" · ")}`);
  L.push("");
  L.push("| 날짜 | 간격(일) | 방식 | 메모 | 새 |");
  L.push("|---|---|---|---|---|");
  for (const g of gaps.slice(-20).reverse()) {
    L.push(`| ${g.watered_at} | ${g.gap} | ${g.source === "automation" ? "자동" : "수동"} | ${cell(logMemo(g.memo))} | ${isNew(g.created_at) ? "●" : ""} |`);
  }
  L.push("");

  L.push(`## 기록 (총 ${records.length}건, 최신부터)`);
  L.push("| 날짜 | 사진 | 메모 | 새 |");
  L.push("|---|---|---|---|");
  for (const r of records.slice(0, 40)) {
    L.push(`| ${r.captured_at} | ${r.has_image ? "있음" : ""} | ${cell(r.note)} | ${isNew(r.created_at) ? "●" : ""} |`);
  }
  L.push("");

  L.push("## 사진 (Read로 볼 것)");
  if (photoFiles.length) for (const p of photoFiles) L.push(`- ${p.file} — ${p.record.captured_at} ${cell(p.record.note)}`);
  else L.push("- 없음");
  L.push("");

  L.push(`## 환경 — 이 식물 자리의 센서, 최근 ${SENSOR_DAYS}일`);
  if (!sensorLast) L.push("센서 기록 없음.");
  else {
    L.push(`마지막 수신 ${kst(sensorLast)}${sensorAge >= STALE_SENSOR_DAYS ? ` — ${sensorAge}일째 끊김, 지금 환경으로 쓰지 말 것` : ""}`);
    if (sensorRows.length) {
      L.push("");
      L.push("| 날짜 | 최저~최고(°C) | 습도 평균(%) | 빛 최대(lux) | 토양 평균(%) |");
      L.push("|---|---|---|---|---|");
      for (const d of sensorRows) {
        L.push(`| ${d.day} | ${d.temp_min}~${d.temp_max} | ${d.humidity_avg} | ${d.lux_max} | ${d.soil_avg ?? "—"} |`);
      }
    }
  }
  L.push("");

  L.push("## 공통 기록·하루 메모 (최근 30일, 집 전체)");
  const commonLines = [
    ...commonRecent.map((p) => `- ${p.captured_at} 기록: ${cell(p.note)}${p.has_image ? " (사진)" : ""}`),
    ...memosRecent.map((m) => `- ${m.entry_date} 메모: ${cell(m.content)}`),
  ].sort().reverse();
  L.push(...(commonLines.length ? commonLines : ["- 없음"]));
  L.push("");

  L.push("## 지난 조언 (최신부터, 평가: 맞음/틀림/—)");
  if (!history.length) L.push("- 없음");
  for (const a of history.slice(0, 6)) {
    const mark = a.feedback === "good" ? "맞음" : a.feedback === "bad" ? "틀림" : "—";
    L.push(`- ${kst(a.created_at).slice(0, 10)} [${mark}] ${a.advice.replace(/\n+/g, " / ")}`);
  }
  L.push("");

  L.push("## 지금 노트 (이어서 고칠 것)");
  L.push(last?.notes ? last.notes : "(없음 — 처음 쓴다)");
  L.push("");

  const file = path.join(dir, "context.md");
  await writeFile(file, L.join("\n"), "utf8");
  pending.push({ plant_id: plant.id, name: plant.name, data_until: runAt.toISOString(), advice: "", notes: "" });
  index.push(`- ${plant.name} — ${file}${last ? "" : " (첫 조언)"} · 새 급수 ${newLogs.length} · 새 기록 ${newRecords.length} · 사진 ${photoFiles.length}`);
}

const pendingFile = path.join(OUT, "pending.json");
await writeFile(pendingFile, JSON.stringify(pending, null, 2), "utf8");
console.log(`사이트 ${BASE}`);
console.log(`조언할 식물 ${pending.length} / 키우는 식물 ${plants.filter((p) => !p.retired_at).length}`);
console.log(index.join("\n"));
console.log(`채울 파일 ${pendingFile}`);
