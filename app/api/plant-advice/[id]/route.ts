import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { ADVICE_COLUMNS, ensurePlantAdviceTable } from "@/lib/adviceTable";
import type { PlantAdvice } from "@/lib/types";

type Params = {
  params: Promise<{ id: string }>;
};

/** 맞음/틀림. 같은 것을 다시 누르면 화면이 null을 보내 평가를 지운다. */
export async function PATCH(request: Request, { params }: Params) {
  await ensurePlantAdviceTable();
  const { id } = await params;
  const body: unknown = await request.json().catch(() => null);
  const feedback = body && typeof body === "object" ? (body as { feedback?: unknown }).feedback : undefined;

  if (feedback !== null && feedback !== "good" && feedback !== "bad") {
    return NextResponse.json({ error: "feedback은 good·bad·null 중 하나입니다." }, { status: 400 });
  }

  const rows = await query<PlantAdvice>(
    `update plant_advice
     set feedback = $2, feedback_at = case when $2::text is null then null else now() end
     where id = $1
     returning ${ADVICE_COLUMNS}`,
    [id, feedback],
  );

  if (!rows.length) {
    return NextResponse.json({ error: "조언을 찾을 수 없습니다." }, { status: 404 });
  }

  return NextResponse.json({ advice: rows[0] });
}
