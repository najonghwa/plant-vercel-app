export type Plant = {
  id: string;
  name: string;
  category: string;
  location: "거실" | "베란다";
  /** 방 이름(거실·안방·작업실·테라스). 비어 있으면 location 으로 어림한다. */
  room?: string;
  /** 지금 자리로 옮긴 날(YYYY-MM-DD). 모르면 null. */
  location_since?: string | null;
  /** 정리한 날(YYYY-MM-DD). 있으면 관리판·급수에서 빠지고 기록은 남는다. */
  retired_at?: string | null;
  /** 정리한 까닭(죽음·나눔·기타). */
  retired_note?: string;
  water_level: string;
  sunlight: string;
  memo: string;
  difficulty?: string;
  environment_recommendation?: string;
  care_note?: string;
  soil_sensor_enabled?: boolean;
  soil_sensor_device_id?: string | null;
  automation_enabled?: boolean;
  pump_device_id?: string | null;
  moisture_min_pct?: number | null;
  watering_seconds?: number | null;
  cooldown_hours?: number | null;
  max_runs_per_day?: number | null;
  created_at?: string;
  updated_at?: string;
};

export type WateringLog = {
  id: string;
  plant_id: string | null;
  plant_name: string;
  watered_at: string;
  memo: string;
  source: "manual" | "automation" | "import";
  created_at?: string;
};

export type SensorReading = {
  id: string;
  location: "거실" | "베란다";
  device_id: string;
  temperature_c: number;
  humidity_pct: number;
  light_lux: number;
  /** null은 "토양센서 없음/측정 안 함". 0은 "완전히 말랐음"이라 의미가 다르다. */
  soil_moisture_pct: number | null;
  recorded_at: string;
};

export type PumpCommand = {
  id: string;
  plant_id: string | null;
  plant_name: string;
  location: "거실" | "베란다";
  pump_device_id: string;
  watering_seconds: number;
  reason: string;
  status: "pending" | "running" | "completed" | "cancelled" | "failed";
  requested_at: string;
  completed_at: string | null;
};

export type DayMemo = {
  id: string;
  entry_date: string;
  content: string;
  created_at?: string;
};

/** 사용자 PC의 Claude가 기록을 읽고 남긴 조언. 식물당 여러 줄이 쌓이고 최신이 지금 조언이다. */
export type PlantAdvice = {
  id: string;
  plant_id: string;
  /** 줄마다 조언 하나. */
  advice: string;
  /** 이 화분의 "관찰 노트". 줄마다 하나, 다음 번 Claude가 이어받아 고친다. */
  notes: string;
  /** 이 조언이 읽은 자료의 마지막 시각. 이후에 들어온 기록이 "새 자료"다. */
  data_until: string;
  feedback: "good" | "bad" | null;
  feedback_at: string | null;
  created_at: string;
};

export type PlantPhoto = {
  id: string;
  /** null이면 "공통" 기록 — 식물 하나에 묶지 않은 것(화분들 모아 찍은 사진 등). */
  plant_id: string | null;
  plant_name: string | null;
  /** 썸네일 주소(/api/plant-photos/[id]/thumb?v=…). 사진 없는 기록이면 null. 크게 볼 사진은 /api/plant-photos/[id]. */
  thumb_url: string | null;
  /** 사진 없이 메모만 남긴 기록이면 false. */
  has_image: boolean;
  note: string;
  captured_at: string;
  created_at: string;
};
