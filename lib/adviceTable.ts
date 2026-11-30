import { query } from "@/lib/db";

/**
 * 식물 조언 표(plant_advice) 준비. 요청마다 DDL을 돌리지 않도록 프로세스당 한 번만 실행한다.
 *
 * 조언은 사이트가 만들지 않는다. 사용자 PC의 Claude가 기록을 읽고 써서 POST로 넣는다
 * (tools/advice). 한 번 돌 때마다 식물당 한 줄이 쌓이고, 가장 최근 줄이 지금 조언이다.
 * notes는 "이 화분에 대해 알게 된 것" — 다음 번 Claude가 이어받아 고쳐 쓴다.
 * feedback은 사용자가 화면에서 누른 맞음/틀림이고, 이것도 다음 번 Claude가 읽는다.
 */
let tableReady: Promise<void> | null = null;

export function ensurePlantAdviceTable() {
  if (!tableReady) {
    tableReady = migratePlantAdvice().catch((error) => {
      tableReady = null;
      throw error;
    });
  }
  return tableReady;
}

async function migratePlantAdvice() {
  await query(
    `create table if not exists plant_advice (
       id uuid primary key default gen_random_uuid(),
       plant_id uuid not null references plants(id) on delete cascade,
       advice text not null,
       notes text not null default '',
       data_until timestamptz not null,
       feedback text check (feedback in ('good', 'bad')),
       feedback_at timestamptz,
       created_at timestamptz not null default now()
     )`,
  );

  await query(
    `create index if not exists plant_advice_plant_created_idx
     on plant_advice (plant_id, created_at desc)`,
  );
}

export const ADVICE_COLUMNS = `
  id,
  plant_id,
  advice,
  notes,
  data_until,
  feedback,
  feedback_at,
  created_at`;

/** 한 줄이 이보다 길면 화면이 무너진다. Claude가 쓴 글이라도 상한은 둔다. */
export const MAX_ADVICE_CHARS = 2000;
export const MAX_NOTES_CHARS = 4000;
