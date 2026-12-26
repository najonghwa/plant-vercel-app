import { query } from "@/lib/db";

// 요청마다 ALTER/CREATE TABLE을 돌리면 식물 목록 조회가 그만큼 느려진다.
// 프로세스당 한 번만 실행되도록 Promise를 재사용하고, 실패하면 다음 요청에서 다시 시도한다.
let metadataReady: Promise<void> | null = null;

export function ensurePlantMetadata() {
  if (!metadataReady) {
    metadataReady = migratePlantMetadata().catch((error) => {
      metadataReady = null;
      throw error;
    });
  }
  return metadataReady;
}

async function migratePlantMetadata() {
  await query("alter table plants add column if not exists difficulty text not null default ''");
  await query("alter table plants add column if not exists environment_recommendation text not null default ''");
  await query("alter table plants add column if not exists care_note text not null default ''");
  // 지금 자리(창가·실내)로 옮긴 날. 실내 급수 간격은 이 날 뒤 기록으로 잡는다(lib/wateringInterval.ts).
  await query("alter table plants add column if not exists location_since date");
  // 정리한 날·까닭. 지우면 급수·사진·조언이 다 사라져서, 죽거나 나눈 식물은 지우지 않고 정리한다.
  await query("alter table plants add column if not exists retired_at date");
  await query("alter table plants add column if not exists retired_note text not null default ''");
  // 방 이름(거실·안방·작업실·테라스). 급수 간격 식은 여전히 location(테라스=베란다, 나머지=거실)으로 가른다.
  await query("alter table plants add column if not exists room text not null default ''");
  await query(
    `create table if not exists plant_sensor_configs (
       plant_id uuid primary key references plants(id) on delete cascade,
       soil_sensor_enabled boolean not null default false,
       soil_sensor_device_id text,
       created_at timestamptz not null default now(),
       updated_at timestamptz not null default now()
     )`,
  );
}
