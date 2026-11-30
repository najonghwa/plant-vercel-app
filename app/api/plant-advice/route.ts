import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import {
  ADVICE_COLUMNS,
  MAX_ADVICE_CHARS,
  MAX_NOTES_CHARS,
  ensurePlantAdviceTable,
} from "@/lib/adviceTable";
import type { PlantAdvice } from "@/lib/types";

/**
 * 식물 조언. 사이트는 보여 주고 맞음/틀림만 받는다. 조언 글은 사용자 PC의 Claude가
 * 기록을 읽고 써서 여기로 넣는다(tools/advice/push.mjs).
 *
 * GET ?plant_id=… 그 식물의 조언, 최신부터(화면용)
 * GET            전체 조언, 최신부터(다음 번 Claude가 지난 노트·평가를 이어받는 용도)
 */
export async function GET(request: Request) {
  await ensurePlantAdviceTable();
  const plantId = new URL(request.url).searchParams.get("plant_id");

  const advice = await query<PlantAdvice>(
    `select ${ADVICE_COLUMNS}
     from plant_advice
     where ($1::uuid is null or plant_id = $1::uuid)
     order by created_at desc
     limit $2`,
    [plantId, plantId ? 30 : 5000],
  );

  return NextResponse.json({ advice });
}

type Item = { plant_id: string; advice: string; notes: string; data_until: string };

/** 한 번 돌린 결과를 식물 여러 개분 한꺼번에 넣는다. 하나라도 틀리면 아무것도 넣지 않는다. */
export async function POST(request: Request) {
  await ensurePlantAdviceTable();
  const body: unknown = await request.json().catch(() => null);
  const rawItems = body && typeof body === "object" && Array.isArray((body as { items?: unknown }).items)
    ? ((body as { items: unknown[] }).items)
    : null;

  if (!rawItems?.length) {
    return NextResponse.json({ error: "items가 비었습니다." }, { status: 400 });
  }

  const items: Item[] = [];
  for (const raw of rawItems) {
    const row = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
    const item = {
      plant_id: String(row.plant_id ?? "").trim(),
      advice: String(row.advice ?? "").trim(),
      notes: String(row.notes ?? "").trim(),
      data_until: String(row.data_until ?? "").trim(),
    };
    if (!item.plant_id || !item.advice || Number.isNaN(Date.parse(item.data_until))) {
      return NextResponse.json(
        { error: "plant_id·advice·data_until(시각)이 필요합니다.", item: row },
        { status: 400 },
      );
    }
    if (item.advice.length > MAX_ADVICE_CHARS || item.notes.length > MAX_NOTES_CHARS) {
      return NextResponse.json({ error: "조언이나 노트가 너무 깁니다.", plant_id: item.plant_id }, { status: 400 });
    }
    items.push(item);
  }

  const known = await query<{ id: string }>(
    "select id from plants where id = any($1::uuid[])",
    [items.map((item) => item.plant_id)],
  );
  const knownIds = new Set(known.map((row) => row.id));
  const unknown = items.filter((item) => !knownIds.has(item.plant_id)).map((item) => item.plant_id);
  if (unknown.length) {
    return NextResponse.json({ error: "없는 식물입니다.", plant_ids: unknown }, { status: 400 });
  }

  const inserted = await query<PlantAdvice>(
    `insert into plant_advice (plant_id, advice, notes, data_until)
     select * from unnest($1::uuid[], $2::text[], $3::text[], $4::timestamptz[])
     returning ${ADVICE_COLUMNS}`,
    [
      items.map((item) => item.plant_id),
      items.map((item) => item.advice),
      items.map((item) => item.notes),
      items.map((item) => item.data_until),
    ],
  );

  return NextResponse.json({ advice: inserted }, { status: 201 });
}
