"use client";

import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent } from "react";
import {
  Activity,
  AlertTriangle,
  Archive,
  ArchiveRestore,
  Camera,
  Check,
  CheckCircle,
  ChevronLeft,
  ChevronRight,
  Clock,
  Droplets,
  Gauge,
  Home,
  Leaf,
  Plus,
  RefreshCw,
  Settings,
  Sparkles,
  Sprout,
  StickyNote,
  ThermometerSun,
  Trash2,
  Undo2,
  X,
} from "lucide-react";
import type { DayMemo, Plant, PlantAdvice, PlantPhoto, SensorReading, WateringLog } from "@/lib/types";
import { latinNameFor } from "@/lib/latinNames";
import { PlantArt } from "@/lib/plantArt";
import { CARE_KINDS, CareArt, careOf, withCare, type CareKind } from "@/lib/care";
import { noteFor } from "@/lib/plantNotes";
import { careProfiles } from "@/lib/careProfiles";
import { SEASON_NAMES, seasonOf, seasonsFor } from "@/lib/plantSeasons";
import { plannedInterval, wateringGaps as intervalGaps, type DailyTemps } from "@/lib/wateringInterval";

/** 머리의 되돌리기가 무를 수 있는 일. 관리판에서 한 번 눌러 남긴 것만 쌓는다. */
type UndoItem =
  | { kind: "water"; label: string; log: WateringLog }
  | { kind: "care"; label: string; photo: PlantPhoto }
  | { kind: "retire"; label: string; plantId: string };

type PlantModel = Plant & {
  logs: WateringLog[];
  lastWatered: string | null;
  interval: number;
  /** 간격을 어떻게 잡았는지(창가 기온식·실내 중앙값·흙 센서). 툴팁으로 보인다. */
  intervalBasis: string;
  /** 첫 급수 기록 날짜. 며칠째 키우는지 세는 기준. */
  firstWatered: string | null;
  nextDue: string | null;
  dday: number | null;
  /** 마른 쪽이 안전한 식물(다육·관엽·건조형). 예정일이 지나도 주기의 절반까지는 재촉하지 않는다. */
  droughtSafe: boolean;
};

/**
 * 새 식물이 들어갈 구역. 화면에서는 고르지 않는다.
 * DB가 두 값만 받고 펌프·센서 배정에 쓰이므로, 실제로 장비가 있는 쪽으로 넣는다.
 */
const DEFAULT_LOCATION = "베란다";

const blankPlant = {
  name: "",
};

/** 이 시간이 지난 센서값은 "현재 환경"으로 신뢰하지 않는다. */
const SENSOR_STALE_HOURS = 6;

/** db/schema.sql의 check 제약과 반드시 같아야 한다. 벗어난 값은 저장 시 500이 난다. */
const MOISTURE_RANGE = [1, 100] as const;
const SECONDS_RANGE = [1, 15] as const;
const COOLDOWN_RANGE = [1, 168] as const;
const MAX_RUNS_RANGE = [1, 12] as const;

function sensorAgeHours(reading: SensorReading | undefined, nowMs: number) {
  if (!reading) return null;
  const recorded = new Date(reading.recorded_at).getTime();
  if (!Number.isFinite(recorded)) return null;
  return (nowMs - recorded) / 3600000;
}

function isFresh(reading: SensorReading | undefined, nowMs: number) {
  const age = sensorAgeHours(reading, nowMs);
  return age !== null && age <= SENSOR_STALE_HOURS;
}

function formatAge(hours: number) {
  if (hours < 1) return "방금";
  if (hours < 24) return `${Math.floor(hours)}시간 전`;
  return `${Math.floor(hours / 24)}일 전`;
}

function formatLocalDate(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/**
 * 서버가 주는 recorded_at은 UTC의 ISO 문자열이라 앞 16자를 그대로 보이면 9시간 빠르다.
 * 보는 사람의 시계로 바꿔 "2026-09-08 00:14" 꼴로 적는다.
 */
function localStamp(iso: string) {
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return iso;
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** 헤더에 적는 오늘. "9월 8일 화요일" 꼴. */
function koreanDate(value: string) {
  const d = toDate(value);
  const days = ["일", "월", "화", "수", "목", "금", "토"];
  return `${d.getMonth() + 1}월 ${d.getDate()}일 ${days[d.getDay()]}요일`;
}

/** 머리 날짜 칸은 좁다. "12월 18일" 과 요일 한 글자로 나눠 쓴다. */
function monthDay(value: string) {
  const d = toDate(value);
  return `${d.getMonth() + 1}월 ${d.getDate()}일`;
}

function weekdayOf(value: string) {
  return ["일", "월", "화", "수", "목", "금", "토"][toDate(value).getDay()];
}

/** 카드처럼 좁은 칸에서 쓰는 "09 · 01" 꼴. 연도는 툴팁으로만 남긴다. */
/** 돌봄 일지의 날짜. 올해는 "12·21", 다른 해는 "25·12·21". */
function dayLabel(date: string, today: string) {
  const md = `${Number(date.slice(5, 7))}·${Number(date.slice(8, 10))}`;
  return date.slice(0, 4) === today.slice(0, 4) ? md : `${date.slice(2, 4)}·${md}`;
}

function shortDate(value: string) {
  return value.slice(5, 10).replace("-", " · ");
}

/** 사진에서 읽은 날짜로 맞췄다는 한 줄. */
function shotHint(date: string) {
  return `찍은 날 ${Number(date.slice(5, 7))}월 ${Number(date.slice(8, 10))}일`;
}

/** 조언·노트 글을 줄 단위로 나눈다. 앞에 붙은 "- ", "1." 같은 표시는 화면 목록이 대신한다. */
function adviceLines(text: string) {
  return text
    .split("\n")
    .map((line) => line.replace(/^\s*(?:[-*•·]|\d+[.)])\s*/, "").trim())
    .filter(Boolean);
}

/** 기록 목록 정렬 기준. 서버 응답과 같아야 새 기록이 엉뚱한 자리에 끼지 않는다. */
function sortEntries(list: PlantPhoto[]) {
  return [...list].sort(
    (a, b) =>
      b.captured_at.localeCompare(a.captured_at) ||
      String(b.created_at).localeCompare(String(a.created_at)),
  );
}

function toDate(value: string) {
  return new Date(`${value}T00:00:00`);
}

function dateDiff(a: string, b: string) {
  return Math.round((toDate(a).getTime() - toDate(b).getTime()) / 86400000);
}

function addDays(dateString: string, days: number) {
  const d = toDate(dateString);
  d.setDate(d.getDate() + days);
  return formatLocalDate(d);
}

/** 서버 상태를 바꾸지 않는 run() 키. 조회 결과를 무효화하는 카운터를 올리면 안 된다. */
const READ_ONLY_KEYS = /^(photos$|photo-open:|photo-prepare$|record-prepare$|records:|entries:|entry-prepare$|advice:)/;

function estimateBaseInterval(waterLevel: string) {
  if (waterLevel === "매우 적게") return 21;
  if (waterLevel === "적게") return 14;
  if (waterLevel === "적게~보통") return 10;
  if (waterLevel === "자주") return 4;
  if (waterLevel === "보통~자주") return 5;
  return 7;
}

/** 같은 키에 여러 건이 오면 recorded_at이 가장 최신인 값만 남긴다. */
function latestBy(readings: SensorReading[], keyOf: (reading: SensorReading) => string) {
  return readings.reduce<Record<string, SensorReading>>((acc, reading) => {
    const key = keyOf(reading);
    const current = acc[key];
    if (!current || new Date(reading.recorded_at) > new Date(current.recorded_at)) {
      acc[key] = reading;
    }
    return acc;
  }, {});
}

/**
 * 화분마다 다음 급수일을 잡는다. 간격 식은 lib/wateringInterval.ts.
 * 창가(베란다)는 바깥 기온으로 늘이고 줄이고, 실내(거실)는 옮긴 날 뒤 기록의 중앙값을 쓴다.
 * 흙 센서가 6시간 안에 값을 보냈을 때만 그 값으로 이틀 당기거나 늦춘다.
 */
function buildPlantModel(
  plants: Plant[],
  logs: WateringLog[],
  readings: SensorReading[],
  today: string,
  nowMs: number,
  temps: DailyTemps | null,
) {
  const byPlant = logs.reduce<Record<string, WateringLog[]>>((acc, log) => {
    acc[log.plant_name] = [...(acc[log.plant_name] ?? []), log];
    return acc;
  }, {});
  const readingByDevice = latestBy(readings, (reading) => reading.device_id);

  const month = Number(today.slice(5, 7));
  const winter = month >= 11 || month <= 2;

  return plants.map<PlantModel>((raw) => {
    // 물·빛 선호를 한 번도 적지 않은 식물은 기본 표(lib/careProfiles)의 값으로 채운다. DB는 건드리지 않는다.
    const profile = careProfiles[raw.name];
    const plant: Plant =
      !raw.sunlight && profile
        ? { ...raw, category: raw.category || profile.category, water_level: profile.water_level, sunlight: profile.sunlight }
        : raw;
    const dry = plant.water_level.includes("적게");
    const droughtSafe = dry || (plant.category.includes("관엽") && plant.water_level === "보통");
    const plantLogs = (byPlant[plant.name] ?? []).sort((a, b) =>
      a.watered_at.localeCompare(b.watered_at),
    );
    // 미래 날짜로 잘못 적힌 기록이 "마지막 급수"가 되면 다음 예정일이 앞으로 밀려
    // 알림이 통째로 사라지고, 간격 계산까지 오염된다. 지난 기록만 쓴다.
    const dates = plantLogs
      .map((log) => log.watered_at.slice(0, 10))
      .filter((date) => date <= today);
    const lastWatered = dates.at(-1) ?? null;

    const plan = plannedInterval({
      gaps: intervalGaps(dates),
      spot: plant.location === "베란다" ? "window" : "indoor",
      since: plant.location_since ?? null,
      lastWatered: lastWatered ?? today,
      temps,
      fallback: estimateBaseInterval(plant.water_level),
    });
    let days = plan.days;
    const basis = [`${roomOf(plant)} — ${plan.basis}`];

    // 흙 센서를 떼면 기기가 0을 보내는 경우가 있는데, 그걸 "완전히 말랐다"로 읽으면
    // 멀쩡한 식물이 계속 긴급으로 뜬다. 6시간 안에 들어온 실측만 쓴다.
    const soilCandidate =
      plant.soil_sensor_enabled && plant.soil_sensor_device_id
        ? readingByDevice[plant.soil_sensor_device_id]
        : undefined;
    const soilMoisture = isFresh(soilCandidate, nowMs) ? soilCandidate?.soil_moisture_pct ?? null : null;
    if (soilMoisture !== null && soilMoisture <= 28) {
      days -= 2;
      basis.push(`흙 ${soilMoisture}%로 말라 이틀 당김`);
    } else if (soilMoisture !== null && soilMoisture >= 65) {
      days += 2;
      basis.push(`흙 ${soilMoisture}%로 젖어 이틀 늦춤`);
    }

    // 겨울(11~2월)엔 마른 쪽이 안전한 식물의 주기를 너무 짧게 잡지 않는다. 다육·건조형 28일, 그 밖 14일.
    if (winter && droughtSafe) {
      const floor = /다육|선인장/.test(plant.category) || plant.water_level === "적게" || plant.water_level === "매우 적게" ? 28 : 14;
      if (days < floor) {
        days = floor;
        basis.push(`겨울 하한 ${floor}일`);
      }
    }

    const interval = Math.max(2, Math.min(60, Math.round(days)));
    const nextDue = lastWatered ? addDays(lastWatered, interval) : null;

    return {
      ...plant,
      logs: plantLogs,
      lastWatered,
      interval,
      intervalBasis: basis.join(" · "),
      firstWatered: dates[0] ?? null,
      nextDue,
      dday: nextDue ? dateDiff(nextDue, today) : null,
      droughtSafe,
    };
  });
}

/**
 * 남은 날을 부호 붙인 숫자로 준다. -1은 하루 늦음, +0은 오늘, +3은 사흘 남음.
 * 낱말("곧 물주기")보다 짧고, 카드마다 폭이 흔들리지 않는다.
 */
type TableKey = "dday" | "name" | "category" | "last" | "age" | "interval" | "logs" | "note";

/** 표의 칸 하나. 정렬에 쓸 값을 함께 들고 있어 머리글을 누르면 그대로 쓴다. */
const TABLE_COLUMNS: Array<{ key: TableKey; label: string; numeric?: boolean }> = [
  { key: "dday", label: "D-day", numeric: true },
  { key: "name", label: "식물" },
  { key: "category", label: "분류" },
  { key: "last", label: "마지막" },
  { key: "age", label: "키운 날", numeric: true },
  { key: "interval", label: "주기", numeric: true },
  { key: "logs", label: "기록", numeric: true },
  { key: "note", label: "메모" },
];

/** 방 이름. 테라스만 찬 자리로 치고 나머지는 실내로 친다(서버 app/api/plants/[id] 와 같은 목록). */
const ROOMS = ["거실", "안방", "작업실", "테라스"] as const;
type Room = (typeof ROOMS)[number];
function roomOf(plant: Pick<Plant, "room" | "location">): Room {
  if (plant.room && (ROOMS as readonly string[]).includes(plant.room)) return plant.room as Room;
  return plant.location === "베란다" ? "테라스" : "거실";
}

/** 정리한 까닭. 서버(app/api/plants/[id])와 같은 목록. */
const RETIRE_NOTES = ["죽음", "나눔", "철 끝남", "기타"] as const;
type RetireNote = (typeof RETIRE_NOTES)[number];

/** 마른 쪽이 안전한 식물은 예정일을 넘겨도 주기의 절반까지는 '지남'으로 재촉하지 않는다. */
function isLate(plant: { dday: number | null; interval: number; droughtSafe: boolean }) {
  if (plant.dday === null || plant.dday >= 0) return false;
  return !plant.droughtSafe || -plant.dday > plant.interval / 2;
}

function statusFor(dday: number | null, late = true) {
  if (dday === null) return { label: "—", className: "ok", full: "급수 기록 없음" };
  if (dday < 0 && !late) return { label: String(dday), className: "soon", full: `${Math.abs(dday)}일 지남` };
  if (dday < 0) return { label: String(dday), className: "late", full: `${Math.abs(dday)}일 늦음` };
  if (dday === 0) return { label: "+0", className: "soon", full: "오늘" };
  if (dday <= 2) return { label: `+${dday}`, className: "soon", full: `${dday}일 남음` };
  return { label: `+${dday}`, className: "ok", full: `${dday}일 남음` };
}

/**
 * 급수 기록에 보여줄 메모. 예전에 자동으로 붙이던 "대시보드 물주기" 같은 잡문은
 * 이미 저장된 기록에도 남아 있으므로 화면에서 걸러 사용자가 쓴 메모만 남긴다.
 */
function logNote(log: WateringLog) {
  const memo = (log.memo ?? "").trim();
  if (!memo || /^대시보드 물주기/.test(memo)) return "";
  return memo;
}

function listPlantNames(plants: PlantModel[]) {
  if (!plants.length) return "없음";
  return plants.map((plant) => plant.name).join(", ");
}

function wateringGaps(logs: WateringLog[]) {
  const dates = logs.map((log) => log.watered_at.slice(0, 10));
  return dates
    .slice(1)
    .map((date, index) => ({ date, gap: dateDiff(date, dates[index]) }))
    .filter((item) => item.gap > 0);
}

function getMonthDays(month: string) {
  const [year, monthNumber] = month.split("-").map(Number);
  const first = new Date(year, monthNumber - 1, 1);
  const start = new Date(first);
  start.setDate(first.getDate() - first.getDay());

  // 늘 여섯 줄(42칸)을 그리면 9월처럼 짧은 달에서 다음 달 날짜만 있는 줄이
  // 통째로 남아 달력이 화면 밖으로 밀렸다. 이 달을 덮는 데 필요한 주만 그린다.
  const daysInMonth = new Date(year, monthNumber, 0).getDate();
  const cells = Math.ceil((first.getDay() + daysInMonth) / 7) * 7;

  return Array.from({ length: cells }, (_, index) => {
    const day = new Date(start);
    day.setDate(start.getDate() + index);
    return {
      date: formatLocalDate(day),
      inMonth: day.getMonth() === monthNumber - 1,
    };
  });
}

function moveMonth(month: string, delta: number) {
  const [year, monthNumber] = month.split("-").map(Number);
  const date = new Date(year, monthNumber - 1 + delta, 1);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

/* ── 사진 업로드 ─────────────────────────────────────────────
   전용 스토리지를 두지 않고 data URL로 저장하므로, 원본을 그대로 올리면
   폰 사진 한 장이 수 MB가 된다. 브라우저에서 미리 줄여서 보낸다. */

const PHOTO_MAX_FILE_BYTES = 25 * 1024 * 1024;
/** 서버의 MAX_IMAGE_CHARS와 맞춘다. 넘으면 화질을 한 단계씩 낮춰 다시 만든다. */
const PHOTO_MAX_CHARS = 3_000_000;
const PHOTO_STEPS = [
  { maxSide: 1280, quality: 0.78 },
  { maxSide: 1024, quality: 0.62 },
  { maxSide: 800, quality: 0.5 },
];

type PhotoSource = ImageBitmap | HTMLImageElement;

async function loadImageSource(file: File): Promise<PhotoSource> {
  if (typeof createImageBitmap === "function") {
    try {
      // 세로로 찍은 사진이 눕지 않도록 EXIF 회전을 반영해서 디코딩한다.
      return await createImageBitmap(file, { imageOrientation: "from-image" });
    } catch {
      // 옵션을 지원하지 않는 브라우저는 아래 <img> 경로로 넘어간다.
    }
  }

  const url = URL.createObjectURL(file);
  const image = new Image();
  image.src = url;
  try {
    await image.decode();
  } finally {
    URL.revokeObjectURL(url);
  }
  return image;
}

function drawToDataUrl(source: PhotoSource, maxSide: number, quality: number) {
  const sourceWidth = source.width;
  const sourceHeight = source.height;
  const scale = Math.min(1, maxSide / Math.max(sourceWidth, sourceHeight));
  const width = Math.max(1, Math.round(sourceWidth * scale));
  const height = Math.max(1, Math.round(sourceHeight * scale));

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("이 브라우저에서는 사진을 변환할 수 없습니다.");

  // JPEG에는 투명도가 없어서 PNG를 그대로 그리면 투명한 부분이 검게 된다.
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, width, height);
  context.drawImage(source, 0, 0, width, height);

  return canvas.toDataURL("image/jpeg", quality);
}

async function preparePhoto(file: File) {
  if (!file.type.startsWith("image/")) {
    throw new Error("이미지 파일만 올릴 수 있습니다.");
  }
  if (file.size > PHOTO_MAX_FILE_BYTES) {
    throw new Error("사진이 너무 큽니다. 25MB 이하 파일을 골라주세요.");
  }

  const source = await loadImageSource(file);
  try {
    let image = "";
    for (const step of PHOTO_STEPS) {
      image = drawToDataUrl(source, step.maxSide, step.quality);
      if (image.length <= PHOTO_MAX_CHARS) break;
    }
    if (image.length > PHOTO_MAX_CHARS) {
      throw new Error("사진을 충분히 줄이지 못했습니다. 다른 사진으로 시도해주세요.");
    }
    // 카드 한 칸(약 180px)을 2~3배 픽셀 화면에서 채우려면 가로 480px는 있어야 한다. 360px로는 흐려 보였다.
    return { image, thumb: drawToDataUrl(source, 640, 0.8) };
  } finally {
    if (typeof (source as ImageBitmap).close === "function") (source as ImageBitmap).close();
  }
}

/**
 * 폰 사진(JPEG)의 EXIF에서 찍은 날을 읽는다. 없으면 null.
 * 지난 사진을 올릴 때 날짜가 오늘로 들어가 기록이 엉뚱한 날에 붙던 것을 막는다.
 */
async function readPhotoDate(file: File): Promise<string | null> {
  if (!/jpe?g$/i.test(file.type) && !/\.jpe?g$/i.test(file.name)) return null;
  const view = new DataView(await file.slice(0, 256 * 1024).arrayBuffer());
  if (view.byteLength < 4 || view.getUint16(0) !== 0xffd8) return null;

  let offset = 2;
  while (offset + 4 < view.byteLength) {
    const marker = view.getUint16(offset);
    const size = view.getUint16(offset + 2);
    if (marker === 0xffe1 && view.getUint32(offset + 4) === 0x45786966) {
      const tiff = offset + 10;
      const little = view.getUint16(tiff) === 0x4949;
      const u16 = (at: number) => view.getUint16(at, little);
      const u32 = (at: number) => view.getUint32(at, little);
      const readTag = (ifd: number, tag: number) => {
        if (ifd + 2 > view.byteLength) return null;
        const count = u16(ifd);
        for (let i = 0; i < count; i += 1) {
          const entry = ifd + 2 + i * 12;
          if (entry + 12 > view.byteLength) return null;
          if (u16(entry) === tag) return entry;
        }
        return null;
      };
      const ifd0 = tiff + u32(tiff + 4);
      const exifPtr = readTag(ifd0, 0x8769);
      const dateOf = (entry: number | null) => {
        if (entry === null) return null;
        const at = tiff + u32(entry + 8);
        if (at + 19 > view.byteLength) return null;
        let text = "";
        for (let i = 0; i < 10; i += 1) text += String.fromCharCode(view.getUint8(at + i));
        const m = /^(\d{4}):(\d{2}):(\d{2})$/.exec(text);
        return m && m[1] !== "0000" ? `${m[1]}-${m[2]}-${m[3]}` : null;
      };
      // 찍은 시각(DateTimeOriginal) → 없으면 파일 시각(DateTime)
      return (exifPtr !== null ? dateOf(readTag(tiff + u32(exifPtr + 8), 0x9003)) : null) ?? dateOf(readTag(ifd0, 0x0132));
    }
    if ((marker & 0xff00) !== 0xff00 || marker === 0xffda) break;
    offset += 2 + size;
  }
  return null;
}

function formatBytes(bytes: number | null | undefined) {
  if (bytes === null || bytes === undefined) return "";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))}KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)}MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)}GB`;
}

/** 기록을 식물별로 묶는 열쇠. 식물을 고르지 않은 기록은 "none". */
const recordKeyOf = (plantId: string | null) => plantId ?? "none";

type RecordStats = { photos: number; limit: number; bytes: number | null; db_bytes: number | null };

async function fetchJson<T>(url: string, options?: RequestInit, retried = false): Promise<T> {
  const response = await fetch(url, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(options?.headers ?? {}),
    },
  });

  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    // 기록을 바꾸는 요청은 암호를 거친다(middleware.ts). 이 브라우저에서 한 번만 넣으면 1년 간다.
    if (response.status === 401 && body.needKey && !retried) {
      const password = window.prompt("암호");
      if (password) {
        const login = await fetch("/api/login", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ password }),
        });
        if (login.ok) return fetchJson<T>(url, options, true);
        throw new Error("암호 틀림");
      }
      throw new Error("암호 필요");
    }
    throw new Error(body.error ?? "서버에서 처리하지 못했습니다. 잠시 뒤 다시 시도해주세요.");
  }

  return response.json();
}

export default function Page() {
  // 탭을 켜둔 채 자정을 넘겨도 D-day가 그대로 남던 문제 때문에 주기적으로 갱신한다.
  const [nowMs, setNowMs] = useState(() => Date.now());
  // 시계에 매인 글자는 브라우저에 붙은 뒤에만 그린다. 서버 시계(UTC)로 먼저 그리면
  // 한국 시각 자정부터 아침 9시까지 어제 날짜가 잠깐 보이고 React가 불일치를 경고한다.
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
  }, []);
  const today = useMemo(() => formatLocalDate(new Date(nowMs)), [nowMs]);
  const [plants, setPlants] = useState<Plant[]>([]);
  const [logs, setLogs] = useState<WateringLog[]>([]);
  const [readings, setReadings] = useState<SensorReading[]>([]);
  /** 동탄 하루 평균기온(지난 200일 + 앞으로 16일). 창가 화분 급수 간격에 쓴다. 못 받으면 null. */
  const [weather, setWeather] = useState<DailyTemps | null>(null);
  const [memos, setMemos] = useState<DayMemo[]>([]);
  const [photos, setPhotos] = useState<PlantPhoto[]>([]);
  // 식물 상세에서 보는 그 식물만의 기록. 전체 갤러리(photos)와 따로 둔다.
  const [entries, setEntries] = useState<PlantPhoto[]>([]);
  const [entriesPlantId, setEntriesPlantId] = useState("");
  // 식물 상세에서 보는 그 식물의 AI 조언(최신부터). 조언 글은 사용자 PC의 Claude가 넣는다.
  const [adviceRows, setAdviceRows] = useState<PlantAdvice[]>([]);
  const [advicePlantId, setAdvicePlantId] = useState("");
  const [photosLoaded, setPhotosLoaded] = useState(false);
  const [photosError, setPhotosError] = useState("");
  // 대시보드에서 '물주기'를 누를 때 기록될 날짜. 기본은 오늘이고, 어제 준 것을
  // 뒤늦게 기록할 때 달력까지 들어가지 않아도 되게 한다.
  // 캘린더의 selectedDate와는 따로 둔다. 같이 쓰면 한쪽을 바꿀 때 다른 쪽이 끌려간다.
  const [waterDate, setWaterDate] = useState(today);
  // 탭은 넷. 식물(analysis) = 표 + 한 식물 상세, 기록(photos) = 모음 + 달력.
  const [activeTab, setActiveTab] = useState<"dashboard" | "analysis" | "photos" | "water">("dashboard");
  /** 기록 탭을 보는 방식. 달력은 탭을 따로 두지 않고 여기서 바꿔 본다. */
  const [recordsAs, setRecordsAs] = useState<"grid" | "calendar">("grid");
  const [selectedPlantId, setSelectedPlantId] = useState("");
  /** 식물 표의 정렬. 같은 칸을 다시 누르면 방향이 뒤집힌다. */
  const [tableSort, setTableSort] = useState<{ key: TableKey; dir: 1 | -1 }>({ key: "dday", dir: 1 });
  const [settingsPlantId, setSettingsPlantId] = useState<string | null>(null);
  // 관리판 카드의 '정리'. 누르면 카드 안에서 까닭을 고르고 한 번 더 눌러 정리한다.
  const [retireDraft, setRetireDraft] = useState<{ id: string; note: RetireNote } | null>(null);
  // 키웠던 식물 상세의 '지우기'. 한 번 누르면 확인 줄이 뜨고, 거기서 다시 눌러야 지운다.
  const [purgeId, setPurgeId] = useState<string | null>(null);
  const [newPlant, setNewPlant] = useState(blankPlant);
  // 관리판 돌봄 줄에서 고른 일. null이면 물주기. 카드의 큰 단추가 이 일을 한다.
  const [careMode, setCareMode] = useState<CareKind | null>(null);
  // 기록 창 하나로 새 기록도 남기고 지난 기록도 고친다(photo가 null이면 새 기록).
  // 예전엔 기록 탭·달력 팝업·열람 창에 입력칸이 세 벌 있었다.
  const [recordView, setRecordView] = useState<{
    photo: PlantPhoto | null;
    imageUrl: string | null;
    status: "loading" | "ready" | "error" | "none";
    draft: { plantId: string; note: string; capturedAt: string };
    pending: { image: string; thumb: string; name: string } | null;
    removeImage: boolean;
    error: string;
    /** 새 기록의 날짜를 아직 손대지 않았는지. 그렇다면 사진을 고를 때 찍은 날로 맞춘다. */
    dateAuto: boolean;
    dateHint: string;
  } | null>(null);
  const recordFileRef = useRef<HTMLInputElement>(null);
  // 관리판 카드의 사진 단추. 파일 입력 하나를 숨겨 두고 같이 쓴다(누른 자리에서 바로 카메라가 뜬다).
  const quickFileRef = useRef<HTMLInputElement>(null);
  const quickTarget = useRef<{ plantId: string; date: string; note: string } | null>(null);
  // 저장했다는 한 줄. 잠깐 떴다 사라진다.
  const [flash, setFlash] = useState("");
  /** 이 화면을 연 뒤 한 번 눌러 남긴 것들(물주기·돌봄·정리). 새로 열면 비워진다. */
  const [undoStack, setUndoStack] = useState<UndoItem[]>([]);
  // 기록 탭 모아보기: "" 전체, "none" 공통(식물에 안 묶은 기록), 그 외 식물 id
  const [recordFilter, setRecordFilter] = useState("");
  const [filteredRecords, setFilteredRecords] = useState<PlantPhoto[]>([]);
  const [filteredKey, setFilteredKey] = useState<string | null>(null);
  const [recordCounts, setRecordCounts] = useState<Record<string, number>>({});
  const [recordStats, setRecordStats] = useState<RecordStats | null>(null);
  const dateInputRef = useRef<HTMLInputElement>(null);
  const [selectedDate, setSelectedDate] = useState(today);
  const [calendarMonth, setCalendarMonth] = useState(today.slice(0, 7));
  // 날짜를 눌렀을 때만 그날의 기록 창을 띄운다. 늘 띄워두면 달력 옆이 지저분하다.
  const [dayOpen, setDayOpen] = useState(false);
  // 식물 상세는 정보와 기록(사진)을 나눠 본다. 기록까지 스크롤해 내려가지 않게.
  const [detailView, setDetailView] = useState<"info" | "records">("info");
  /** 상세를 어느 탭에서 열었는지. 뒤로 가면 그 탭으로 돌아간다. */
  const detailFromRef = useRef<"dashboard" | "analysis" | "photos" | "water">("analysis");
  /** 폰의 뒤로 가기가 할 일. 닫을 것이 있으면 닫고 true, 없으면 false(앱을 나감). */
  const backRef = useRef<() => boolean>(() => false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busyKeys, setBusyKeys] = useState<string[]>([]);
  const inFlightKeys = useRef<Set<string>>(new Set());
  const loadSeq = useRef(0);
  const photoSeq = useRef(0);
  const mutationCount = useRef(0);

  /**
   * 변경 API는 실패해도 화면에 아무 반응이 없어서 사용자가 성공한 줄 알던 문제가 있었다.
   * 모든 변경 동작을 이 래퍼로 감싸 에러를 표시하고, 같은 키의 중복 실행(연타)을 막는다.
   */
  async function run(key: string, action: () => Promise<void>) {
    // 상태로만 막으면 같은 tick에 들어온 두 번째 클릭이 재렌더 전이라 그대로 통과한다.
    // 실제 차단은 동기적으로 갱신되는 ref로 하고, 상태는 버튼 비활성화 표시용으로만 쓴다.
    if (inFlightKeys.current.has(key)) return;
    inFlightKeys.current.add(key);
    setBusyKeys((prev) => [...prev, key]);
    setError("");
    try {
      await action();
      // 진행 중이던 전체 조회가 이 변경 이전 상태로 화면을 되돌리지 않게 표시해 둔다.
      // 서버 상태를 바꾸지 않는 동작(조회·이미지 축소)은 세지 않는다. 세면 사진을
      // 크게 보기만 해도 진행 중이던 새로고침 결과가 통째로 버려진다.
      if (!READ_ONLY_KEYS.test(key)) mutationCount.current += 1;
    } catch (err) {
      setError(err instanceof Error ? err.message : "요청을 처리하지 못했습니다.");
    } finally {
      inFlightKeys.current.delete(key);
      setBusyKeys((prev) => prev.filter((item) => item !== key));
    }
  }

  const isBusy = (key: string) => busyKeys.includes(key);

  async function loadAll() {
    // 불러오는 도중에 물주기 같은 변경이 끝나면, 뒤늦게 도착한 예전 응답이 그 결과를
    // 덮어써 방금 남긴 기록이 화면에서 사라졌다.
    // 최신 요청이 아니거나, 그 사이에 변경이 있었으면 응답을 반영하지 않는다.
    const seq = ++loadSeq.current;
    const mutationsAtStart = mutationCount.current;
    setError("");
    setLoading(true);

    try {
      const [plantsData, logsData, sensorData, memoData] = await Promise.all([
        fetchJson<{ plants: Plant[] }>("/api/plants"),
        fetchJson<{ logs: WateringLog[] }>("/api/watering-logs"),
        fetchJson<{ readings: SensorReading[] }>("/api/sensor-readings"),
        fetchJson<{ memos: DayMemo[] }>("/api/day-memos"),
      ]);
      if (seq !== loadSeq.current || mutationsAtStart !== mutationCount.current) return;

      setPlants(plantsData.plants);
      setLogs(logsData.logs);
      setReadings(sensorData.readings);
      setMemos(memoData.memos);

      // 사진 탭을 이미 본 적이 있으면 사진도 같이 최신으로 맞춘다.
      if (photosLoaded) await loadPhotos();
    } catch (err) {
      if (seq !== loadSeq.current) return;
      setError(err instanceof Error ? err.message : "데이터를 불러오지 못했습니다.");
    } finally {
      if (seq === loadSeq.current) setLoading(false);
    }
  }

  /**
   * 사진 목록을 다시 불러온다. 실패를 별도 상태로 남겨야 "사진이 없음"과
   * "불러오지 못함"이 화면에서 구분된다. 재시도 실패도 같은 경로를 타야 하므로
   * 에러 처리를 호출부가 아니라 여기 한 곳에 둔다.
   */
  function reloadPhotos() {
    return run("photos", async () => {
      setPhotosError("");
      try {
        await loadPhotos();
      } catch (error) {
        setPhotosError(error instanceof Error ? error.message : "사진을 불러오지 못했습니다.");
        throw error;
      }
    });
  }

  async function loadPhotos() {
    // 목록 조회가 늦게 도착해 그 사이의 업로드·삭제를 되돌리지 않게 막는다.
    const seq = ++photoSeq.current;
    const mutationsAtStart = mutationCount.current;
    const wasLoaded = photosLoaded;
    const data = await fetchJson<{
      photos: PlantPhoto[];
      counts?: Array<{ plant_id: string | null; n: number }>;
      stats?: RecordStats;
    }>("/api/plant-photos");

    if (seq !== photoSeq.current) return;
    // 아직 한 번도 못 불러온 상태라면 덮어쓸 로컬 데이터가 없다. 여기서 그냥 반환하면
    // photosLoaded가 영영 false로 남아 사진 탭이 빈 화면에 고착된다.
    if (wasLoaded && mutationsAtStart !== mutationCount.current) return;

    setPhotos(data.photos);
    if (data.counts) {
      setRecordCounts(Object.fromEntries(data.counts.map((row) => [recordKeyOf(row.plant_id), row.n])));
    }
    if (data.stats) setRecordStats(data.stats);
    setPhotosLoaded(true);
    setPhotosError("");
  }

  useEffect(() => {
    loadAll();
  }, []);

  // 사진 목록은 썸네일이라도 무거우므로 사진 탭을 처음 열 때만 가져온다.
  useEffect(() => {
    // 기록 탭은 모음도 달력(그날 팝업)도 이 목록을 쓴다.
    // 관리판에서 돌봄을 고르면 '이미 남겼는지'를 보여야 하므로 그때도 받는다.
    if ((activeTab !== "photos" && !careMode) || photosLoaded) return;
    reloadPhotos();
  }, [activeTab, photosLoaded, careMode]);

  // 탭을 바꾸면 이전 화면의 스크롤 위치가 그대로 남는다. 바꿀 때마다 맨 위로.
  useEffect(() => {
    window.scrollTo({ top: 0 });
    // 기록 탭 모아보기는 전체부터.
    if (activeTab === "photos") setRecordFilter("");
    // 돌봄은 관리판을 떠나면 물주기로 되돌린다. 남겨 두면 다음에 물을 준다는 게 분갈이로 남는다.
    if (activeTab !== "dashboard") setCareMode(null);
  }, [activeTab]);

  // 모아보기에서 식물을 고르면 그 식물 기록만 따로 받는다. 전체 목록은 최신 120건에서 잘린다.
  useEffect(() => {
    if (activeTab !== "photos" || !recordFilter) return;
    const key = recordFilter;
    setFilteredKey(key);
    setFilteredRecords([]);
    run(`records:${key}`, async () => {
      const data = await fetchJson<{ photos: PlantPhoto[] }>(`/api/plant-photos?plant_id=${encodeURIComponent(key)}`);
      setFilteredKey((current) => {
        if (current === key) setFilteredRecords(data.photos);
        return current;
      });
    });
  }, [activeTab, recordFilter]);

  // 저장했다는 한 줄은 잠깐만 띄운다.
  useEffect(() => {
    if (!flash) return;
    const timer = window.setTimeout(() => setFlash(""), 2400);
    return () => window.clearTimeout(timer);
  }, [flash]);

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 60000);
    return () => window.clearInterval(timer);
  }, []);

  // 탭을 켜둔 채 자정을 넘기면 '오늘'이 바뀐다. 사용자가 다른 날짜를 직접 고른 게
  // 아니라면 선택 날짜도 같이 넘겨야, 새 기록이 전날 날짜로 저장되지 않는다.
  const previousToday = useRef(today);
  useEffect(() => {
    const before = previousToday.current;
    if (before === today) return;
    previousToday.current = today;

    setSelectedDate((prev) => (prev === before ? today : prev));
    setWaterDate((prev) => (prev === before ? today : prev));
    setCalendarMonth((prev) => (prev === before.slice(0, 7) ? today.slice(0, 7) : prev));
  }, [today]);

  // 날씨는 급수 간격 계산에만 쓴다. 못 받아도 화면은 돌고, 창가 화분은 기록 중앙값으로 잡힌다.
  useEffect(() => {
    let alive = true;
    fetchJson<{ temps: DailyTemps }>("/api/weather")
      .then((data) => {
        if (alive) setWeather(data.temps);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [today]);

  // 겹쳐 뜨는 창(설정 모달, 사진 크게보기)은 Esc로 닫고, 뒤 페이지가 같이 스크롤되지 않게 막는다.
  const overlayOpen = Boolean(settingsPlantId) || Boolean(recordView);

  useEffect(() => {
    if (!overlayOpen) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      // 사진을 설정 모달 위에서 열 수도 있으므로 위에 있는 것부터 닫는다.
      setRecordView((prev) => {
        if (prev) return null;
        setSettingsPlantId(null);
        return prev;
      });
    };
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [overlayOpen]);

  const allModel = useMemo(
    () => buildPlantModel(plants, logs, readings, today, nowMs, weather),
    [plants, logs, readings, today, nowMs, weather],
  );
  // 정리한 식물은 관리판·식물 표·급수·설정에서 빠지고, 식물 탭 아래 '키웠던 식물'에 기록째 남는다.
  const model = useMemo(() => allModel.filter((plant) => !plant.retired_at), [allModel]);
  const retiredModel = useMemo(
    () =>
      allModel
        .filter((plant) => plant.retired_at)
        .sort((a, b) => (b.retired_at ?? "").localeCompare(a.retired_at ?? "") || a.name.localeCompare(b.name, "ko")),
    [allModel],
  );
  /** 고르는 칸의 식물. 정리한 식물은 이미 그 식물로 고른 기록을 고칠 때만 남긴다. */
  const plantChoices = (chosen: string) => allModel.filter((plant) => !plant.retired_at || plant.id === chosen);
  // 고른 게 없으면 목록을 보여준다. 예전처럼 첫 식물로 넘어가지 않는다.
  const selectedPlant = allModel.find((plant) => plant.id === selectedPlantId) ?? null;
  const settingsPlant = model.find((plant) => plant.id === settingsPlantId) ?? null;
  const availableSensorDevices = useMemo(
    () => Array.from(new Set(readings.map((reading) => reading.device_id))).sort(),
    [readings],
  );
  const latestByLocation = useMemo(() => latestBy(readings, (reading) => reading.location), [readings]);
  const latestByDevice = useMemo(() => latestBy(readings, (reading) => reading.device_id), [readings]);
  const soilPlants = useMemo(() => model.filter((plant) => plant.soil_sensor_enabled && plant.soil_sensor_device_id), [model]);
  const filtered = useMemo(() => {
    // 급한 것부터. 고를 일이 없어 정렬 칸은 두지 않는다.
    return [...model].sort((a, b) => (a.dday ?? 999) - (b.dday ?? 999));
  }, [model]);
  // 되돌리기가 무를 것: 쌓인 것 가운데 아직 남아 있는 가장 나중 것.
  // 카드의 '취소'로 이미 무른 것, 열어서 사진·메모를 붙인 돌봄 기록은 건너뛴다.
  const lastUndo = useMemo(() => {
    for (let i = undoStack.length - 1; i >= 0; i -= 1) {
      const item = undoStack[i];
      if (item.kind === "water" && logs.some((log) => log.id === item.log.id)) return item;
      if (item.kind === "care") {
        const now = photos.find((photo) => photo.id === item.photo.id);
        if (now && !now.has_image && now.note.trim() === item.photo.note.trim()) return item;
      }
      if (item.kind === "retire" && plants.some((plant) => plant.id === item.plantId && plant.retired_at)) return item;
    }
    return null;
  }, [undoStack, logs, photos, plants]);

  const wateredToday = logs.filter((log) => log.watered_at.slice(0, 10) === today).length;
  const dangerPlants = model.filter(isLate);
  const todayPlants = model.filter((plant) => plant.dday === 0 || (plant.dday !== null && plant.dday < 0 && !isLate(plant)));
  // 오늘 이미 물을 준 식물이 "곧 물줘야 함"에도 같이 잡혀 할 일이 남은 것처럼 보이던 문제를 막는다.
  const soonPlants = model.filter(
    (plant) =>
      plant.dday !== null &&
      plant.dday > 0 &&
      plant.dday <= 2 &&
      !plant.logs.some((log) => log.watered_at.slice(0, 10) === today),
  );
  const overdue = dangerPlants.length;
  const dueToday = todayPlants.length;
  const soon = soonPlants.length;

  const logsByDate = useMemo(() => {
    return logs.reduce<Record<string, WateringLog[]>>((acc, log) => {
      const date = log.watered_at.slice(0, 10);
      acc[date] = [...(acc[date] ?? []), log];
      return acc;
    }, {});
  }, [logs]);

  const memosByDate = useMemo(() => {
    return memos.reduce<Record<string, DayMemo[]>>((acc, memo) => {
      acc[memo.entry_date] = [...(acc[memo.entry_date] ?? []), memo];
      return acc;
    }, {});
  }, [memos]);

  /**
   * 식물 표의 줄 순서. 빈 값(기록 없음)은 방향과 상관없이 늘 아래로 보낸다.
   * 위로 올라오면 정작 봐야 할 식물이 밀린다.
   */
  const sortedModel = useMemo(() => {
    const value = (plant: PlantModel): string | number | null => {
      switch (tableSort.key) {
        case "dday":
          return plant.dday;
        case "name":
          return plant.name;
        case "category":
          return plant.category || null;
        case "last":
          return plant.lastWatered;
        case "age":
          return plant.firstWatered ? dateDiff(today, plant.firstWatered) : null;
        case "interval":
          return plant.interval;
        case "logs":
          return plant.logs.length;
        case "note":
          return plant.care_note || plant.memo || null;
      }
    };

    return [...model].sort((a, b) => {
      const av = value(a);
      const bv = value(b);
      if (av === null && bv === null) return a.name.localeCompare(b.name, "ko");
      if (av === null) return 1;
      if (bv === null) return -1;
      const cmp =
        typeof av === "number" && typeof bv === "number"
          ? av - bv
          : String(av).localeCompare(String(bv), "ko");
      return cmp * tableSort.dir || a.name.localeCompare(b.name, "ko");
    });
  }, [model, tableSort, today]);

  function sortTableBy(key: TableKey) {
    setTableSort((prev) => (prev.key === key ? { key, dir: prev.dir === 1 ? -1 : 1 } : { key, dir: 1 }));
  }

  const monthDays = useMemo(() => getMonthDays(calendarMonth), [calendarMonth]);
  const selectedDateLogs = logsByDate[selectedDate] ?? [];
  const selectedDateMemos = memosByDate[selectedDate] ?? [];
  const selectedDatePhotos = photos.filter((photo) => photo.captured_at === selectedDate);

  async function addPlant(event: FormEvent) {
    event.preventDefault();
    await run("add-plant", async () => {
      const data = await fetchJson<{ plant: Plant }>("/api/plants", {
        method: "POST",
        body: JSON.stringify({ name: newPlant.name, location: DEFAULT_LOCATION }),
      });
      setPlants((prev) => [...prev, data.plant]);
      setNewPlant(blankPlant);
      setFlash(`${data.plant.name} 추가`);
    });
  }

  /**
   * 정리(죽음·나눔 등). 지우지 않고 정리한 날만 적어 관리판에서 뺀다.
   * 급수·사진·조언은 그대로 남아 식물 탭의 '키웠던 식물'에서 본다. 서버가 자동급수도 끈다.
   * 이미 정리한 식물에 같은 날로 다시 부르면 까닭만 바뀐다.
   */
  /** 정리(또는 다시 키우기)를 서버에 적고 화면의 식물 목록에 반영한다. */
  async function patchRetired(plantId: string, retired: { at: string; note: RetireNote } | null) {
    const data = await fetchJson<{ plant: Partial<Plant> }>(`/api/plants/${plantId}`, {
      method: "PATCH",
      body: JSON.stringify(retired ? { retired_at: retired.at, retired_note: retired.note } : { retired_at: null }),
    });
    setPlants((prev) =>
      prev.map((item) =>
        item.id === plantId
          ? {
              ...item,
              retired_at: data.plant.retired_at ?? null,
              retired_note: data.plant.retired_note ?? "",
              automation_enabled: data.plant.automation_enabled ?? item.automation_enabled,
            }
          : item,
      ),
    );
  }

  async function setRetired(plant: Plant, retired: { at: string; note: RetireNote } | null) {
    await run(`plant:${plant.id}`, async () => {
      await patchRetired(plant.id, retired);
      setRetireDraft(null);
      if (retired) {
        if (settingsPlantId === plant.id) setSettingsPlantId(null);
        setUndoStack((prev) => [...prev, { kind: "retire", label: `${plant.name} 정리`, plantId: plant.id }]);
      }
    });
  }

  /** 머리의 되돌리기. 방금 한 번 눌러 남긴 것을 묻지 않고 무른다. 또 누르면 그 앞의 것. */
  async function undoLast() {
    const item = lastUndo;
    if (!item) return;
    await run("undo", async () => {
      if (item.kind === "water") {
        await fetchJson<{ deleted: WateringLog }>(`/api/watering-logs/${item.log.id}`, { method: "DELETE" });
        setLogs((prev) => prev.filter((log) => log.id !== item.log.id));
      } else if (item.kind === "care") {
        await fetchJson<{ deleted: { id: string } }>(`/api/plant-photos/${item.photo.id}`, { method: "DELETE" });
        removeRecord(item.photo.id);
        bumpRecordCount(recordKeyOf(item.photo.plant_id), -1);
      } else {
        await patchRetired(item.plantId, null);
      }
      setUndoStack((prev) => prev.filter((entry) => entry !== item));
      setFlash(`${item.label} 되돌림`);
    });
  }

  /** 완전히 지우기. 키웠던 식물 상세에서 두 번 눌러야 온다(서버도 정리한 식물만 받는다). */
  async function purgePlant(plant: Plant) {
    await run(`plant:${plant.id}`, async () => {
      await fetchJson<{ deleted: Plant }>(`/api/plants/${plant.id}`, { method: "DELETE" });
      setPlants((prev) => prev.filter((item) => item.id !== plant.id));
      setPurgeId(null);
      setSelectedPlantId("");
      if (settingsPlantId === plant.id) setSettingsPlantId(null);
      // 사진은 DB에서 함께 지워지므로 화면에서도 같이 치운다.
      // 남겨두면 열 때마다 404가 나는 유령 카드가 된다.
      setPhotos((prev) => prev.filter((item) => item.plant_id !== plant.id));
      setRecordView((prev) => (prev?.photo?.plant_id === plant.id ? null : prev));
    });
  }

  /** 헤더의 달력 버튼. 숨겨둔 날짜 입력의 브라우저 달력을 연다. */
  function openDatePicker() {
    const input = dateInputRef.current;
    if (!input) return;
    // showPicker는 크롬·사파리 16+에서 되고, 안 되는 곳은 포커스+클릭으로 연다.
    if ("showPicker" in input) {
      try {
        (input as HTMLInputElement & { showPicker: () => void }).showPicker();
        return;
      } catch {
        // 사용자 동작 밖이거나 미지원이면 아래로
      }
    }
    input.focus();
    input.click();
  }

  /**
   * 관리판 카드의 돌봄 단추. 고른 날짜에 '분갈이' 같은 한 낱말 기록을 바로 남긴다.
   * 기록 탭과 같은 곳(plant_photos)에 들어가므로 나중에 열어 사진·메모를 붙일 수 있다.
   */
  async function quickCare(plant: Plant, kind: CareKind, date: string) {
    await run(`care:${plant.id}`, async () => {
      const data = await fetchJson<{ photo: PlantPhoto }>("/api/plant-photos", {
        method: "POST",
        body: JSON.stringify({ plant_id: plant.id, note: kind, captured_at: date }),
      });
      upsertRecord(data.photo);
      bumpRecordCount(recordKeyOf(data.photo.plant_id), 1);
      setUndoStack((prev) => [...prev, { kind: "care", label: `${plant.name} ${kind}`, photo: data.photo }]);
    });
  }

  /** 방금 누른 돌봄 단추를 무른다. 낱말만 있는 기록일 때만 여기로 온다(묻지 않고 지운다). */
  async function cancelCare(photo: PlantPhoto) {
    await run(`care:${photo.plant_id}`, async () => {
      await fetchJson<{ deleted: { id: string } }>(`/api/plant-photos/${photo.id}`, { method: "DELETE" });
      removeRecord(photo.id);
      bumpRecordCount(recordKeyOf(photo.plant_id), -1);
    });
  }

  /** 관리판 카드의 사진 단추. 숨겨 둔 파일 입력을 그 자리에서 연다(폰에서는 카메라·앨범 고르기). */
  function pickQuickPhoto(plant: Plant) {
    quickTarget.current = { plantId: plant.id, date: waterDate, note: careMode ?? "" };
    quickFileRef.current?.click();
  }

  /** 고른 사진을 줄여 기록 창에 얹어 연다. 지난 사진이면 날짜를 찍은 날로 맞춘다. */
  async function onQuickFile(file: File | null) {
    const target = quickTarget.current;
    quickTarget.current = null;
    if (!file || !target) return;
    await run("record-prepare", async () => {
      try {
        const prepared = await preparePhoto(file);
        const shot = await readPhotoDate(file).catch(() => null);
        const fromPhoto = Boolean(shot && shot <= today && shot !== target.date);
        openNewRecord({
          plantId: target.plantId,
          capturedAt: fromPhoto ? (shot as string) : target.date,
          note: target.note,
          pending: { ...prepared, name: file.name },
          dateHint: fromPhoto ? shotHint(shot as string) : "",
        });
      } finally {
        if (quickFileRef.current) quickFileRef.current.value = "";
      }
    });
  }

  /** 대시보드에서 식물을 고르면 그 식물의 분석·기록 화면으로 넘어간다. */
  // 폰의 뒤로 가기: 열린 창 → 식물 상세 → 다른 탭 순으로 닫고, 관리판에서 한 번 더 누르면 나간다.
  backRef.current = () => {
    if (recordView) {
      setRecordView(null);
      return true;
    }
    if (dayOpen) {
      setDayOpen(false);
      return true;
    }
    if (activeTab === "analysis" && selectedPlantId) {
      setSelectedPlantId("");
      if (detailFromRef.current !== "analysis") setActiveTab(detailFromRef.current);
      return true;
    }
    if (activeTab !== "dashboard") {
      setActiveTab("dashboard");
      return true;
    }
    return false;
  };

  useEffect(() => {
    // 기록 한 칸을 미리 쌓아 두고, 뒤로 가기가 그 칸을 쓰면 닫을 것을 닫은 뒤 다시 쌓는다.
    window.history.pushState({ sf: true }, "");
    const onPop = () => {
      if (backRef.current()) window.history.pushState({ sf: true }, "");
      else window.history.back();
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  function openPlantAnalysis(plantId: string) {
    detailFromRef.current = activeTab;
    setDetailView("info");
    setSelectedPlantId(plantId);
    setActiveTab("analysis");
  }

  async function quickWater(plant: PlantModel) {
    await waterPlantOn(plant, waterDate);
  }

  /** 그 날짜로 급수 기록을 남긴다. 관리판과 캘린더 팝업이 함께 쓴다. */
  async function waterPlantOn(plant: PlantModel, date: string) {
    await run(`water:${plant.id}`, async () => {
      const data = await fetchJson<{ log: WateringLog }>("/api/watering-logs", {
        method: "POST",
        body: JSON.stringify({
          plant_name: plant.name,
          watered_at: date,
          // 어디서 눌렀는지는 기록할 값이 아니다. 메모는 사용자가 쓴 것만 남긴다.
          memo: "",
        }),
      });
      setLogs((prev) => [data.log, ...prev]);
      setUndoStack((prev) => [...prev, { kind: "water", label: `${plant.name} 급수`, log: data.log }]);
    });
  }

  /** 팝업에서 식물 하나를 눌렀을 때. 안 준 날이면 남기고, 준 날이면 취소한다. */
  async function toggleWaterOn(plant: PlantModel, date: string) {
    const watered = plant.logs.some((log) => log.watered_at.slice(0, 10) === date);
    if (watered) await cancelWateringOn(plant, date);
    else await waterPlantOn(plant, date);
  }

  async function deleteWateringLog(log: WateringLog) {
    const ok = window.confirm(`${log.watered_at.slice(0, 10)} ${log.plant_name} 급수 기록을 취소할까요?`);
    if (!ok) return;

    await run(`log:${log.id}`, async () => {
      await fetchJson<{ deleted: WateringLog }>(`/api/watering-logs/${log.id}`, { method: "DELETE" });
      setLogs((prev) => prev.filter((item) => item.id !== log.id));
    });
  }

  async function cancelWateringOn(plant: PlantModel, date: string) {
    // watered_at은 날짜뿐이라 정렬만으로는 같은 날 안에서 순서가 정해지지 않는다.
    // 그대로 두면 자동급수가 있고 사용자가 수동으로 한 번 더 준 경우,
    // "취소"가 방금 누른 수동 기록이 아니라 이른 시각의 자동급수 기록을 지웠다.
    const sameDayLogs = plant.logs.filter((log) => log.watered_at.slice(0, 10) === date);
    const target = sameDayLogs.reduce<WateringLog | null>(
      (latest, log) =>
        !latest || String(log.created_at ?? "") > String(latest.created_at ?? "") ? log : latest,
      null,
    );

    if (!target) {
      window.alert(`${date}에 취소할 급수 기록이 없습니다.`);
      return;
    }
    await deleteWateringLog(target);
  }

  async function loadAdvice(plantId: string) {
    const data = await fetchJson<{ advice: PlantAdvice[] }>(
      `/api/plant-advice?plant_id=${encodeURIComponent(plantId)}`,
    );
    setAdvicePlantId((current) => {
      if (current === plantId) setAdviceRows(data.advice);
      return current;
    });
  }

  /** 자리 옮기기(창가↔실내). 옮긴 날은 오늘로 남는다. 실내 급수 간격이 이 날부터 다시 잡힌다. */
  async function moveSpot(plant: Plant, room: Room) {
    const data = await fetchJson<{ plant: Pick<Plant, "id" | "location" | "location_since" | "room"> }>(`/api/plants/${plant.id}`, {
      method: "PATCH",
      body: JSON.stringify({ room }),
    });
    setPlants((prev) =>
      prev.map((item) =>
        item.id === plant.id
          ? { ...item, location: data.plant.location, location_since: data.plant.location_since, room: data.plant.room }
          : item,
      ),
    );
  }

  /** 맞음/틀림. 이미 누른 것을 다시 누르면 지운다. 다음 번 Claude가 이 평가를 읽는다. */
  async function rateAdvice(row: PlantAdvice, feedback: "good" | "bad") {
    const next = row.feedback === feedback ? null : feedback;
    const data = await fetchJson<{ advice: PlantAdvice }>(`/api/plant-advice/${row.id}`, {
      method: "PATCH",
      body: JSON.stringify({ feedback: next }),
    });
    setAdviceRows((rows) => rows.map((item) => (item.id === data.advice.id ? data.advice : item)));
  }

  async function loadEntries(plantId: string) {
    const data = await fetchJson<{ photos: PlantPhoto[] }>(
      `/api/plant-photos?plant_id=${encodeURIComponent(plantId)}`,
    );
    // 늦게 온 응답이 다른 식물의 목록을 덮어쓰지 않게 한다.
    setEntriesPlantId((current) => {
      if (current === plantId) setEntries(data.photos);
      return current;
    });
  }

  /** 기록 하나가 생기거나 바뀌었을 때, 그 기록이 보이는 목록(전체·식물 정보·모아보기 필터)을 함께 맞춘다. */
  function upsertRecord(photo: PlantPhoto) {
    setPhotos((prev) => sortEntries([photo, ...prev.filter((item) => item.id !== photo.id)]));
    setEntriesPlantId((current) => {
      setEntries((prev) => {
        const rest = prev.filter((item) => item.id !== photo.id);
        return photo.plant_id && photo.plant_id === current ? sortEntries([photo, ...rest]) : rest;
      });
      return current;
    });
    setFilteredKey((current) => {
      setFilteredRecords((prev) => {
        const rest = prev.filter((item) => item.id !== photo.id);
        return current !== null && recordKeyOf(photo.plant_id) === current ? sortEntries([photo, ...rest]) : rest;
      });
      return current;
    });
  }

  function removeRecord(id: string) {
    setPhotos((prev) => prev.filter((item) => item.id !== id));
    setEntries((prev) => prev.filter((item) => item.id !== id));
    setFilteredRecords((prev) => prev.filter((item) => item.id !== id));
    setRecordView((prev) => (prev?.photo?.id === id ? null : prev));
  }

  function bumpRecordCount(key: string, delta: number) {
    setRecordCounts((prev) => ({ ...prev, [key]: Math.max(0, (prev[key] ?? 0) + delta) }));
  }

  async function deleteRecord(photo: PlantPhoto) {
    const who = photo.plant_name ? `${photo.plant_name}의 ` : "";
    const ok = window.confirm(`${who}${photo.captured_at} 기록을 삭제할까요?`);
    if (!ok) return;

    await run(`photo:${photo.id}`, async () => {
      await fetchJson<{ deleted: { id: string } }>(`/api/plant-photos/${photo.id}`, { method: "DELETE" });
      removeRecord(photo.id);
      bumpRecordCount(recordKeyOf(photo.plant_id), -1);
      if (photo.has_image) setRecordStats((prev) => (prev ? { ...prev, photos: Math.max(0, prev.photos - 1) } : prev));
    });
  }

  /** 기록을 연다. 사진이 있으면 원본을 따로 받아 크게 보여 주고, 아래에서 바로 고칠 수 있다. */
  function openRecord(photo: PlantPhoto) {
    setRecordView({
      photo,
      imageUrl: null,
      status: photo.has_image ? "loading" : "none",
      draft: { plantId: photo.plant_id ?? "", note: photo.note, capturedAt: photo.captured_at },
      pending: null,
      removeImage: false,
      error: "",
      dateAuto: false,
      dateHint: "",
    });
    if (photo.has_image) loadRecordImage(photo);
  }

  /** 새 기록을 같은 창으로 연다. 어디서 눌렀는지에 따라 식물·날짜·사진이 미리 들어온다. */
  function openNewRecord(init: {
    plantId?: string;
    capturedAt?: string;
    note?: string;
    pending?: { image: string; thumb: string; name: string } | null;
    dateHint?: string;
  }) {
    setRecordView({
      photo: null,
      imageUrl: null,
      status: "none",
      draft: { plantId: init.plantId ?? "", note: init.note ?? "", capturedAt: init.capturedAt ?? today },
      pending: init.pending ?? null,
      removeImage: false,
      error: "",
      // 사진을 이미 얹어 들어왔으면 날짜도 그때 정해졌다.
      dateAuto: !init.pending,
      dateHint: init.dateHint ?? "",
    });
  }

  async function loadRecordImage(photo: PlantPhoto) {
    setRecordView((prev) => (prev?.photo?.id === photo.id ? { ...prev, status: "loading" } : prev));
    await run(`photo-open:${photo.id}`, async () => {
      try {
        const data = await fetchJson<{ image_url: string }>(`/api/plant-photos/${photo.id}`);
        // 여는 도중 다른 기록으로 넘어갔으면 늦게 온 응답으로 덮어쓰지 않는다.
        setRecordView((prev) =>
          prev?.photo?.id === photo.id ? { ...prev, imageUrl: data.image_url, status: "ready" } : prev,
        );
      } catch (error) {
        // 실패를 알리지 않으면 "불러오는 중"에서 영원히 멈춘 것처럼 보인다.
        setRecordView((prev) => (prev?.photo?.id === photo.id ? { ...prev, status: "error" } : prev));
        // 이미 지워진 기록이면 목록에서도 치운다.
        if (error instanceof Error && /찾을 수 없습니다/.test(error.message)) removeRecord(photo.id);
      }
    });
  }

  async function onRecordFileChange(file: File | null) {
    if (!file) return;
    await run("record-prepare", async () => {
      try {
        const prepared = await preparePhoto(file);
        // 새 기록이고 날짜를 손대지 않았으면, 지난 사진은 찍은 날로 맞춘다.
        const shot = await readPhotoDate(file).catch(() => null);
        setRecordView((prev) => {
          if (!prev) return prev;
          const next = { ...prev, pending: { ...prepared, name: file.name }, removeImage: false, error: "" };
          if (!prev.photo && prev.dateAuto && shot && shot <= today && shot !== prev.draft.capturedAt) {
            return { ...next, draft: { ...prev.draft, capturedAt: shot }, dateHint: shotHint(shot) };
          }
          return next;
        });
      } finally {
        if (recordFileRef.current) recordFileRef.current.value = "";
      }
    });
  }

  function recordDirty(view: NonNullable<typeof recordView>) {
    const { photo, draft } = view;
    // 새 기록은 사진이나 메모 가운데 하나만 있으면 남길 수 있다.
    if (!photo) return view.pending !== null || draft.note.trim() !== "";
    return (
      view.pending !== null ||
      view.removeImage ||
      draft.note.trim() !== photo.note ||
      draft.capturedAt !== photo.captured_at ||
      (draft.plantId || null) !== photo.plant_id
    );
  }

  async function saveRecord(event: FormEvent) {
    event.preventDefault();
    const view = recordView;
    if (!view || !recordDirty(view)) return;
    const { photo, draft } = view;
    const note = draft.note.trim();
    const willHaveImage = view.pending ? true : view.removeImage ? false : Boolean(photo?.has_image);
    const fail = (message: string) =>
      setRecordView((prev) => (prev && prev.photo?.id === photo?.id ? { ...prev, error: message } : prev));

    if (!willHaveImage && !note) return fail("메모를 쓰거나 사진을 넣어주세요.");
    if (!draft.capturedAt) return fail("날짜를 골라주세요.");
    if (draft.capturedAt > today) return fail("날짜는 오늘까지만");

    if (!photo) {
      await run("record-save:new", async () => {
        try {
          const data = await fetchJson<{ photo: PlantPhoto }>("/api/plant-photos", {
            method: "POST",
            body: JSON.stringify({
              plant_id: draft.plantId || null,
              image_url: view.pending?.image ?? null,
              thumb_url: view.pending?.thumb ?? null,
              note,
              captured_at: draft.capturedAt,
            }),
          });
          // 같은 기준으로 정렬해 넣는다. 무조건 앞에 붙이면 과거 날짜 사진이 가장 최신처럼 보인다.
          upsertRecord(data.photo);
          bumpRecordCount(recordKeyOf(data.photo.plant_id), 1);
          if (data.photo.has_image) setRecordStats((prev) => (prev ? { ...prev, photos: prev.photos + 1 } : prev));
          // 모아보기가 다른 식물을 보고 있으면 방금 남긴 기록이 안 보인다. 그 식물로 맞춘다.
          if (recordFilter && recordFilter !== recordKeyOf(data.photo.plant_id)) {
            setRecordFilter(recordKeyOf(data.photo.plant_id));
          }
          setRecordView(null);
          setFlash(`${data.photo.plant_name ?? "공통"} 기록 저장`);
        } catch (error) {
          fail(error instanceof Error ? error.message : "저장하지 못했습니다.");
          throw error;
        }
      });
      return;
    }

    // 바뀐 칸만 보낸다.
    const body: Record<string, unknown> = {};
    if ((draft.plantId || null) !== photo.plant_id) body.plant_id = draft.plantId || null;
    if (note !== photo.note) body.note = note;
    if (draft.capturedAt !== photo.captured_at) body.captured_at = draft.capturedAt;
    if (view.pending) {
      body.image_url = view.pending.image;
      body.thumb_url = view.pending.thumb;
    } else if (view.removeImage) {
      body.remove_image = true;
    }

    await run(`record-save:${photo.id}`, async () => {
      try {
        const data = await fetchJson<{ photo: PlantPhoto }>(`/api/plant-photos/${photo.id}`, {
          method: "PATCH",
          body: JSON.stringify(body),
        });
        upsertRecord(data.photo);
        if (recordKeyOf(data.photo.plant_id) !== recordKeyOf(photo.plant_id)) {
          bumpRecordCount(recordKeyOf(photo.plant_id), -1);
          bumpRecordCount(recordKeyOf(data.photo.plant_id), 1);
        }
        if (data.photo.has_image !== photo.has_image) {
          setRecordStats((prev) =>
            prev ? { ...prev, photos: Math.max(0, prev.photos + (data.photo.has_image ? 1 : -1)) } : prev,
          );
        }
        setRecordView(null);
      } catch (error) {
        fail(error instanceof Error ? error.message : "저장하지 못했습니다.");
        throw error;
      }
    });
  }

  async function deleteDayMemo(memo: DayMemo) {
    const ok = window.confirm("이 메모를 삭제할까요?");
    if (!ok) return;

    await run(`memo:${memo.id}`, async () => {
      await fetchJson<{ deleted: DayMemo }>(`/api/day-memos/${memo.id}`, { method: "DELETE" });
      setMemos((prev) => prev.filter((item) => item.id !== memo.id));
    });
  }

  /** 급수 탭에서는 표의 한 줄이, 예전 설정 모달에서는 패널이 입력 묶음이다. */
  function readAutomationInputs(plant: Plant, target: HTMLElement) {
    const panel = target.closest(".automation-grid, tr");
    const readNumber = (name: string, fallback: number, min: number, max: number) => {
      const input = panel?.querySelector<HTMLInputElement>(`input[name="${name}"]`);
      // 빈 칸이면 Number("")가 0이 되어 DB 제약을 위반하던 문제가 있어 명시적으로 걸러낸다.
      const raw = input?.value.trim();
      const parsed = raw ? Number(raw) : NaN;
      const value = Number.isFinite(parsed) ? parsed : fallback;
      // 급수 초·쿨다운·하루 최대는 DB가 정수 칼럼이다. 소수를 그대로 보내면 저장이 깨진다.
      const whole = name === "moisture_min_pct" ? value : Math.round(value);
      return Math.min(max, Math.max(min, whole));
    };

    return {
      panel,
      values: {
        moisture_min_pct: readNumber("moisture_min_pct", plant.moisture_min_pct ?? 30, ...MOISTURE_RANGE),
        watering_seconds: readNumber("watering_seconds", plant.watering_seconds ?? 5, ...SECONDS_RANGE),
        cooldown_hours: readNumber("cooldown_hours", plant.cooldown_hours ?? 12, ...COOLDOWN_RANGE),
        max_runs_per_day: readNumber("max_runs_per_day", plant.max_runs_per_day ?? 2, ...MAX_RUNS_RANGE),
      },
    };
  }

  /**
   * 저장한 값을 입력칸에 되쓴다. 칸을 비우고 저장하면 이전 값이 그대로 남는데,
   * 화면은 빈 칸이라 사용자는 지워진 줄 알았다.
   */
  function writeBackAutomationInputs(panel: Element | null, values: Record<string, number>) {
    Object.entries(values).forEach(([name, value]) => {
      const input = panel?.querySelector<HTMLInputElement>(`input[name="${name}"]`);
      if (input) input.value = String(value);
    });
  }

  /**
   * 켜기·끄기도 그 줄에 적어둔 값을 함께 보낸다.
   * 값만 바꾸고 켜기를 누르면 줄이 다시 그려지며 타이핑한 값이 조용히 사라졌다.
   */
  async function toggleAutomation(plant: Plant, target: HTMLElement) {
    const { panel, values } = readAutomationInputs(plant, target);
    await run(`auto:${plant.id}`, async () => {
      await updateAutomation(plant, { enabled: !plant.automation_enabled, ...values });
      writeBackAutomationInputs(panel, values);
    });
  }

  async function updateAutomation(
    plant: Plant,
    overrides: Partial<{
      enabled: boolean;
      pump_device_id: string;
      moisture_min_pct: number;
      watering_seconds: number;
      cooldown_hours: number;
      max_runs_per_day: number;
    }>,
  ) {
    const enabled = overrides.enabled ?? plant.automation_enabled ?? true;
    const balcony = "베란다";
    const config = await fetchJson<{ config: Partial<Plant> }>(`/api/plants/${plant.id}/automation`, {
      method: "PUT",
      body: JSON.stringify({
        enabled,
        pump_device_id:
          overrides.pump_device_id ?? plant.pump_device_id ?? (plant.location === balcony ? "pump-balcony-01" : "pump-living-01"),
        moisture_min_pct: overrides.moisture_min_pct ?? plant.moisture_min_pct ?? 30,
        watering_seconds: overrides.watering_seconds ?? plant.watering_seconds ?? 5,
        cooldown_hours: overrides.cooldown_hours ?? plant.cooldown_hours ?? 12,
        max_runs_per_day: overrides.max_runs_per_day ?? plant.max_runs_per_day ?? 2,
      }),
    });

    setPlants((prev) =>
      prev.map((item) =>
        item.id === plant.id ? { ...item, ...config.config, automation_enabled: enabled } : item,
      ),
    );
  }

  async function saveAutomationFromPanel(plant: Plant, target: HTMLElement, notify = true) {
    const { panel, values } = readAutomationInputs(plant, target);

    await run(`auto:${plant.id}`, async () => {
      await updateAutomation(plant, values);
      writeBackAutomationInputs(panel, values);
      if (notify) window.alert("자동급수 설정을 저장했습니다.");
    });
  }

  /** 급수 탭의 일괄 설정. 같은 기준을 모든 식물에 한 번에 넣는다. */
  async function applyBulkAutomation(event: FormEvent) {
    event.preventDefault();
    const form = event.currentTarget as HTMLFormElement;
    const readNumber = (name: string, fallback: number, min: number, max: number) => {
      const input = form.querySelector<HTMLInputElement>(`input[name="${name}"]`);
      const raw = input?.value.trim();
      const parsed = raw ? Number(raw) : NaN;
      const value = Number.isFinite(parsed) ? parsed : fallback;
      const whole = name === "moisture_min_pct" ? value : Math.round(value);
      return Math.min(max, Math.max(min, whole));
    };

    const values = {
      moisture_min_pct: readNumber("moisture_min_pct", 30, ...MOISTURE_RANGE),
      watering_seconds: readNumber("watering_seconds", 5, ...SECONDS_RANGE),
      cooldown_hours: readNumber("cooldown_hours", 12, ...COOLDOWN_RANGE),
      max_runs_per_day: readNumber("max_runs_per_day", 2, ...MAX_RUNS_RANGE),
    };

    const targets = model;
    if (!targets.length) return;
    const ok = window.confirm(
      `${targets.length}종 전부에 같은 급수 설정을 넣습니다.\n` +
        `수분 ${values.moisture_min_pct}% 미만 · ${values.watering_seconds}초 · ` +
        `다음 급수까지 ${values.cooldown_hours}시간 · 하루 ${values.max_runs_per_day}회`,
    );
    if (!ok) return;

    await run("bulk-auto", async () => {
      // 하나라도 실패하면 어디까지 됐는지 알려야 한다. 순서대로 보내고 실패를 모은다.
      const failed: string[] = [];
      for (const plant of targets) {
        try {
          await updateAutomation(plant, values);
          // 한 줄 반영될 때마다 표시해야, 루프 도중 도착한 전체 새로고침이
          // 앞서 저장한 식물들을 예전 값으로 되돌리지 않는다.
          mutationCount.current += 1;
        } catch {
          failed.push(plant.name);
        }
      }
      window.alert(
        failed.length
          ? `${targets.length - failed.length}종 적용, ${failed.length}종 실패: ${failed.join(", ")}`
          : `${targets.length}종에 적용했습니다.`,
      );
    });
  }

  async function queuePumpTest(plant: Plant) {
    await run(`pump:${plant.id}`, async () => {
      await fetchJson<{ command: unknown }>("/api/pump-commands", {
        method: "POST",
        body: JSON.stringify({
          plant_id: plant.id,
          plant_name: plant.name,
          location: plant.location,
          pump_device_id: plant.pump_device_id ?? "pump-balcony-01",
          watering_seconds: 5,
        }),
      });
      window.alert("펌프 테스트를 보냈습니다. 30초 안에 펌프가 5초 동안 돕니다.");
    });
  }

  async function connectSoilSensor(plant: Plant, sensorDeviceId: string) {
    await run(`sensor:${plant.id}`, async () => {
      const enabled = Boolean(sensorDeviceId);
      const data = await fetchJson<{ config: Partial<Plant> }>(`/api/plants/${plant.id}/sensor`, {
        method: "PUT",
        body: JSON.stringify({ soil_sensor_enabled: enabled, soil_sensor_device_id: sensorDeviceId }),
      });

      setPlants((prev) =>
        prev.map((item) =>
          item.id === plant.id
            ? {
                ...item,
                soil_sensor_enabled: Boolean(data.config.soil_sensor_enabled),
                soil_sensor_device_id: (data.config.soil_sensor_device_id as string | null) ?? null,
              }
            : sensorDeviceId && item.soil_sensor_device_id === sensorDeviceId
              ? { ...item, soil_sensor_enabled: false }
              : item,
        ),
      );
    });
  }

  // 식물 탭에서 보고 있는 식물의 기록을 불러온다.
  useEffect(() => {
    if (activeTab !== "analysis" || !selectedPlant) return;
    if (entriesPlantId === selectedPlant.id) return;

    const plantId = selectedPlant.id;
    setEntriesPlantId(plantId);
    setEntries([]);
    run(`entries:${plantId}`, () => loadEntries(plantId));
  }, [activeTab, selectedPlant?.id, entriesPlantId]);

  useEffect(() => {
    if (activeTab !== "analysis" || !selectedPlant) return;
    if (advicePlantId === selectedPlant.id) return;

    const plantId = selectedPlant.id;
    setAdvicePlantId(plantId);
    setAdviceRows([]);
    run(`advice:${plantId}`, () => loadAdvice(plantId));
  }, [activeTab, selectedPlant?.id, advicePlantId]);

  const allGaps = selectedPlant ? wateringGaps(selectedPlant.logs) : [];
  // 최근 것만 그린다. 다 그리면 옆으로 넘치고 막대가 실처럼 가늘어진다.
  const MAX_BARS = 20;
  // 최근 것이 먼저 보이게 왼쪽부터 최신순으로 늘어놓는다.
  const analysisGaps = allGaps.slice(-MAX_BARS).reverse();
  const hiddenGaps = allGaps.length - analysisGaps.length;
  /**
   * 화면에 걸어도 되는 기록. 식물을 바꾼 직후 한 프레임 동안 앞 식물의 기록이
   * 새 식물 이름 아래 그려지던 것을 막는다. 효과는 그리고 난 뒤에 돈다.
   */
  const ownedEntries = selectedPlant && entriesPlantId === selectedPlant.id ? entries : [];
  const ownedAdvice = selectedPlant && advicePlantId === selectedPlant.id ? adviceRows : [];

  // 기록 탭 모아보기: 고른 식물이 있으면 그 식물만 따로 받은 목록, 없으면 최신 전체.
  const shownRecords = recordFilter ? (filteredKey === recordFilter ? filteredRecords : []) : photos;
  const recordTotal = Object.values(recordCounts).reduce((sum, n) => sum + n, 0) || photos.length;
  const recordFilterOptions = useMemo(() => {
    const nameOf = new Map(allModel.map((plant) => [plant.id, plant.name]));
    const options = Object.entries(recordCounts)
      .filter(([key, n]) => n > 0 && (key === "none" || nameOf.has(key)))
      .map(([key, n]) => ({ key, n, label: key === "none" ? "공통" : (nameOf.get(key) as string) }));
    // 기록이 아직 없는 식물을 골라 들어온 경우에도 칸이 보이게 한다.
    if (recordFilter && !options.some((option) => option.key === recordFilter)) {
      const label = recordFilter === "none" ? "공통" : nameOf.get(recordFilter);
      if (label) options.push({ key: recordFilter, n: 0, label });
    }
    return options.sort((a, b) => a.label.localeCompare(b.label, "ko"));
  }, [recordCounts, allModel, recordFilter]);
  const maxGap = Math.max(1, ...analysisGaps.map((item) => item.gap));

  // 기록 탭은 달마다 묶어 보인다. 목록이 이미 최신순이라 앞에서부터 끊으면 된다.
  const recordMonths: Array<{ month: string; items: PlantPhoto[] }> = [];
  for (const photo of shownRecords) {
    const month = photo.captured_at.slice(0, 7);
    const last = recordMonths[recordMonths.length - 1];
    if (last && last.month === month) last.items.push(photo);
    else recordMonths.push({ month, items: [photo] });
  }

  // 식물 상세의 '마지막 분갈이' 같은 줄. 기록이 최신순이라 처음 걸리는 것이 마지막에 한 것이다.
  // 식물 상세의 돌봄 일지: 급수와 돌봄마다 언제 했는지 최신순으로 한 줄씩.
  const careLog: Array<{ kind: CareKind | "급수"; days: Array<{ date: string; entry: PlantPhoto | null }> }> = [];
  if (selectedPlant) {
    const watered = Array.from(new Set(selectedPlant.logs.map((log) => log.watered_at.slice(0, 10)))).sort().reverse();
    careLog.push({ kind: "급수", days: watered.map((date) => ({ date, entry: null })) });
    for (const kind of CARE_KINDS) {
      const days = ownedEntries
        .filter((entry) => careOf(entry.note) === kind)
        .map((entry) => ({ date: entry.captured_at.slice(0, 10), entry }));
      if (days.length) careLog.push({ kind, days });
    }
  }

  /**
   * 기록 한 장. 기록 탭(식물 이름이 제목)과 식물 상세(날짜가 제목)가 같은 모양을 쓴다.
   * 사진이 없으면 돌봄 그림을, 그것도 아니면 메모 글을 사진 자리에 크게 둔다.
   */
  const recordCard = (photo: PlantPhoto, index: number, withName: boolean) => {
    const kind = careOf(photo.note);
    const hasImage = photo.has_image && Boolean(photo.thumb_url);
    const who = photo.plant_name ?? "공통";
    return (
      <figure className="photo-card record-card" key={photo.id} style={{ "--i": index } as React.CSSProperties}>
        <button type="button" className="record-open" title="크게 보기 · 고치기" onClick={() => openRecord(photo)}>
          {hasImage ? (
            <span className="photo-thumb">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={photo.thumb_url as string}
                alt={`${who} ${photo.captured_at}`}
                loading="lazy"
                onError={(event) => {
                  // 깨진 이미지는 alt 글자가 칸을 넘어 줄을 흐트러뜨린다.
                  event.currentTarget.style.display = "none";
                }}
              />
              {kind && <span className="thumb-care"><CareArt kind={kind} /></span>}
            </span>
          ) : kind ? (
            <span className="photo-thumb note-only care-only"><CareArt kind={kind} /></span>
          ) : (
            <span className="photo-thumb note-only text-only"><span>{photo.note}</span></span>
          )}
          <span className="record-caption">
            <span className="photo-caption-main">
              {withName ? (
                <strong className={photo.plant_id ? "" : "muted-name"}>{who}</strong>
              ) : (
                <strong>{shortDate(photo.captured_at)}</strong>
              )}
              <span className="meta" title={photo.captured_at}>
                {withName ? shortDate(photo.captured_at) : photo.captured_at.slice(0, 4)}
              </span>
            </span>
            {/* 메모 글을 사진 자리에 이미 크게 쓴 카드는 아래에 또 쓰지 않는다. */}
            {photo.note && (hasImage || kind) && <span className="record-note">{photo.note}</span>}
          </span>
        </button>
      </figure>
    );
  };

  return (
    <main className="shell">
      <header className="topbar">
        <div className="wrap topbar-inner">
          <div className="brand">
            <div className="eyebrow">
              <Sprout size={16} />
              Hortus Domesticus
            </div>
            <h1>J&rsquo;s Smart Farm</h1>
          </div>
          <div className="instruments">
            <div className="inst-main">
              {/* 집계(물 줘야 할 것). 날짜 왼쪽에 둔다 — 사용자 요청. 낱말이 어색해 라틴 낱말. 0 은 흐리게. */}
              <div className="tally">
                <span className={`tally-item late${overdue ? "" : " zero"}`} title={`늦음: ${listPlantNames(dangerPlants)}`}>
                  <b>{overdue}</b>
                  <em>Late</em>
                </span>
                <span className={`tally-item today${dueToday ? "" : " zero"}`} title={`오늘: ${listPlantNames(todayPlants)}`}>
                  <b>{dueToday}</b>
                  <em>Today</em>
                </span>
                <span className={`tally-item soon${soon ? "" : " zero"}`} title={`이틀 안: ${listPlantNames(soonPlants)}`}>
                  <b>{soon}</b>
                  <em>Soon</em>
                </span>
                <span
                  className={`tally-item done${wateredToday ? "" : " zero"}`}
                  title={`오늘 준 기록 ${wateredToday}건 · 모두 ${model.length}종`}
                >
                  <b>{wateredToday}</b>
                  <em>Done</em>
                </span>
              </div>

              {/* 물 준 날짜. ‹ ›로 하루씩, 날짜를 누르면 달력. 브라우저에 붙은 뒤에만 그려
                  서버 시계(UTC)로 그린 날짜가 잠깐 보이지 않게 한다. */}
              {mounted && (
                <div className={`date-chip ${waterDate === today ? "" : "past"}`} title="급수 날짜">
                  <button
                    type="button"
                    className="date-step"
                    onClick={() => setWaterDate(addDays(waterDate, -1))}
                    aria-label="하루 전"
                  >
                    <ChevronLeft size={16} />
                  </button>
                  <button type="button" className="date-label" onClick={openDatePicker} aria-label="달력에서 날짜 고르기">
                    <span className="date-label-abs">
                      {monthDay(waterDate)} ({weekdayOf(waterDate)})
                    </span>
                  </button>
                  <button
                    type="button"
                    className="date-step"
                    disabled={waterDate >= today}
                    onClick={() => setWaterDate(addDays(waterDate, 1))}
                    aria-label="하루 뒤"
                  >
                    <ChevronRight size={16} />
                  </button>
                  <input
                    ref={dateInputRef}
                    className="date-hidden"
                    type="date"
                    max={today}
                    value={waterDate}
                    tabIndex={-1}
                    aria-hidden="true"
                    onChange={(event) => setWaterDate(event.target.value || today)}
                  />
                </div>
              )}
            </div>

            <div className="inst-tools">
              <button
                type="button"
                className="tool-btn"
                onClick={undoLast}
                disabled={!lastUndo || isBusy("undo")}
                title={lastUndo ? `${lastUndo.label} 되돌리기` : "되돌리기"}
                aria-label="되돌리기"
              >
                <Undo2 size={17} />
              </button>
              <button type="button" className="tool-btn" onClick={loadAll} disabled={loading} title="새로고침" aria-label="새로고침">
                <RefreshCw size={16} />
              </button>
            </div>
          </div>
        </div>
      </header>

      <div className="wrap layout">
        <aside className="sidenav">
          <button className={`navitem ${activeTab === "dashboard" ? "active" : ""}`} onClick={() => setActiveTab("dashboard")}>
            <Leaf size={17} /> 관리판
          </button>
          <button className={`navitem ${activeTab === "analysis" ? "active" : ""}`} onClick={() => setActiveTab("analysis")}>
            <Sprout size={17} /> 식물
          </button>
          <button className={`navitem ${activeTab === "photos" ? "active" : ""}`} onClick={() => setActiveTab("photos")}>
            <StickyNote size={17} /> 기록
          </button>
          <button className={`navitem ${activeTab === "water" ? "active" : ""}`} onClick={() => setActiveTab("water")}>
            <Droplets size={17} /> 급수
          </button>

          <div className="sidenav-plate" aria-hidden="true">
            <svg viewBox="0 0 96 130" fill="none" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" strokeLinejoin="round">
              <path d="M48 128 C48 100 48 70 50 22" />
              <path d="M49 96 C38 94 28 88 26 76 C38 78 47 86 49 96Z" />
              <path d="M31 84 L40 89 M30 80 L38 85" />
              <path d="M50 78 C61 76 71 70 73 58 C61 60 52 68 50 78Z" />
              <path d="M68 66 L59 71 M69 62 L61 67" />
              <path d="M49 60 C38 58 29 51 28 40 C40 42 48 50 49 60Z" />
              <path d="M33 48 L41 53 M32 44 L40 49" />
              <path d="M50 44 C60 42 68 36 69 26 C59 28 52 35 50 44Z" />
              <path d="M64 33 L57 38 M65 30 L58 35" />
              <path d="M50 22 C47 17 47 12 50 6 C53 12 53 17 50 22Z" />
              <path d="M42 126 C46 122 52 122 56 126" />
            </svg>
            <span className="latin">Ocimum basilicum</span>
          </div>
        </aside>

        <div className="content-col">
          {error && <div className="error">{error}</div>}

          {activeTab === "dashboard" && (
            <section className="dash">
              {loading ? (
                <div className="empty">불러오는 중</div>
              ) : filtered.length === 0 ? (
                <div className="empty">식물 없음 · ‘식물’에서 추가</div>
              ) : (
                <>
                {/* 카드의 큰 단추가 할 일을 고른다. 기본은 물주기. */}
                <div className="care-strip" role="group" aria-label="카드 단추가 할 일">
                  {([null, ...CARE_KINDS] as Array<CareKind | null>).map((item) => (
                    <button
                      key={item ?? "물주기"}
                      type="button"
                      className={`care-tile${careMode === item ? " on" : ""}`}
                      aria-pressed={careMode === item}
                      onClick={() => setCareMode(item)}
                    >
                      <CareArt kind={item ?? "물주기"} />
                      <span>{item ?? "급수"}</span>
                    </button>
                  ))}
                </div>
                <div className="plant-grid">
                  {filtered.map((plant, index) => {
                    const status = statusFor(plant.dday, isLate(plant));
                    // 고른 돌봄을 이 날짜에 이미 남겼는지. 낱말만 있는 기록이면 눌러서 바로 무를 수 있다.
                    const careDone = careMode
                      ? photos.find(
                          (photo) =>
                            photo.plant_id === plant.id && photo.captured_at === waterDate && careOf(photo.note) === careMode,
                        ) ?? null
                      : null;
                    const careBare = Boolean(careDone && !careDone.has_image && careDone.note.trim() === careMode);
                    const wateredOnDate = plant.logs.some((log) => log.watered_at.slice(0, 10) === waterDate);
                    return (
                      <article
                        className={`pcard tone-${status.className}`}
                        key={plant.id}
                        style={{ "--i": index } as React.CSSProperties}
                      >
                        <button
                          type="button"
                          className="pcard-open"
                          title={`${plant.name} 보기`}
                          onClick={() => openPlantAnalysis(plant.id)}
                        >
                          <span className="pcard-figure">
                            <PlantArt name={plant.name} category={plant.category} />
                          </span>
                          <span className="pcard-id">
                            <strong className={plant.name.length >= 7 ? "len-7" : plant.name.length >= 6 ? "len-6" : undefined}>
                              {plant.name}
                            </strong>
                            {latinNameFor(plant.name) && (
                              <em className="latin">{latinNameFor(plant.name)}</em>
                            )}
                          </span>
                          <span className={`status ${status.className}`} title={status.full}>
                            {status.label}
                          </span>
                        </button>

                        <div className="pcard-line">
                          <span>
                            <em>급수일</em>
                            <strong title={plant.lastWatered ?? undefined}>
                              {plant.lastWatered ? shortDate(plant.lastWatered) : "—"}
                            </strong>
                          </span>
                          <span>
                            <em>키운 날</em>
                            <strong title={plant.firstWatered ? `첫 기록 ${plant.firstWatered}` : undefined}>
                              {plant.firstWatered ? `${dateDiff(today, plant.firstWatered) + 1}일` : "—"}
                            </strong>
                          </span>
                        </div>

                        {retireDraft?.id === plant.id ? (
                          <div className="pcard-actions retire-row">
                            <span className="spot-pick">
                              {RETIRE_NOTES.map((note) => (
                                <button
                                  key={note}
                                  type="button"
                                  className={`spot-btn${retireDraft.note === note ? " on" : ""}`}
                                  aria-pressed={retireDraft.note === note}
                                  onClick={() => setRetireDraft({ id: plant.id, note })}
                                >
                                  {note}
                                </button>
                              ))}
                            </span>
                            <button
                              type="button"
                              className="btn danger sm"
                              disabled={isBusy(`plant:${plant.id}`)}
                              onClick={() => setRetired(plant, { at: today, note: retireDraft.note })}
                            >
                              정리
                            </button>
                            <button type="button" className="icon-btn sm" title="취소" onClick={() => setRetireDraft(null)}>
                              <X size={14} />
                            </button>
                          </div>
                        ) : (
                        <div className="pcard-actions">
                          {careMode ? (
                            careDone ? (
                              <button
                                className="btn water-btn care-btn done"
                                disabled={isBusy(`care:${plant.id}`)}
                                onClick={() => (careBare ? cancelCare(careDone) : openRecord(careDone))}
                              >
                                <CheckCircle size={15} />{careBare ? "완료" : "보기"}
                              </button>
                            ) : (
                              <button
                                className="btn water-btn care-btn"
                                disabled={isBusy(`care:${plant.id}`)}
                                onClick={() => quickCare(plant, careMode, waterDate)}
                              >
                                <CareArt kind={careMode} />{careMode}
                              </button>
                            )
                          ) : wateredOnDate ? (
                            <button
                              className="btn water-btn done"
                              disabled={isBusy(`water:${plant.id}`)}
                              onClick={() => cancelWateringOn(plant, waterDate)}
                            >
                              <CheckCircle size={15} />완료
                            </button>
                          ) : (
                            <button
                              className="btn primary water-btn"
                              disabled={isBusy(`water:${plant.id}`)}
                              onClick={() => quickWater(plant)}
                            >
                              <Droplets size={15} />급수
                            </button>
                          )}
                          <button
                            className="icon-btn sm"
                            title="사진 기록"
                            disabled={isBusy("record-prepare")}
                            onClick={() => pickQuickPhoto(plant)}
                          >
                            <Camera size={14} />
                          </button>
                          <button
                            className="icon-btn sm"
                            title="정리 — 관리판에서 빼고 기록은 남김"
                            onClick={() => setRetireDraft({ id: plant.id, note: "죽음" })}
                          >
                            <Archive size={14} />
                          </button>
                        </div>
                        )}
                      </article>
                    );
                  })}
                </div>
                </>
              )}
            </section>
          )}

          {activeTab === "analysis" && !selectedPlant && (
            <section className="tab-page">
              <div className="panel table-panel">
                <div className="panel-title plants-head">
                  <h2><Sprout size={18} /> 식물</h2>
                  <span className="meta">{model.length}종</span>
                  {/* 새 식물은 이름만 적으면 된다. 탭을 따로 두지 않고 표 머리에서 바로 넣는다. */}
                  <form className="plant-new" onSubmit={addPlant}>
                    <input
                      className="input"
                      required
                      placeholder="새 식물 이름"
                      aria-label="새 식물 이름"
                      value={newPlant.name}
                      onChange={(event) => setNewPlant({ ...newPlant, name: event.target.value })}
                    />
                    <button className="btn primary sm" type="submit" disabled={isBusy("add-plant")}>
                      <Plus size={15} /> 추가
                    </button>
                  </form>
                </div>
                <div className="table-scroll">
                  <table className="plant-table plants-table">
                    <thead>
                      <tr>
                        {TABLE_COLUMNS.map((col) => {
                          const on = tableSort.key === col.key;
                          return (
                            <th key={col.key} className={on ? "sorted" : ""} aria-sort={on ? (tableSort.dir === 1 ? "ascending" : "descending") : "none"}>
                              <button type="button" className="th-sort" onClick={() => sortTableBy(col.key)}>
                                {col.label}
                                <span className="th-arrow">{on ? (tableSort.dir === 1 ? "\u25B2" : "\u25BC") : ""}</span>
                              </button>
                            </th>
                          );
                        })}
                      </tr>
                    </thead>
                    <tbody>
                      {sortedModel.map((plant) => {
                        const status = statusFor(plant.dday, isLate(plant));
                        return (
                          <tr key={plant.id}>
                            <td>
                              <span className={`status ${status.className}`} title={status.full}>
                                {status.label}
                              </span>
                            </td>
                            <td>
                              <button
                                type="button"
                                className="plant-open"
                                title={`${plant.name} 보기`}
                                onClick={() => openPlantAnalysis(plant.id)}
                              >
                                {plant.name}
                                <ChevronRight size={13} />
                              </button>
                            </td>
                            <td>{plant.category || "—"}</td>
                            <td title={plant.lastWatered ?? undefined}>
                              {plant.lastWatered ? shortDate(plant.lastWatered) : "—"}
                            </td>
                            <td title={plant.firstWatered ? `첫 기록 ${plant.firstWatered}` : undefined}>
                              {plant.firstWatered ? `${dateDiff(today, plant.firstWatered) + 1}일` : "—"}
                            </td>
                            <td>{plant.interval}일</td>
                            <td>{plant.logs.length}</td>
                            <td className="cell-note">{plant.care_note || plant.memo || "—"}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {retiredModel.length > 0 && (
                  <div className="retired-box">
                    <div className="retired-head">
                      <span>키웠던 식물</span>
                      <span className="meta">{retiredModel.length}종</span>
                    </div>
                    <div className="plant-picker retired-picker">
                      {retiredModel.map((plant) => (
                        <button
                          key={plant.id}
                          type="button"
                          className="pick-item retired"
                          onClick={() => {
                            detailFromRef.current = "analysis";
                            setDetailView("info");
                            setSelectedPlantId(plant.id);
                          }}
                        >
                          <span className="pick-art">
                            <PlantArt name={plant.name} category={plant.category} />
                          </span>
                          <span className="pick-id">
                            <strong>{plant.name}</strong>
                            {latinNameFor(plant.name) && <em className="latin">{latinNameFor(plant.name)}</em>}
                          </span>
                          <span className="retired-tag" title={plant.retired_at ?? undefined}>
                            {plant.retired_note || "정리"} {plant.retired_at ? shortDate(plant.retired_at) : ""}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </section>
          )}

          {activeTab === "analysis" && selectedPlant && (
            <section className="tab-page">
              <div className="panel">
                  <div className="panel-title analysis-head">
                    <button type="button" className="btn sm back-btn" onClick={() => setSelectedPlantId("")}>
                      <ChevronLeft size={15} /> 목록
                    </button>
                    <h2>
                      {selectedPlant.name}
                      {latinNameFor(selectedPlant.name) && (
                        <span className="latin h2-latin">{latinNameFor(selectedPlant.name)}</span>
                      )}
                    </h2>
                    <div className="view-switch detail-switch" role="group" aria-label="보는 것">
                      <button
                        type="button"
                        className={`rf-chip ${detailView === "info" ? "on" : ""}`}
                        aria-pressed={detailView === "info"}
                        onClick={() => setDetailView("info")}
                      >
                        정보
                      </button>
                      <button
                        type="button"
                        className={`rf-chip ${detailView === "records" ? "on" : ""}`}
                        aria-pressed={detailView === "records"}
                        onClick={() => setDetailView("records")}
                      >
                        기록 <b>{ownedEntries.length}</b>
                      </button>
                    </div>
                    {selectedPlant.retired_at && (
                      <div className="retired-actions">
                        <span className="spot-pick">
                          {RETIRE_NOTES.map((note) => (
                            <button
                              key={note}
                              type="button"
                              className={`spot-btn${selectedPlant.retired_note === note ? " on" : ""}`}
                              aria-pressed={selectedPlant.retired_note === note}
                              disabled={isBusy(`plant:${selectedPlant.id}`)}
                              onClick={() =>
                                selectedPlant.retired_note !== note &&
                                setRetired(selectedPlant, { at: selectedPlant.retired_at ?? today, note })
                              }
                            >
                              {note}
                            </button>
                          ))}
                        </span>
                        {purgeId === selectedPlant.id ? (
                          <>
                            <span className="purge-warn">사진·조언까지 지움</span>
                            <button
                              type="button"
                              className="btn danger sm"
                              disabled={isBusy(`plant:${selectedPlant.id}`)}
                              onClick={() => purgePlant(selectedPlant)}
                            >
                              <Trash2 size={14} /> 지우기
                            </button>
                            <button type="button" className="btn sm" onClick={() => setPurgeId(null)}>
                              취소
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              className="btn sm"
                              disabled={isBusy(`plant:${selectedPlant.id}`)}
                              onClick={() => setRetired(selectedPlant, null)}
                            >
                              <ArchiveRestore size={14} /> 다시 키우기
                            </button>
                            <button
                              type="button"
                              className="icon-btn danger sm"
                              title="완전히 지우기"
                              onClick={() => setPurgeId(selectedPlant.id)}
                            >
                              <Trash2 size={14} />
                            </button>
                          </>
                        )}
                      </div>
                    )}
                  </div>

                  {detailView === "info" && (<>
                  <div className="plate plate-3">
                    <figure className="plate-figure">
                      <div className="plate-art">
                        <PlantArt name={selectedPlant.name} category={selectedPlant.category} />
                      </div>
                      <figcaption>
                        {latinNameFor(selectedPlant.name) && (
                          <span className="latin plate-latin">{latinNameFor(selectedPlant.name)}</span>
                        )}
                        {selectedPlant.category && (
                          <span className="plate-foot">{selectedPlant.category}</span>
                        )}
                      </figcaption>
                    </figure>

                    {/* 도감 페이지. 실측이 아니라 일반 지식과 이 화분의 설정이다. */}
                    {(() => {
                      const note = noteFor(selectedPlant.name, selectedPlant.category);
                      return (
                        <div className="species-page">
                          {note ? (
                            <>
                              <p className="species-summary">{note.summary}</p>
                              <p className="species-para">{note.origin}</p>
                              <p className="species-para">{note.character}</p>
                              <p className="species-para">{note.features}</p>
                              {(() => {
                                const seasons = seasonsFor(selectedPlant.name);
                                if (!seasons) return <p className="species-para">{note.season}</p>;
                                const now = seasonOf(Number(today.slice(5, 7)));
                                return (
                                  <dl className="species-facts season-table">
                                    {SEASON_NAMES.map((name) => (
                                      <div key={name} className={name === now ? "now" : undefined}>
                                        <dt>{name}</dt>
                                        <dd>{seasons[name]}</dd>
                                      </div>
                                    ))}
                                  </dl>
                                );
                              })()}
                              <dl className="species-facts">
                                <div><dt>빛</dt><dd>{note.light}</dd></div>
                                <div><dt>물</dt><dd>{note.water}</dd></div>
                                <div><dt>흔한 문제</dt><dd>{note.troubles}</dd></div>
                                <div><dt>쓰임</dt><dd>{note.uses}</dd></div>
                                <div><dt>한마디</dt><dd>{note.tip}</dd></div>
                              </dl>
                            </>
                          ) : (
                            <p className="species-para muted">도감 메모 없음</p>
                          )}
                          <dl className="species-facts species-own">
                            <div><dt>분류</dt><dd>{selectedPlant.category || "—"}</dd></div>
                            <div><dt>물 선호</dt><dd>{selectedPlant.water_level || "—"}</dd></div>
                            <div><dt>빛 선호</dt><dd>{selectedPlant.sunlight || "—"}</dd></div>
                            {selectedPlant.difficulty && <div><dt>난이도</dt><dd>{selectedPlant.difficulty}</dd></div>}
                            <div>
                              <dt>자리</dt>
                              {selectedPlant.retired_at ? (
                                <dd>{roomOf(selectedPlant)}</dd>
                              ) : (
                              <dd className="spot-pick" title={selectedPlant.location_since ? `옮긴 날 ${selectedPlant.location_since}` : undefined}>
                                {ROOMS.map((room) => (
                                  <button
                                    key={room}
                                    type="button"
                                    className={`spot-btn${roomOf(selectedPlant) === room ? " on" : ""}`}
                                    aria-pressed={roomOf(selectedPlant) === room}
                                    disabled={roomOf(selectedPlant) === room || isBusy(`plant-spot:${selectedPlant.id}`)}
                                    onClick={() => run(`plant-spot:${selectedPlant.id}`, () => moveSpot(selectedPlant, room))}
                                  >
                                    {room}
                                  </button>
                                ))}
                                {selectedPlant.location_since && <span className="spot-since">{shortDate(selectedPlant.location_since)}~</span>}
                              </dd>
                              )}
                            </div>
                          </dl>
                          {(selectedPlant.care_note || selectedPlant.environment_recommendation) && (
                            <p className="species-para">
                              {selectedPlant.care_note || selectedPlant.environment_recommendation}
                            </p>
                          )}
                        </div>
                      );
                    })()}

                    <div className="plate-data metrics-rail">
                      <div className="analysis-cards">
                        <div className="metric"><span className="meta">총 급수</span><strong>{selectedPlant.logs.length}회</strong></div>
                        {selectedPlant.retired_at ? (
                          <div className="metric">
                            <span className="meta">마지막 급수</span>
                            <strong>{selectedPlant.lastWatered ? shortDate(selectedPlant.lastWatered) : "—"}</strong>
                          </div>
                        ) : (
                          <div className="metric"><span className="meta">주기</span><strong title={selectedPlant.intervalBasis}>{selectedPlant.interval}일</strong></div>
                        )}
                        <div className="metric">
                          <span className="meta">키운 날</span>
                          <strong title={selectedPlant.firstWatered ? `첫 기록 ${selectedPlant.firstWatered}` : undefined}>
                            {selectedPlant.firstWatered
                              ? `${dateDiff(selectedPlant.retired_at ?? today, selectedPlant.firstWatered) + 1}일`
                              : "—"}
                          </strong>
                        </div>
                        {selectedPlant.retired_at ? (
                          <div className="metric">
                            <span className="meta">정리한 날</span>
                            <strong title={selectedPlant.retired_note || undefined}>{shortDate(selectedPlant.retired_at)}</strong>
                          </div>
                        ) : (
                          <div className="metric"><span className="meta">다음 예정</span><strong>{selectedPlant.nextDue ? shortDate(selectedPlant.nextDue) : "—"}</strong></div>
                        )}
                      </div>

                    </div>
                  </div>

                  {/* AI 조언. 글은 사용자 PC의 Claude가 기록을 읽고 넣는다(tools/advice). 사이트는 보여 주고 맞음/틀림만 받는다. */}
                  <div className="advice-block">
                    <div className="chart-title advice-title">
                      <span><Sparkles size={15} /> AI 조언</span>
                      {ownedAdvice[0] && (
                        <span className="meta" title={`${localStamp(ownedAdvice[0].data_until)}까지의 기록 반영`}>
                          {shortDate(localStamp(ownedAdvice[0].created_at))}
                          {dateDiff(today, localStamp(ownedAdvice[0].created_at).slice(0, 10)) > 21 && <em className="advice-stale">지남</em>}
                        </span>
                      )}
                    </div>

                    {isBusy(`advice:${selectedPlant.id}`) ? (
                      <div className="empty compact-empty">불러오는 중</div>
                    ) : ownedAdvice.length ? (() => {
                      const [current, ...past] = ownedAdvice;
                      const rateButtons = (row: PlantAdvice) => (
                        <span className="advice-rate">
                          <button
                            type="button"
                            className={`rate-btn${row.feedback === "good" ? " on good" : ""}`}
                            disabled={isBusy(`advice-rate:${row.id}`)}
                            onClick={() => run(`advice-rate:${row.id}`, () => rateAdvice(row, "good"))}
                          >
                            <Check size={13} /> 맞음
                          </button>
                          <button
                            type="button"
                            className={`rate-btn${row.feedback === "bad" ? " on bad" : ""}`}
                            disabled={isBusy(`advice-rate:${row.id}`)}
                            onClick={() => run(`advice-rate:${row.id}`, () => rateAdvice(row, "bad"))}
                          >
                            <X size={13} /> 틀림
                          </button>
                        </span>
                      );
                      return (
                        <>
                          <div className="advice-grid">
                            <div className="advice-now">
                              <ol className="advice-lines">
                                {adviceLines(current.advice).map((line, index) => {
                                  // "할 일 — 까닭" 으로 쓰인 줄은 할 일을 굵게, 까닭을 아래 줄에 작게.
                                  const cut = line.indexOf(" — ");
                                  return (
                                    <li key={index}>
                                      <b>{cut < 0 ? line : line.slice(0, cut)}</b>
                                      {cut >= 0 && <span className="advice-why">{line.slice(cut + 3)}</span>}
                                    </li>
                                  );
                                })}
                              </ol>
                              {rateButtons(current)}
                            </div>
                            {current.notes && (
                              <div className="advice-notes">
                                <div className="advice-sub">관찰 노트</div>
                                <ul>
                                  {adviceLines(current.notes).map((line, index) => {
                                    // 앞머리(날짜 "10-24" 또는 "급수 간격:")를 왼쪽 칸에 세운다.
                                    const hit = /^(\d{1,2}-\d{1,2}(?:~\d{1,2}(?:-\d{1,2})?)?)\s+(.+)$/.exec(line) ?? /^([^:：]{1,10})[:：]\s*(.+)$/.exec(line);
                                    return (
                                      <li key={index}>
                                        <span className="note-key">{hit ? hit[1].replace("-", "·") : ""}</span>
                                        <span>{hit ? hit[2] : line}</span>
                                      </li>
                                    );
                                  })}
                                </ul>
                              </div>
                            )}
                          </div>
                          {past.length > 0 && (
                            <details className="advice-history">
                              <summary>지난 조언 {past.length}</summary>
                              <ul>
                                {past.map((row) => (
                                  <li key={row.id}>
                                    <span className="advice-date">{shortDate(localStamp(row.created_at))}</span>
                                    <span className="advice-text">{adviceLines(row.advice).join(" · ")}</span>
                                    {rateButtons(row)}
                                  </li>
                                ))}
                              </ul>
                            </details>
                          )}
                        </>
                      );
                    })() : (
                      <div className="empty compact-empty">아직 없음</div>
                    )}
                  </div>

                  <div className="chart-block">
                    <div className="chart-title">
                      급수 간격(일)
                      {hiddenGaps > 0 && <span className="meta"> · 최근 {MAX_BARS}회</span>}
                    </div>
                    {analysisGaps.length ? (
                      <div className="bars">
                        {analysisGaps.map((item, index) => (
                          <div className="bar-col" key={`${index}-${item.date}`} title={`${item.date} · 앞 급수와 ${item.gap}일`}>
                            <div className="bar-val">{item.gap}</div>
                            <div className="bar-track">
                              <div className="bar" style={{ height: `${(item.gap / maxGap) * 100}%` }} />
                            </div>
                            <div className="bar-x">{item.date.slice(5)}</div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="empty compact-empty">급수 2회부터</div>
                    )}
                  </div>

                  </>)}

                  {detailView === "records" && (
                  <div className="journal">
                    <div className="chart-title journal-title">
                      <span><StickyNote size={15} /> 돌봄 일지</span>
                      <button type="button" className="btn sm" onClick={() => openNewRecord({ plantId: selectedPlant.id })}>
                        <Plus size={14} /> 기록
                      </button>
                    </div>

                    <div className="care-log">
                      {careLog.map(({ kind, days }) => (
                        <div className="care-log-row" key={kind}>
                          <span className="care-log-kind">
                            <CareArt kind={kind === "급수" ? "물주기" : kind} />
                            {kind}
                          </span>
                          <span className="care-log-count">{days.length || "—"}</span>
                          <span className="care-log-days">
                            {days.map(({ date, entry }, index) =>
                              entry ? (
                                <button
                                  type="button"
                                  key={entry.id}
                                  className={index === 0 ? "first" : undefined}
                                  title={date}
                                  onClick={() => openRecord(entry)}
                                >
                                  {dayLabel(date, today)}
                                </button>
                              ) : (
                                <span key={date} className={index === 0 ? "first" : undefined} title={date}>
                                  {dayLabel(date, today)}
                                </span>
                              ),
                            )}
                          </span>
                        </div>
                      ))}
                    </div>

                    <div className="chart-title journal-title journal-sub">
                      <span><Camera size={15} /> 기록</span>
                      <span className="meta">{ownedEntries.length}건</span>
                    </div>

                    {isBusy(`entries:${selectedPlant.id}`) ? (
                      <div className="empty compact-empty">불러오는 중</div>
                    ) : (
                      <div className="photo-grid">
                        {ownedEntries.map((entry, index) => recordCard(entry, index, false))}
                      </div>
                    )}
                  </div>
                  )}

              </div>
            </section>
          )}

          {activeTab === "photos" && dayOpen && (
            <div className="modal-backdrop" onClick={() => setDayOpen(false)}>
              <div className="modal day-modal" role="dialog" aria-modal="true" onClick={(event) => event.stopPropagation()}>
                <div className="modal-head">
                  <h2>{koreanDate(selectedDate)}</h2>
                  <span className="meta day-modal-iso">{selectedDate}</span>
                  <button className="icon-btn" onClick={() => setDayOpen(false)} aria-label="닫기"><X size={16} /></button>
                </div>
                <div className="modal-body day-detail">
                  {/* 1. 물 준 식물. 눌러서 바로 남기고 바로 취소한다. */}
                  <section className="day-sec">
                    <div className="day-sec-head">
                      <span className="day-sec-title"><Droplets size={14} /> 급수한 식물</span>
                      <span className="meta">{selectedDateLogs.length}건</span>
                    </div>
                    <div className="water-picker">
                      {allModel
                        .filter((plant) => !plant.retired_at || plant.logs.some((log) => log.watered_at.slice(0, 10) === selectedDate))
                        .map((plant) => {
                        const dayLogs = plant.logs.filter((log) => log.watered_at.slice(0, 10) === selectedDate);
                        const on = dayLogs.length > 0;
                        const auto = dayLogs.some((log) => log.source === "automation");
                        return (
                          <button
                            type="button"
                            key={plant.id}
                            className={`water-chip ${on ? "on" : ""}`}
                            disabled={isBusy(`water:${plant.id}`)}
                            title={
                              on
                                ? `${plant.name} · ${auto ? "자동급수" : "물 줌"} · 누르면 취소`
                                : `${plant.name} · 누르면 이 날 물 줌`
                            }
                            onClick={() => toggleWaterOn(plant, selectedDate)}
                          >
                            {on ? <Check size={13} /> : <Droplets size={13} />}
                            <span>{plant.name}</span>
                            {auto && <em>자동</em>}
                          </button>
                        );
                      })}
                    </div>
                  </section>

                  {/* 2. 그날의 기록. 사진이든 메모든 기록 탭과 같은 곳에 쌓인다. */}
                  <section className="day-sec">
                    <div className="day-sec-head">
                      <span className="day-sec-title"><StickyNote size={14} /> 기록</span>
                      <span className="meta">{selectedDatePhotos.length + selectedDateMemos.length}건</span>
                      <button type="button" className="btn sm day-add" onClick={() => openNewRecord({ capturedAt: selectedDate })}>
                        <Plus size={14} /> 추가
                      </button>
                    </div>

                    {selectedDatePhotos.length + selectedDateMemos.length > 0 && (
                      <div className="day-records">
                        {selectedDatePhotos.map((photo) => (
                          <div className="day-record" key={photo.id}>
                            <button
                              type="button"
                              className="day-record-open"
                              title="눌러서 크게 보기 · 고치기"
                              onClick={() => openRecord(photo)}
                            >
                              {photo.has_image && photo.thumb_url ? (
                                <span className="day-record-thumb">
                                  {/* eslint-disable-next-line @next/next/no-img-element */}
                                  <img src={photo.thumb_url} alt={photo.plant_name ?? "기록 사진"} loading="lazy" />
                                </span>
                              ) : (
                                <span className="day-record-thumb note-only">
                                  {careOf(photo.note) ? <CareArt kind={careOf(photo.note) as CareKind} /> : <StickyNote size={14} />}
                                </span>
                              )}
                              <span className="day-record-body">
                                <strong>{photo.plant_name ?? "공통"}</strong>
                                {photo.note && <span className="day-record-note">{photo.note}</span>}
                              </span>
                            </button>
                            <button
                              className="icon-btn danger sm"
                              title="기록 삭제"
                              disabled={isBusy(`photo:${photo.id}`)}
                              onClick={() => deleteRecord(photo)}
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        ))}

                        {selectedDateMemos.map((memo) => (
                          <div className="day-record" key={memo.id}>
                            <span className="day-record-thumb note-only"><StickyNote size={14} /></span>
                            <div className="day-record-body">
                              <strong>메모</strong>
                              <p>{memo.content}</p>
                            </div>
                            <button className="icon-btn danger sm" title="메모 삭제" onClick={() => deleteDayMemo(memo)}>
                              <Trash2 size={14} />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}

                  </section>
                </div>
              </div>
            </div>
          )}

          {activeTab === "photos" && (
            <section className="tab-page">
              <div className={`panel${recordsAs === "calendar" ? " calendar-panel calendar-only" : ""}`}>
                <div className="panel-title record-head">
                  <h2><StickyNote size={18} /> 기록</h2>
                  {/* 모음과 달력은 같은 기록을 보는 두 방식이라 탭을 나누지 않는다. */}
                  <div className="view-switch" role="group" aria-label="보는 방식">
                    <button
                      type="button"
                      className={`rf-chip ${recordsAs === "grid" ? "on" : ""}`}
                      aria-pressed={recordsAs === "grid"}
                      onClick={() => setRecordsAs("grid")}
                    >
                      모음
                    </button>
                    <button
                      type="button"
                      className={`rf-chip ${recordsAs === "calendar" ? "on" : ""}`}
                      aria-pressed={recordsAs === "calendar"}
                      onClick={() => setRecordsAs("calendar")}
                    >
                      달력
                    </button>
                  </div>
                  {recordsAs === "calendar" ? (
                    <div className="month-controls">
                      <button className="icon-btn" onClick={() => setCalendarMonth((prev) => moveMonth(prev, -1))}>
                        <ChevronLeft size={16} />
                      </button>
                      <strong>{calendarMonth}</strong>
                      <button className="icon-btn" onClick={() => setCalendarMonth((prev) => moveMonth(prev, 1))}>
                        <ChevronRight size={16} />
                      </button>
                    </div>
                  ) : (
                    <span className="meta">
                      {recordStats
                        ? `사진 ${recordStats.photos.toLocaleString()} / ${recordStats.limit.toLocaleString()}장${
                            recordStats.bytes ? ` · ${formatBytes(recordStats.bytes)}` : ""
                          }`
                        : `${photos.length}건`}
                    </span>
                  )}
                  <button
                    type="button"
                    className="btn primary sm record-new"
                    onClick={() => openNewRecord({ plantId: recordFilter && recordFilter !== "none" ? recordFilter : "" })}
                  >
                    <Plus size={15} /> 기록 추가
                  </button>
                </div>

                {recordsAs === "calendar" ? (
                  <div className="month-grid">
                    {["일", "월", "화", "수", "목", "금", "토"].map((day) => (
                      <div className="weekday" key={day}>{day}</div>
                    ))}
                    {monthDays.map((day) => {
                      const dayLogs = logsByDate[day.date] ?? [];
                      const count = dayLogs.length;
                      const memoCount = memosByDate[day.date]?.length ?? 0;
                      // 같은 식물을 하루에 두 번 줬어도 이름은 한 번만 적는다.
                      const dayNames = Array.from(new Set(dayLogs.map((log) => log.plant_name)));
                      return (
                        <button
                          className={`day-cell ${day.inMonth ? "" : "muted"} ${selectedDate === day.date ? "selected" : ""} ${day.date === today ? "today" : ""}`}
                          key={day.date}
                          onClick={() => {
                            setSelectedDate(day.date);
                            setDayOpen(true);
                          }}
                          // 칸에는 세 종만 적히므로, 마우스를 올리면 그날 준 것을 전부 보여준다.
                          title={
                            dayNames.length
                              ? `${day.date}\n급수 ${dayNames.length}종\n${dayNames.join(", ")}${memoCount ? `\n메모 ${memoCount}건` : ""}`
                              : memoCount
                                ? `${day.date}\n메모 ${memoCount}건`
                                : day.date
                          }
                        >
                          <span className="day-num">{Number(day.date.slice(-2))}</span>
                          {memoCount > 0 && <span className="diary-mark" title={`메모 ${memoCount}건`}>&dagger;</span>}
                          {dayNames.length > 0 && (
                            <span className="day-plants">
                              {dayNames.map((name) => (
                                <span className="day-plant" key={name} title={name}>
                                  <span className="full">{name}</span>
                                  <span className="short">{name.replace(/\s/g, "").slice(0, 3)}</span>
                                </span>
                              ))}

                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <>
                    <div className="record-filter">
                      <select
                        className="select record-filter-select"
                        aria-label="식물"
                        value={recordFilter}
                        onChange={(event) => setRecordFilter(event.target.value)}
                      >
                        <option value="">전체 {recordTotal}</option>
                        {recordFilterOptions.map((option) => (
                          <option key={option.key} value={option.key}>
                            {option.label} {option.n}
                          </option>
                        ))}
                      </select>
                    </div>

                    {isBusy("photos") || (recordFilter && isBusy(`records:${recordFilter}`)) ? (
                      <div className="empty">불러오는 중</div>
                    ) : photosError && !recordFilter ? (
                      <div className="empty">
                        <p>{photosError}</p>
                        <button className="btn sm" onClick={() => reloadPhotos()}>
                          <RefreshCw size={14} /> 다시 시도
                        </button>
                      </div>
                    ) : recordMonths.length ? (
                      /* 달이 바뀌는 자리에 달 이름 칸을 하나 끼운다. 달마다 줄을 바꾸면 한두 장뿐인 달에 빈자리가 크게 남는다. */
                      <div className="photo-grid record-grid">
                        {recordMonths.map((group) => (
                          <Fragment key={group.month}>
                            <div className="record-month-tile">
                              <strong>{Number(group.month.slice(5, 7))}<small>월</small></strong>
                              <span className="meta">{group.month.slice(0, 4)} · {group.items.length}건</span>
                            </div>
                            {group.items.map((photo, index) => recordCard(photo, index, true))}
                          </Fragment>
                        ))}
                      </div>
                    ) : (
                      <div className="empty">기록 없음</div>
                    )}
                  </>
                )}
              </div>
            </section>
          )}

          {activeTab === "water" && (
            <section className="tab-page water-layout">
              <div className="panel">
                <div className="panel-title">
                  <h2><Droplets size={18} /> 자동급수 설정</h2>
                </div>

                <form className="bulk-auto" onSubmit={applyBulkAutomation}>
                  <div className="meta">모든 식물에 같은 값 넣기</div>
                  <div className="bulk-auto-grid">
                    <label>
                      <span>수분 기준(%)</span>
                      <input name="moisture_min_pct" type="number" min={MOISTURE_RANGE[0]} max={MOISTURE_RANGE[1]} defaultValue={30} />
                    </label>
                    <label>
                      <span>급수 시간(초)</span>
                      <input name="watering_seconds" type="number" step={1} min={SECONDS_RANGE[0]} max={SECONDS_RANGE[1]} defaultValue={5} />
                    </label>
                    <label>
                      <span>다시 주기까지(시간)</span>
                      <input name="cooldown_hours" type="number" step={1} min={COOLDOWN_RANGE[0]} max={COOLDOWN_RANGE[1]} defaultValue={12} />
                    </label>
                    <label>
                      <span>하루 최대(회)</span>
                      <input name="max_runs_per_day" type="number" step={1} min={MAX_RUNS_RANGE[0]} max={MAX_RUNS_RANGE[1]} defaultValue={2} />
                    </label>
                  </div>
                  <button className="btn primary" type="submit" disabled={isBusy("bulk-auto")}>
                    <Droplets size={15} /> {isBusy("bulk-auto") ? "적용 중…" : `${model.length}종에 한 번에 적용`}
                  </button>
                </form>

                <div className="table-scroll">
                  <table className="plant-table water-table">
                    <thead>
                      <tr>
                        <th>식물</th>
                        <th>자동급수</th>
                        <th>토양센서</th>
                        <th>수분 기준(%)</th>
                        <th>급수(초)</th>
                        <th>간격(시간)</th>
                        <th>하루 최대(회)</th>
                        <th>저장</th>
                        <th>펌프</th>
                      </tr>
                    </thead>
                    <tbody>
                      {model.map((plant) => (
                        // 값이 바뀌면 줄을 다시 그려 입력칸이 저장된 값을 보여주게 한다.
                        <tr
                          key={`${plant.id}-${plant.moisture_min_pct}-${plant.watering_seconds}-${plant.cooldown_hours}-${plant.max_runs_per_day}`}
                        >
                          <td>
                            <button
                              type="button"
                              className="plant-open"
                              title={`${plant.name} 보기`}
                              onClick={() => openPlantAnalysis(plant.id)}
                            >
                              {plant.name}
                              <ChevronRight size={13} />
                            </button>
                          </td>
                          <td>
                            <button
                              type="button"
                              className={`btn sm ${plant.automation_enabled ? "primary" : ""}`}
                              disabled={isBusy(`auto:${plant.id}`)}
                              onClick={(event) => toggleAutomation(plant, event.currentTarget)}
                            >
                              {plant.automation_enabled ? "켜짐" : "꺼짐"}
                            </button>
                          </td>
                          <td>
                            <select
                              className="select"
                              value={plant.soil_sensor_enabled ? plant.soil_sensor_device_id ?? "" : ""}
                              disabled={isBusy(`sensor:${plant.id}`)}
                              onChange={(event) => connectSoilSensor(plant, event.target.value)}
                            >
                              <option value="">미지정</option>
                              {availableSensorDevices.map((deviceId) => (
                                <option key={deviceId} value={deviceId}>{deviceId}</option>
                              ))}
                            </select>
                          </td>
                          <td>
                            <input name="moisture_min_pct" type="number" min={MOISTURE_RANGE[0]} max={MOISTURE_RANGE[1]} defaultValue={plant.moisture_min_pct ?? 30} />
                          </td>
                          <td>
                            <input name="watering_seconds" type="number" step={1} min={SECONDS_RANGE[0]} max={SECONDS_RANGE[1]} defaultValue={plant.watering_seconds ?? 5} />
                          </td>
                          <td>
                            <input name="cooldown_hours" type="number" step={1} min={COOLDOWN_RANGE[0]} max={COOLDOWN_RANGE[1]} defaultValue={plant.cooldown_hours ?? 12} />
                          </td>
                          <td>
                            <input name="max_runs_per_day" type="number" step={1} min={MAX_RUNS_RANGE[0]} max={MAX_RUNS_RANGE[1]} defaultValue={plant.max_runs_per_day ?? 2} />
                          </td>
                          <td>
                            <button
                              type="button"
                              className="btn sm"
                              disabled={isBusy(`auto:${plant.id}`)}
                              onClick={(event) => saveAutomationFromPanel(plant, event.currentTarget, false)}
                            >
                              저장
                            </button>
                          </td>
                          <td>
                            <button
                              type="button"
                              className="btn sm"
                              disabled={isBusy(`pump:${plant.id}`)}
                              onClick={() => queuePumpTest(plant)}
                            >
                              테스트
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="panel">
                <div className="panel-title">
                  <h2><ThermometerSun size={18} /> 실시간 센서</h2>
                  <span className="meta">ESP32 수신값</span>
                </div>
                <div className="sensor-strip">
                  {["베란다"].map((loc) => {
                    const reading = latestByLocation[loc];
                    const age = sensorAgeHours(reading, nowMs);
                    const stale = !isFresh(reading, nowMs);
                    return (
                      <div className={`sensor-card ${reading && stale ? "stale" : ""}`} key={loc}>
                        <div className="sensor-head">
                          {/* 구역 이름은 화면에서 뺐다. 센서가 한 곳뿐이라 구분할 일이 없다. */}
                          <span><Home size={15} /> 센서</span>
                          {reading ? (
                            <span className={`sensor-age ${stale ? "stale" : "live"}`}>
                              {stale ? <AlertTriangle size={12} /> : <Activity size={12} />}
                              {age === null ? "시각 모름" : formatAge(age)}
                              {stale && " · 수신 끊김"}
                            </span>
                          ) : (
                            <span className="meta">대기 중</span>
                          )}
                        </div>
                        <div className="sensor-grid three">
                          <div className="sensor-cell">
                            <div className="sensor-label">온도</div>
                            <div className="sensor-value">{reading ? `${reading.temperature_c}°C` : "-"}</div>
                          </div>
                          <div className="sensor-cell">
                            <div className="sensor-label">습도</div>
                            <div className="sensor-value">{reading ? `${reading.humidity_pct}%` : "-"}</div>
                          </div>
                          <div className="sensor-cell">
                            <div className="sensor-label">조도</div>
                            <div className="sensor-value">{reading ? `${reading.light_lux}lx` : "-"}</div>
                          </div>
                        </div>
                        {reading && stale && (
                          <p className="sensor-note">
                            {SENSOR_STALE_HOURS}시간 넘게 수신 없음 · ESP32 전원·Wi-Fi 확인
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="panel">
                <div className="panel-title">
                  <h2><Gauge size={18} /> 토양수분</h2>
                  <span className="meta">센서 연결 {soilPlants.length}종</span>
                </div>
                {soilPlants.length ? (
                  <div className="soil-grid">
                    {soilPlants.map((plant) => {
                      const reading = latestByDevice[plant.soil_sensor_device_id ?? ""];
                      const age = sensorAgeHours(reading, nowMs);
                      const stale = !isFresh(reading, nowMs);
                      const moisture =
                        reading && reading.soil_moisture_pct !== null
                          ? Number(reading.soil_moisture_pct)
                          : null;
                      const level = moisture === null ? "none" : moisture < 20 ? "low" : moisture < 50 ? "mid" : "high";
                      return (
                        <div className={`soil-card ${reading && stale ? "stale" : ""}`} key={plant.id}>
                          <div className="soil-head">
                            <strong>{plant.name}</strong>
                            <span className="meta">{plant.soil_sensor_device_id}</span>
                          </div>
                          <div className="moisture-bar">
                            <div
                              className={`moisture-fill ${level}`}
                              style={{ width: `${Math.min(100, Math.max(0, moisture ?? 0))}%` }}
                            />
                          </div>
                          <div className="soil-foot">
                            <span className={`moisture-val ${level}`}>
                              {moisture === null ? (reading ? "측정 안 함" : "수신 대기") : `${moisture}%`}
                            </span>
                            <span className={`sensor-age ${reading ? (stale ? "stale" : "live") : ""}`}>
                              {reading ? `${age === null ? "시각 모름" : formatAge(age)}${stale ? " · 수신 끊김" : ""}` : "—"}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="empty">토양센서 연결 없음</div>
                )}
              </div>
            </section>
          )}
        </div>
      </div>

      {recordView && (() => {
        const view = recordView;
        const photo = view.photo;
        const showsImage = view.pending ? true : view.removeImage ? false : Boolean(photo?.has_image);
        const saving = isBusy(`record-save:${photo?.id ?? "new"}`);
        const preparing = isBusy("record-prepare");
        const kind = careOf(view.draft.note);
        const setDraft = (patch: Partial<typeof view.draft>) =>
          setRecordView((prev) => (prev ? { ...prev, draft: { ...prev.draft, ...patch }, error: "" } : prev));
        const draftPlant = allModel.find((plant) => plant.id === view.draft.plantId);
        return (
          <div className="modal-backdrop photo-backdrop" onClick={() => setRecordView(null)}>
            <div
              className={`photo-viewer record-viewer${photo ? "" : " is-new"}`}
              role="dialog"
              aria-modal="true"
              aria-label={photo ? "기록 보기 · 고치기" : "새 기록"}
              onClick={(event) => event.stopPropagation()}
            >
              <div className="photo-viewer-head">
                <div>
                  <strong>{photo ? (photo.plant_name ?? "공통") : "새 기록"}</strong>
                  <span className="meta">
                    {photo ? shortDate(photo.captured_at) : draftPlant?.name ?? ""}
                  </span>
                </div>
                <button className="icon-btn" title="닫기" onClick={() => setRecordView(null)}><X size={16} /></button>
              </div>

              {showsImage ? (
                <div className="photo-viewer-body">
                  {view.pending ? (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img src={view.pending.image} alt="고른 사진" />
                  ) : view.status === "ready" && view.imageUrl ? (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img src={view.imageUrl} alt={`${photo?.plant_name ?? "공통"} ${photo?.captured_at ?? ""}`} />
                  ) : view.status === "error" && photo ? (
                    <div className="empty compact-empty">
                      <p>사진 불러오기 실패</p>
                      <button className="btn sm" onClick={() => loadRecordImage(photo)}>
                        <RefreshCw size={14} /> 다시 시도
                      </button>
                    </div>
                  ) : (
                    <div className="empty compact-empty">불러오는 중</div>
                  )}
                </div>
              ) : (
                /* 사진이 없을 때는 사진 자리 전체가 고르기 단추다. */
                <label className={`record-drop${preparing ? " busy" : ""}`}>
                  <input
                    ref={recordFileRef}
                    className="photo-pick-input"
                    type="file"
                    accept="image/*"
                    disabled={preparing || saving}
                    onChange={(event) => onRecordFileChange(event.target.files?.[0] ?? null)}
                  />
                  {kind ? <CareArt kind={kind} /> : <Camera size={22} />}
                  <span>{preparing ? "사진 줄이는 중" : view.removeImage ? "저장하면 사진 빠짐 · 눌러서 다른 사진" : "사진 찍기 · 고르기"}</span>
                </label>
              )}

              {(showsImage || view.removeImage) && (
                <div className="record-photo-actions">
                  {showsImage && (
                    <label className={`btn sm ${preparing ? "busy" : ""}`}>
                      <input
                        ref={recordFileRef}
                        className="photo-pick-input"
                        type="file"
                        accept="image/*"
                        disabled={preparing || saving}
                        onChange={(event) => onRecordFileChange(event.target.files?.[0] ?? null)}
                      />
                      <Camera size={14} /> {preparing ? "줄이는 중" : "사진 바꾸기"}
                    </label>
                  )}
                  {showsImage && (
                    <button
                      type="button"
                      className="btn sm"
                      onClick={() =>
                        setRecordView((prev) =>
                          prev
                            ? { ...prev, pending: null, removeImage: Boolean(prev.photo?.has_image), error: "" }
                            : prev,
                        )
                      }
                    >
                      <X size={14} /> 사진 빼기
                    </button>
                  )}
                  {photo && (view.pending || view.removeImage) && (
                    <button
                      type="button"
                      className="btn sm"
                      onClick={() => setRecordView((prev) => (prev ? { ...prev, pending: null, removeImage: false } : prev))}
                    >
                      되돌리기
                    </button>
                  )}
                </div>
              )}

              <form className="record-edit" onSubmit={saveRecord}>
                {/* 돌봄 낱말은 메모 맨 앞에 들어간다. 다시 누르면 빠진다. */}
                <div className="care-pick record-edit-note" role="group" aria-label="돌봄">
                  {CARE_KINDS.map((item) => (
                    <button
                      key={item}
                      type="button"
                      className={`care-chip${kind === item ? " on" : ""}`}
                      aria-pressed={kind === item}
                      onClick={() => setDraft({ note: withCare(view.draft.note, kind === item ? null : item) })}
                    >
                      <CareArt kind={item} />
                      {item}
                    </button>
                  ))}
                </div>

                <label className="field">
                  <span className="meta">식물</span>
                  <select className="select" value={view.draft.plantId} onChange={(event) => setDraft({ plantId: event.target.value })}>
                    <option value="">공통</option>
                    {plantChoices(view.draft.plantId).map((plant) => (
                      <option key={plant.id} value={plant.id}>{plant.name}</option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  <span className="meta">날짜{view.dateHint && <em className="date-hint"> · {view.dateHint}</em>}</span>
                  <input
                    className="input"
                    type="date"
                    max={today}
                    value={view.draft.capturedAt}
                    onChange={(event) => {
                      const capturedAt = event.target.value;
                      setRecordView((prev) =>
                        prev
                          ? { ...prev, draft: { ...prev.draft, capturedAt }, dateAuto: false, dateHint: "", error: "" }
                          : prev,
                      );
                    }}
                  />
                </label>

                <label className="field record-edit-note">
                  <textarea
                    className="input textarea"
                    maxLength={500}
                    rows={3}
                    placeholder="메모"
                    aria-label="메모"
                    value={view.draft.note}
                    onChange={(event) => setDraft({ note: event.target.value })}
                  />
                </label>

                {view.error && <p className="record-error" role="alert">{view.error}</p>}

                <div className="record-edit-actions">
                  {photo && (
                    <button
                      type="button"
                      className="btn danger"
                      disabled={isBusy(`photo:${photo.id}`) || saving}
                      onClick={() => deleteRecord(photo)}
                    >
                      <Trash2 size={15} /> 삭제
                    </button>
                  )}
                  {photo?.plant_id && (
                    <button
                      type="button"
                      className="btn"
                      onClick={() => {
                        const plantId = photo.plant_id as string;
                        setRecordView(null);
                        openPlantAnalysis(plantId);
                      }}
                    >
                      식물 정보
                    </button>
                  )}
                  <button type="submit" className="btn primary" disabled={saving || preparing || !recordDirty(view)}>
                    <Check size={15} /> {saving ? "저장 중" : "저장"}
                  </button>
                </div>
              </form>
            </div>
          </div>
        );
      })()}

      {/* 관리판 카드의 사진 단추가 여는 파일 입력. 화면에는 안 보인다. */}
      <input
        ref={quickFileRef}
        className="photo-pick-input"
        type="file"
        accept="image/*"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(event) => onQuickFile(event.target.files?.[0] ?? null)}
      />

      {flash && (
        <div className="flash" role="status">
          <Check size={15} /> {flash}
        </div>
      )}

      {settingsPlant && (
        <div className="modal-backdrop" onClick={() => setSettingsPlantId(null)}>
          <div className="modal" role="dialog" aria-modal="true" onClick={(event) => event.stopPropagation()}>
            <div className="modal-head">
              <h2><Settings size={18} /> {settingsPlant.name} 설정</h2>
              <button className="icon-btn" onClick={() => setSettingsPlantId(null)}><X size={16} /></button>
            </div>

            <div className="modal-body">
              <label className="sensor-link-row">
                <span>토양센서</span>
                <select
                  value={settingsPlant.soil_sensor_enabled ? settingsPlant.soil_sensor_device_id ?? "" : ""}
                  onChange={(event) => connectSoilSensor(settingsPlant, event.target.value)}
                >
                  <option value="">미지정</option>
                  {availableSensorDevices.map((deviceId) => (
                    <option key={deviceId} value={deviceId}>{deviceId}</option>
                  ))}
                </select>
              </label>

              <p className="hint">
                자동급수 기준과 펌프 테스트는 &lsquo;급수&rsquo; 탭에서 모든 식물을 한 번에 다룹니다.
              </p>

              <button
                className="btn"
                onClick={() => {
                  setSettingsPlantId(null);
                  setActiveTab("water");
                }}
              >
                <Droplets size={15} /> 급수 설정 열기
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
