import { NextResponse } from "next/server";
import { queryOne, withTransaction } from "@/lib/db";
import { ensurePlantMetadata } from "@/lib/plantMetadata";

type Params = {
  params: Promise<{ id: string }>;
};

export async function DELETE(_request: Request, { params }: Params) {
  const { id } = await params;

  const plant = await queryOne<{ id: string; name: string }>(
    "select id, name from plants where id = $1",
    [id],
  );
  if (!plant) {
    return NextResponse.json({ error: "식물을 찾을 수 없습니다." }, { status: 404 });
  }

  await withTransaction(async (tx) => {
    // pump_commands의 plant_id는 on delete set null이라, 식물을 지워도 대기 중인
    // 명령은 그대로 남아 기기가 가져가서 실제로 물을 준다. 먼저 취소한다.
    await tx(
      `update pump_commands
       set status = 'cancelled', completed_at = now()
       where plant_id = $1 and status in ('pending', 'running')`,
      [id],
    );

    // 나머지 설정/사진은 FK(on delete cascade)로 함께 정리된다.
    await tx("delete from plants where id = $1", [id]);
  });

  return NextResponse.json({ deleted: plant });
}

const LOCATIONS = ["거실", "베란다"];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** 서울 날짜(YYYY-MM-DD). 서버는 UTC로 돈다. */
function seoulToday() {
  return new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
}

/**
 * 이름·분류·자리를 고친다.
 * 자리(거실=실내, 베란다=창가)를 바꾸면 옮긴 날(location_since)도 같이 남긴다.
 * 날을 따로 주지 않으면 오늘. 실내 급수 간격은 이 날 뒤 기록으로 잡는다.
 *
 * 이름을 고치는 화면은 아직 없다. 지우고 다시 들이면 급수 기록이 끊기므로 이 경로로 고친다.
 *
 * 급수 기록과 펌프 명령은 식물 이름을 글자로 따로 들고 있고 화면도 그 글자로
 * 기록을 묶는다. 이름을 바꾸면 그 글자까지 같이 바꿔야 기록이 따라온다.
 */
export async function PATCH(request: Request, { params }: Params) {
  const { id } = await params;
  const body = await request.json().catch(() => ({}));

  await ensurePlantMetadata();
  const plant = await queryOne<{ id: string; name: string; category: string; location: string; location_since: string | null }>(
    "select id, name, category, location, to_char(location_since, 'YYYY-MM-DD') as location_since from plants where id = $1",
    [id],
  );
  if (!plant) {
    return NextResponse.json({ error: "식물을 찾을 수 없습니다." }, { status: 404 });
  }

  const name = body.name === undefined ? plant.name : String(body.name).trim();
  const category = body.category === undefined ? plant.category : String(body.category).trim();
  if (!name) {
    return NextResponse.json({ error: "식물 이름이 필요합니다." }, { status: 400 });
  }

  const location = body.location === undefined ? plant.location : String(body.location);
  if (!LOCATIONS.includes(location)) {
    return NextResponse.json({ error: "자리는 거실 또는 베란다만 가능합니다." }, { status: 400 });
  }
  let locationSince = plant.location_since;
  if (body.location_since !== undefined) {
    locationSince = body.location_since === null ? null : String(body.location_since);
    if (locationSince !== null && (!DATE_RE.test(locationSince) || locationSince > seoulToday())) {
      return NextResponse.json({ error: "옮긴 날은 오늘이나 지난 날짜여야 합니다." }, { status: 400 });
    }
  } else if (location !== plant.location) {
    locationSince = seoulToday();
  }

  if (name !== plant.name) {
    const taken = await queryOne<{ id: string }>("select id from plants where name = $1 and id <> $2", [name, id]);
    if (taken) {
      return NextResponse.json({ error: `'${name}'은(는) 이미 등록된 식물입니다.` }, { status: 409 });
    }
  }

  await withTransaction(async (tx) => {
    await tx(
      "update plants set name = $2, category = $3, location = $4, location_since = $5::date, updated_at = now() where id = $1",
      [id, name, category, location, locationSince],
    );
    if (name !== plant.name) {
      // 옛날에 들여온 기록은 plant_id 없이 이름만 있는 것도 있어, 이름으로도 맞춘다.
      await tx(
        "update watering_logs set plant_name = $2 where plant_id = $1 or (plant_id is null and plant_name = $3)",
        [id, name, plant.name],
      );
      await tx("update pump_commands set plant_name = $2 where plant_id = $1", [id, name]);
    }
  });

  return NextResponse.json({ plant: { ...plant, name, category, location, location_since: locationSince } });
}
