// 식물 조언 — 넣기.
// pull.mjs가 만든 pending.json에 Claude가 advice·notes를 채운 뒤 이걸로 사이트에 넣는다.
// advice가 빈 식물은 건너뛴다(새로 할 말이 없으면 비워 둔다).
//
// 사용: node tools/advice/push.mjs <pending.json> [--base URL]

import { readFile } from "node:fs/promises";

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith("--") && args[args.indexOf(a) - 1] !== "--base");
const i = args.indexOf("--base");
const BASE = (i >= 0 && args[i + 1] ? args[i + 1] : "https://plant-vercel-app.vercel.app").replace(/\/$/, "");

if (!file) {
  console.error("사용: node tools/advice/push.mjs <pending.json> [--base URL]");
  process.exit(1);
}

const rows = JSON.parse(await readFile(file, "utf8"));
const items = rows
  .filter((r) => String(r.advice ?? "").trim())
  .map(({ plant_id, advice, notes, data_until }) => ({ plant_id, advice, notes: notes ?? "", data_until }));
const skipped = rows.filter((r) => !String(r.advice ?? "").trim()).map((r) => r.name);

if (!items.length) {
  console.log("넣을 조언이 없습니다(전부 비어 있음).");
  process.exit(0);
}

const res = await fetch(`${BASE}/api/plant-advice`, {
  method: "POST",
  headers: {
    "content-type": "application/json",
    "user-agent": "plant-advice-push",
    // 사이트에 쓰기 암호가 걸려 있으면 PC 환경변수 PLANT_APP_PASSWORD 로 낸다.
    ...(process.env.PLANT_APP_PASSWORD ? { "x-app-key": process.env.PLANT_APP_PASSWORD } : {}),
  },
  body: JSON.stringify({ items }),
});
const body = await res.json().catch(() => ({}));

if (!res.ok) {
  console.error(`실패 ${res.status}:`, body);
  process.exit(1);
}

const names = new Map(rows.map((r) => [r.plant_id, r.name]));
console.log(`사이트 ${BASE}`);
console.log(`넣음 ${body.advice.length}건: ${body.advice.map((a) => names.get(a.plant_id) ?? a.plant_id).join(", ")}`);
if (skipped.length) console.log(`건너뜀(빈 조언) ${skipped.length}건: ${skipped.join(", ")}`);
