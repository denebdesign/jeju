import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const IS_PROD = process.env.NODE_ENV === 'production';
const PORT = Number(process.env.PORT || (IS_PROD ? 8080 : 3000));
const FETCH_TIMEOUT_MS = 10000;

/**
 * 환경변수 키 정리 (복사 시 섞이는 따옴표·공백·줄바꿈 제거)
 * 주의: 키 값은 절대 응답이나 로그에 출력하지 않습니다.
 */
function sanitizeKey(raw: string | undefined): string {
  return (raw ?? '').trim().replace(/^["']|["']$/g, '').replace(/\s+/g, '');
}

const KAC_FLIGHT_API_KEY = sanitizeKey(process.env.KAC_FLIGHT_API_KEY);
const KMA_WEATHER_API_KEY = sanitizeKey(process.env.KMA_WEATHER_API_KEY);
const KOMSA_FERRY_API_KEY = sanitizeKey(process.env.KOMSA_FERRY_API_KEY);

const ALLOWED_ORIGINS = new Set(
  (process.env.ALLOWED_ORIGINS ?? process.env.ALLOWED_ORIGIN ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
);

/**
 * 인메모리 TTL 캐시 + 장애 시 이전 정상 응답(Stale Fallback)
 */
interface CacheEntry<T> {
  data: T;
  updatedAtKst: string;
  fetchedAtMs: number;
  ttlMs: number;
}

const cacheStore = new Map<string, CacheEntry<unknown>>();

function getCached<T>(key: string): { entry: CacheEntry<T>; isFresh: boolean } | null {
  const raw = cacheStore.get(key) as CacheEntry<T> | undefined;
  if (!raw) return null;
  const isFresh = Date.now() - raw.fetchedAtMs < raw.ttlMs;
  return { entry: raw, isFresh };
}

function setCached<T>(key: string, data: T, ttlMs: number): CacheEntry<T> {
  const entry: CacheEntry<T> = {
    data,
    updatedAtKst: formatNowKst(),
    fetchedAtMs: Date.now(),
    ttlMs,
  };
  cacheStore.set(key, entry);
  return entry;
}

function formatNowKst(date: Date = new Date()): string {
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

/**
 * 공공데이터포털 Encoding/Decoding 인증키 후보 생성
 * (키 자체는 절대 로그/응답에 포함하지 않습니다)
 */
function buildServiceKeyVariants(rawKey: string): string[] {
  const variants: string[] = [];
  if (rawKey.includes('%')) {
    variants.push(rawKey);
    try {
      const decoded = decodeURIComponent(rawKey);
      if (decoded !== rawKey) variants.push(encodeURIComponent(decoded));
    } catch {
      // ignore malformed percent sequence
    }
  } else {
    variants.push(encodeURIComponent(rawKey));
    variants.push(rawKey);
  }
  return Array.from(new Set(variants));
}

/** 안전한 짧은 에러 코드만 추출 (키/URL 절대 포함 금지) */
function sanitizeErrorReason(err: unknown): string {
  if (!(err instanceof Error)) return 'UNKNOWN_ERROR';
  if (err.name === 'AbortError') return 'UPSTREAM_TIMEOUT';
  const msg = err.message || 'ERROR';
  // 키가 섞일 가능성을 원천 차단하기 위해 짧은 상태 코드/영문·숫자·밑줄·콜론만 허용
  const cleaned = msg.replace(/[^A-Za-z0-9_:.\-\s]/g, '').trim().slice(0, 64);
  return cleaned || 'UPSTREAM_ERROR';
}

/** 타임아웃 포함 외부 공공 API 호출 (허용된 공식 공공 호스트만 사용) */
async function fetchExternalText(url: string, accept: string): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        Accept: accept,
        'User-Agent': 'JejuFlightCheck/1.0',
      },
    });
    if (!res.ok) {
      throw new Error(`HTTP_${res.status}`);
    }
    return await res.text();
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw err;
    }
    if (err instanceof Error && /^HTTP_\d+$/.test(err.message)) {
      throw err;
    }
    const causeCode =
      err instanceof Error && typeof (err as { cause?: { code?: string } }).cause?.code === 'string'
        ? (err as { cause?: { code?: string } }).cause!.code!
        : 'FETCH_FAILED';
    throw new Error(`NET_${causeCode}`);
  } finally {
    clearTimeout(timer);
  }
}

/** XML 태그 텍스트 안전 추출 */
function extractXmlBlocks(xml: string, tag: string): string[] {
  const regex = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, 'gi');
  const results: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = regex.exec(xml)) !== null) {
    results.push(match[1]);
  }
  return results;
}

function extractXmlValue(block: string, tag: string): string {
  const regex = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, 'i');
  const match = regex.exec(block);
  if (!match) return '';
  return match[1]
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .trim();
}

function extractPortalErrorCode(bodyText: string): string | null {
  const returnReasonCode = extractXmlValue(bodyText, 'returnReasonCode');
  const resultCode = extractXmlValue(bodyText, 'resultCode');
  const errMsg = extractXmlValue(bodyText, 'errMsg');
  const returnAuthMsg = extractXmlValue(bodyText, 'returnAuthMsg');
  if (returnReasonCode && returnReasonCode !== '00') {
    return `PORTAL_${returnReasonCode}_${(returnAuthMsg || errMsg || 'ERR').slice(0, 32)}`;
  }
  if (resultCode && resultCode !== '00') {
    return `CODE_${resultCode}`;
  }
  if (errMsg) {
    return `ERR_${errMsg.slice(0, 32)}`;
  }
  return null;
}

function formatHhmm(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.length >= 4) {
    return `${digits.slice(0, 2)}:${digits.slice(2, 4)}`;
  }
  return raw || '--:--';
}

function normalizeRouteCategory(airportName: string): string {
  if (airportName.includes('김포')) return '김포';
  if (airportName.includes('김해') || airportName.includes('부산')) return '김해/부산';
  if (airportName.includes('청주')) return '청주';
  if (airportName.includes('대구')) return '대구';
  if (airportName.includes('광주')) return '광주';
  return '기타';
}

function normalizeFlightStatus(rmk: string): {
  status: '정상' | '지연' | '결항' | '수속중' | '출발';
  signal: 'normal' | 'caution' | 'danger';
} {
  if (rmk.includes('결항')) return { status: '결항', signal: 'danger' };
  if (rmk.includes('지연')) return { status: '지연', signal: 'caution' };
  if (rmk.includes('수속') || rmk.includes('탑승')) return { status: '수속중', signal: 'normal' };
  if (rmk.includes('출발')) return { status: '출발', signal: 'normal' };
  return { status: '정상', signal: 'normal' };
}

function windDegToKorean(deg: number): string {
  const dirs = ['북풍', '북동풍', '동풍', '남동풍', '남풍', '남서풍', '서풍', '북서풍'];
  const idx = Math.round(((deg % 360) + 360) % 360 / 45) % 8;
  return dirs[idx] ?? '북풍';
}

function getKstParts(date: Date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? '0');
  const h = get('hour');
  return {
    year: get('year'),
    month: get('month'),
    day: get('day'),
    hour: h === 24 ? 0 : h,
    minute: get('minute'),
  };
}

function getKmaBaseDateTime(hoursAgoOffset = 0, date: Date = new Date()): {
  baseDate: string;
  baseTime: string;
} {
  const p = getKstParts(date);
  const baseUtc = new Date(Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute));
  // 초단기실황은 매 정시 생성 후 약 40~45분 뒤 안정 제공
  if (p.minute < 45) {
    baseUtc.setUTCHours(baseUtc.getUTCHours() - 1);
  }
  if (hoursAgoOffset > 0) {
    baseUtc.setUTCHours(baseUtc.getUTCHours() - hoursAgoOffset);
  }
  const yyyy = baseUtc.getUTCFullYear();
  const mm = String(baseUtc.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(baseUtc.getUTCDate()).padStart(2, '0');
  const hh = String(baseUtc.getUTCHours()).padStart(2, '0');
  return { baseDate: `${yyyy}${mm}${dd}`, baseTime: `${hh}00` };
}

function getKmaAdvisoryDates(date: Date = new Date()): { fromTmFc: string; toTmFc: string } {
  const p = getKstParts(date);
  const toUtc = new Date(Date.UTC(p.year, p.month - 1, p.day));
  const fromUtc = new Date(toUtc);
  fromUtc.setUTCDate(fromUtc.getUTCDate() - 1);
  const fmt = (d: Date) =>
    `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(
      d.getUTCDate()
    ).padStart(2, '0')}`;
  return { fromTmFc: fmt(fromUtc), toTmFc: fmt(toUtc) };
}

// ------------------------------------------------------------------
// 1. 한국공항공사(KAC) 실시간 항공기 운항정보 조회
// ------------------------------------------------------------------
async function loadKacFlights() {
  const keyVariants = buildServiceKeyVariants(KAC_FLIGHT_API_KEY);
  const baseUrls = [
    'https://openapi.airport.co.kr/service/rest/FlightStatusList/getFlightStatusList',
    'http://openapi.airport.co.kr/service/rest/FlightStatusList/getFlightStatusList',
  ];

  let lastError: unknown = new Error('KAC_EMPTY');

  for (const baseUrl of baseUrls) {
    for (const key of keyVariants) {
      try {
        const fetchDirection = async (ioType: 'O' | 'I') => {
          const url = `${baseUrl}?serviceKey=${key}&schAirCode=CJU&schIOType=${ioType}&numOfRows=40&pageNo=1`;
          const xml = await fetchExternalText(url, 'application/xml, text/xml');
          const portalErr = extractPortalErrorCode(xml);
          if (portalErr) {
            throw new Error(`KAC_${portalErr}`);
          }
          const items = extractXmlBlocks(xml, 'item');
          return items.map((block, index) => {
            const flightNo = extractXmlValue(block, 'airFln') || `FLT${index}`;
            const airline = extractXmlValue(block, 'airlineKorean') || '항공사';
            const boardingKor =
              extractXmlValue(block, 'boardingKor') || (ioType === 'O' ? '제주' : '기타');
            const arrivedKor =
              extractXmlValue(block, 'arrivedKor') || (ioType === 'I' ? '제주' : '기타');
            const std = formatHhmm(extractXmlValue(block, 'std'));
            const etdRaw = extractXmlValue(block, 'etd');
            const etd = etdRaw ? formatHhmm(etdRaw) : undefined;
            const gate = extractXmlValue(block, 'gate') || undefined;
            const rmkKor = extractXmlValue(block, 'rmkKor') || '';
            const mapped = normalizeFlightStatus(rmkKor);
            const otherAirport = ioType === 'O' ? arrivedKor : boardingKor;
            const routeCategory = normalizeRouteCategory(otherAirport);

            return {
              id: `${ioType}-${flightNo}-${std}-${index}`,
              flightNo,
              airline,
              direction: ioType === 'O' ? ('departure' as const) : ('arrival' as const),
              route: `${boardingKor} → ${arrivedKor}`,
              destination: routeCategory,
              scheduledTime: std,
              estimatedTime: etd && etd !== std ? etd : undefined,
              gate,
              status: mapped.status,
              reason:
                mapped.status === '결항' || mapped.status === '지연'
                  ? rmkKor || (mapped.status === '결항' ? '운항 통제 또는 기상 사유' : '운항 지연')
                  : undefined,
            };
          });
        };

        const [departures, arrivals] = await Promise.all([fetchDirection('O'), fetchDirection('I')]);
        const combined = [...departures, ...arrivals];
        if (combined.length === 0) {
          throw new Error('KAC_EMPTY_LIST');
        }
        return combined;
      } catch (err) {
        lastError = err;
      }
    }
  }

  throw lastError;
}

// ------------------------------------------------------------------
// 2. 기상청(KMA) 초단기실황 + 기상특보 조회
// ------------------------------------------------------------------
const JEJU_GRIDS = [
  { id: 'airport', regionName: '제주공항', areaDetail: '용담 · 활주로', nx: 53, ny: 38 },
  { id: 'north', regionName: '북부 / 제주시', areaDetail: '제주항 · 애월', nx: 53, ny: 38 },
  { id: 'east', regionName: '동부 / 성산·우도', areaDetail: '성산포항 · 종달항', nx: 60, ny: 37 },
  { id: 'west', regionName: '서부 / 모슬포·한림', areaDetail: '운진항 · 협재', nx: 48, ny: 35 },
  { id: 'south', regionName: '남부 / 서귀포', areaDetail: '중문 · 송악산', nx: 52, ny: 33 },
];

async function fetchKmaGrid(nx: number, ny: number) {
  const keyVariants = buildServiceKeyVariants(KMA_WEATHER_API_KEY);
  let lastError: unknown = new Error('KMA_GRID_FAILED');

  for (const key of keyVariants) {
    for (const offset of [0, 1]) {
      const { baseDate, baseTime } = getKmaBaseDateTime(offset);
      try {
        const url =
          `https://apis.data.go.kr/1360000/VilageFcstInfoService_2.0/getUltraSrtNcst` +
          `?serviceKey=${key}&dataType=JSON&numOfRows=50&pageNo=1` +
          `&base_date=${baseDate}&base_time=${baseTime}&nx=${nx}&ny=${ny}`;
        const text = await fetchExternalText(url, 'application/json, text/xml');
        if (!text.trim().startsWith('{')) {
          const portalErr = extractPortalErrorCode(text);
          throw new Error(`KMA_${portalErr ?? 'NON_JSON'}`);
        }
        const json = JSON.parse(text) as {
          response?: {
            header?: { resultCode?: string; resultMsg?: string };
            body?: { items?: { item?: Array<{ category: string; obsrValue: string }> } };
          };
        };
        const resultCode = json.response?.header?.resultCode;
        if (resultCode && resultCode !== '00') {
          if (resultCode === '03' && offset === 0) {
            continue; // 최신 정시 미발표 시 1시간 전 재조회
          }
          throw new Error(`KMA_CODE_${resultCode}`);
        }
        const items = json.response?.body?.items?.item ?? [];
        if (items.length === 0) {
          if (offset === 0) continue;
          throw new Error('KMA_EMPTY_ITEMS');
        }
        const valueMap = new Map(items.map((it) => [it.category, Number(it.obsrValue)]));
        return {
          temperatureC: Math.round(valueMap.get('T1H') ?? 15),
          windSpeedMs: Number((valueMap.get('WSD') ?? 0).toFixed(1)),
          windDirection: windDegToKorean(valueMap.get('VEC') ?? 0),
          precipitationMm: Number((valueMap.get('RN1') ?? 0).toFixed(1)),
        };
      } catch (err) {
        lastError = err;
      }
    }
  }

  throw lastError;
}

async function fetchKmaAdvisories() {
  const key = buildServiceKeyVariants(KMA_WEATHER_API_KEY)[0];
  const { fromTmFc, toTmFc } = getKmaAdvisoryDates();
  const url =
    `https://apis.data.go.kr/1360000/WthrWrnInfoService/getWthrWrnList` +
    `?serviceKey=${key}&dataType=JSON&numOfRows=10&pageNo=1&stnId=184` +
    `&fromTmFc=${fromTmFc}&toTmFc=${toTmFc}`;
  const text = await fetchExternalText(url, 'application/json');
  if (!text.trim().startsWith('{')) return [];
  const json = JSON.parse(text) as {
    response?: { body?: { items?: { item?: Array<{ title?: string; tmFc?: string }> } } };
  };
  const items = json.response?.body?.items?.item ?? [];
  return items
    .filter((it) => it.title && !it.title.includes('해제'))
    .slice(0, 4)
    .map((it, idx) => {
      const title = String(it.title ?? '').trim();
      const isDanger = title.includes('경보') || title.includes('태풍');
      const tm = String(it.tmFc ?? '');
      const issuedAt =
        tm.length >= 12 ? `${tm.slice(8, 10)}:${tm.slice(10, 12)} 발표` : '최신 발표';
      return {
        id: `kma-adv-${idx}`,
        title: title.replace(/^\[[^\]]+\]\s*/, '').slice(0, 24) || '기상특보',
        area: '제주도 일원',
        level: isDanger ? ('danger' as const) : ('caution' as const),
        issuedAt,
        summary: '출발 전 기상청과 항공사·선사 최신 공지를 함께 확인해 주세요.',
      };
    });
}

async function loadKmaWeather() {
  const uniqueGrids = new Map<string, ReturnType<typeof fetchKmaGrid>>();
  const getGrid = (nx: number, ny: number) => {
    const k = `${nx},${ny}`;
    let p = uniqueGrids.get(k);
    if (!p) {
      p = fetchKmaGrid(nx, ny);
      uniqueGrids.set(k, p);
    }
    return p;
  };

  const [gridResults, advisories] = await Promise.all([
    Promise.all(JEJU_GRIDS.map((g) => getGrid(g.nx, g.ny))),
    fetchKmaAdvisories().catch(() => []),
  ]);

  const regions = JEJU_GRIDS.map((g, idx) => {
    const obs = gridResults[idx];
    const wind = obs.windSpeedMs;
    const estWave = Number(Math.max(0.4, Math.min(6.5, wind * 0.21)).toFixed(1));
    const signal: 'normal' | 'caution' | 'danger' =
      wind >= 14 || obs.precipitationMm >= 20
        ? 'danger'
        : wind >= 9 || obs.precipitationMm >= 5
        ? 'caution'
        : 'normal';
    const condition =
      obs.precipitationMm >= 10
        ? '강한 비'
        : obs.precipitationMm > 0
        ? '비 조금'
        : wind >= 10
        ? '바람 강함'
        : '맑음 · 구름 조금';

    return {
      id: g.id,
      regionName: g.regionName,
      areaDetail: g.areaDetail,
      condition,
      signal,
      temperatureC: obs.temperatureC,
      windSpeedMs: wind,
      windDirection: obs.windDirection,
      precipitationMm: obs.precipitationMm,
      visibilityKm: obs.precipitationMm >= 10 ? 3.5 : obs.precipitationMm > 0 ? 7.5 : 14.0,
      waveHeightM: estWave,
    };
  });

  const airport = regions[0];
  const hasDanger = advisories.some((a) => a.level === 'danger') || airport.windSpeedMs >= 16;
  const hasCaution = advisories.length > 0 || airport.windSpeedMs >= 9;

  return {
    regions,
    advisories,
    summary: {
      level: hasDanger ? ('warning' as const) : hasCaution ? ('advisory' as const) : ('normal' as const),
      title: hasDanger
        ? '기상경보 발효 · 이동을 조심해 주세요'
        : hasCaution
        ? `지금 제주는 바람 ${airport.windSpeedMs.toFixed(1)}m/s · 주의가 필요해요`
        : '날씨가 맑아 비행기·배 모두 순조로워요',
      description: hasDanger
        ? '강한 비바람으로 결항·통제 가능성이 높아요. 실내에서 공지를 먼저 확인하세요.'
        : hasCaution
        ? '바람이 다소 강해 일부 항공편·여객선 시간이 바뀔 수 있어요.'
        : '제주 하늘길과 바닷길이 순조로운 편이에요. 출발 전 한 번 더 확인하세요.',
      windSpeedMs: airport.windSpeedMs,
      waveHeightM: airport.waveHeightM,
      temperatureC: airport.temperatureC,
      guideMessage: hasDanger
        ? `현재 제주공항 풍속이 ${airport.windSpeedMs.toFixed(1)}m/s로 매우 강해요. 무리하게 이동하지 말고 항공사·선사 공지를 먼저 확인하세요.`
        : hasCaution
        ? `지금 제주공항 바람은 ${airport.windSpeedMs.toFixed(1)}m/s예요. 일부 비행기나 배편이 지연·통제될 수 있으니 출발 전 공지를 꼭 확인하세요.`
        : `바람이 ${airport.windSpeedMs.toFixed(1)}m/s로 잔잔해 비행기·배 모두 타기 좋은 편이에요. 신분증만 챙겨 가볍게 다녀오세요.`,
    },
  };
}

// ------------------------------------------------------------------
// 3. 한국해양교통안전공단(KOMSA) 여객선 운항정보 조회
// ------------------------------------------------------------------
async function loadKomsaFerries() {
  const keyVariants = buildServiceKeyVariants(KOMSA_FERRY_API_KEY);
  const { toTmFc: todayYmd } = getKmaAdvisoryDates();
  const endpoints = [
    (k: string) =>
      `https://apis.data.go.kr/1192000/selectOperationInfoList/getOperationInfoList?serviceKey=${k}&type=json&numOfRows=50&pageNo=1`,
    (k: string) =>
      `https://apis.data.go.kr/B554035/oprt-schd-info-v2/getOprtSchdInfo?serviceKey=${k}&type=json&numOfRows=50&pageNo=1&depDt=${todayYmd}`,
  ];
  let lastError: unknown = new Error('KOMSA_FAILED');

  for (const buildUrl of endpoints) {
    for (const key of keyVariants) {
      try {
        const url = buildUrl(key);
        const text = await fetchExternalText(url, 'application/json, application/xml, text/xml');

        const isJson = text.trim().startsWith('{') || text.trim().startsWith('[');
        let rawItems: Array<Record<string, string>> = [];

        if (isJson) {
          const parsed = JSON.parse(text) as {
            response?: {
              header?: { resultCode?: string };
              body?: { items?: { item?: Array<Record<string, string>> } | Array<Record<string, string>> };
            };
            items?: Array<Record<string, string>>;
          };
          const code = parsed.response?.header?.resultCode;
          if (code && code !== '00') {
            throw new Error(`KOMSA_CODE_${code}`);
          }
          const bodyItems = parsed.response?.body?.items;
          if (Array.isArray(bodyItems)) {
            rawItems = bodyItems;
          } else {
            rawItems = bodyItems?.item ?? parsed.items ?? [];
          }
        } else {
          const portalErr = extractPortalErrorCode(text);
          if (portalErr) {
            throw new Error(`KOMSA_${portalErr}`);
          }
          const blocks = extractXmlBlocks(text, 'item');
          rawItems = blocks.map((b) => ({
            routeNm:
              extractXmlValue(b, 'routeNm') ||
              extractXmlValue(b, 'wlnm') ||
              extractXmlValue(b, 'oprtRouteNm') ||
              extractXmlValue(b, 'licRouteNm'),
            depPort:
              extractXmlValue(b, 'depPort') ||
              extractXmlValue(b, 'strtPortNm') ||
              extractXmlValue(b, 'depNm'),
            arrPort:
              extractXmlValue(b, 'arrPort') ||
              extractXmlValue(b, 'endPortNm') ||
              extractXmlValue(b, 'arrNm'),
            opStatus:
              extractXmlValue(b, 'opStatus') ||
              extractXmlValue(b, 'operStatus') ||
              extractXmlValue(b, 'ctrlYn') ||
              extractXmlValue(b, 'rmk'),
            firstTm: extractXmlValue(b, 'firstTm') || extractXmlValue(b, 'depTime'),
            lastTm: extractXmlValue(b, 'lastTm') || extractXmlValue(b, 'arrTime'),
            reason:
              extractXmlValue(b, 'ctrlReason') ||
              extractXmlValue(b, 'ctrlRsn') ||
              extractXmlValue(b, 'reason'),
          }));
        }

        const jejuKeywords = [
          '제주',
          '우도',
          '성산',
          '종달',
          '마라도',
          '가파도',
          '모슬포',
          '송악산',
          '추자',
        ];
        const filtered = rawItems.filter((it) => {
          const joined = Object.values(it).join(' ');
          return jejuKeywords.some((kw) => joined.includes(kw));
        });

        if (filtered.length === 0) {
          throw new Error('KOMSA_EMPTY_JEJU_ROUTES');
        }

        return filtered.slice(0, 8).map((it, idx) => {
          const statusRaw = String(it.opStatus ?? it.operStatus ?? it.ctrlYn ?? it.rmk ?? '');
          let status: '정상운항' | '부분통제' | '전면통제' | '운항종료' | '확인필요' = '확인필요';
          if (statusRaw.includes('통제') && statusRaw.includes('부분')) status = '부분통제';
          else if (statusRaw.includes('결항') || statusRaw.includes('통제') || statusRaw === 'Y')
            status = '전면통제';
          else if (statusRaw.includes('종료') || statusRaw.includes('마감')) status = '운항종료';
          else if (statusRaw.includes('정상') || statusRaw === 'N') status = '정상운항';

          const routeName =
            it.routeNm ||
            it.oprtRouteNm ||
            it.licRouteNm ||
            (it.depPort && it.arrPort ? `${it.depPort} ↔ ${it.arrPort}` : `제주 항로 ${idx + 1}`);

          return {
            id: `komsa-${idx}`,
            routeName,
            ports:
              it.depPort && it.arrPort
                ? `${it.depPort} · ${it.arrPort}`
                : it.depNm || '제주 연안여객터미널',
            status,
            firstBoat: formatHhmm(String(it.firstTm ?? it.depTime ?? '08:00')),
            lastBoat: formatHhmm(String(it.lastTm ?? it.arrTime ?? '17:00')),
            reason: it.reason || it.ctrlRsn || undefined,
            notice:
              status === '운항종료'
                ? '오늘 운항이 마감되었어요. 내일 첫배를 확인해 주세요.'
                : '바다 날씨는 수시로 바뀌니 출발 전 선사 공지도 꼭 확인하세요.',
            officialUrl: 'https://mtis.komsa.or.kr/',
          };
        });
      } catch (err) {
        lastError = err;
      }
    }
  }

  throw lastError;
}

// ------------------------------------------------------------------
// Express 앱 구성
// ------------------------------------------------------------------
async function startServer() {
  const app = express();
  app.disable('x-powered-by');

  app.use('/api', (req, res, next) => {
    const origin = req.headers.origin;
    if (origin && ALLOWED_ORIGINS.has(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Accept');
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      updatedAtKst: formatNowKst(),
      configured: {
        flights: Boolean(KAC_FLIGHT_API_KEY),
        weather: Boolean(KMA_WEATHER_API_KEY),
        ferries: Boolean(KOMSA_FERRY_API_KEY),
      },
    });
  });

  app.get('/api/flights', async (_req: Request, res: Response) => {
    if (!KAC_FLIGHT_API_KEY) {
      res.json({
        items: [],
        cacheStatus: 'UNCONFIGURED',
        updatedAtKst: formatNowKst(),
        warning: 'KAC_KEY_MISSING',
      });
      return;
    }
    const cached = getCached<Awaited<ReturnType<typeof loadKacFlights>>>('flights');
    if (cached?.isFresh) {
      res.json({
        items: cached.entry.data,
        cacheStatus: 'HIT',
        updatedAtKst: cached.entry.updatedAtKst,
        warning: null,
      });
      return;
    }
    try {
      const items = await loadKacFlights();
      const saved = setCached('flights', items, 60_000);
      res.json({
        items: saved.data,
        cacheStatus: 'MISS',
        updatedAtKst: saved.updatedAtKst,
        warning: null,
      });
    } catch (err) {
      const reason = sanitizeErrorReason(err);
      console.error(`[api/flights] upstream failed: ${reason}`);
      if (cached) {
        res.json({
          items: cached.entry.data,
          cacheStatus: 'STALE',
          updatedAtKst: cached.entry.updatedAtKst,
          warning: '실시간 응답이 지연되어 직전 조회 정보를 보여드리고 있어요.',
        });
        return;
      }
      res.status(502).json({
        items: [],
        cacheStatus: 'ERROR',
        updatedAtKst: formatNowKst(),
        warning: 'FLIGHTS_UNAVAILABLE',
        detail: reason,
      });
    }
  });

  app.get('/api/ferries', async (_req: Request, res: Response) => {
    if (!KOMSA_FERRY_API_KEY) {
      res.json({
        items: [],
        cacheStatus: 'UNCONFIGURED',
        updatedAtKst: formatNowKst(),
        warning: 'KOMSA_KEY_MISSING',
      });
      return;
    }
    const cached = getCached<Awaited<ReturnType<typeof loadKomsaFerries>>>('ferries');
    if (cached?.isFresh) {
      res.json({
        items: cached.entry.data,
        cacheStatus: 'HIT',
        updatedAtKst: cached.entry.updatedAtKst,
        warning: null,
      });
      return;
    }
    try {
      const items = await loadKomsaFerries();
      const saved = setCached('ferries', items, 120_000);
      res.json({
        items: saved.data,
        cacheStatus: 'MISS',
        updatedAtKst: saved.updatedAtKst,
        warning: null,
      });
    } catch (err) {
      const reason = sanitizeErrorReason(err);
      console.error(`[api/ferries] upstream failed: ${reason}`);
      if (cached) {
        res.json({
          items: cached.entry.data,
          cacheStatus: 'STALE',
          updatedAtKst: cached.entry.updatedAtKst,
          warning: '해양 정보 응답이 지연되어 직전 조회 정보를 보여드리고 있어요.',
        });
        return;
      }
      res.status(502).json({
        items: [],
        cacheStatus: 'ERROR',
        updatedAtKst: formatNowKst(),
        warning: 'FERRIES_UNAVAILABLE',
        detail: reason,
      });
    }
  });

  app.get('/api/weather', async (_req: Request, res: Response) => {
    if (!KMA_WEATHER_API_KEY) {
      res.json({
        summary: null,
        regions: [],
        advisories: [],
        cacheStatus: 'UNCONFIGURED',
        updatedAtKst: formatNowKst(),
        warning: 'KMA_KEY_MISSING',
      });
      return;
    }
    const cached = getCached<Awaited<ReturnType<typeof loadKmaWeather>>>('weather');
    if (cached?.isFresh) {
      res.json({
        ...cached.entry.data,
        cacheStatus: 'HIT',
        updatedAtKst: cached.entry.updatedAtKst,
        warning: null,
      });
      return;
    }
    try {
      const weather = await loadKmaWeather();
      const saved = setCached('weather', weather, 180_000);
      res.json({
        ...saved.data,
        cacheStatus: 'MISS',
        updatedAtKst: saved.updatedAtKst,
        warning: null,
      });
    } catch (err) {
      const reason = sanitizeErrorReason(err);
      console.error(`[api/weather] upstream failed: ${reason}`);
      if (cached) {
        res.json({
          ...cached.entry.data,
          cacheStatus: 'STALE',
          updatedAtKst: cached.entry.updatedAtKst,
          warning: '기상청 응답이 지연되어 직전 조회 정보를 보여드리고 있어요.',
        });
        return;
      }
      res.status(502).json({
        summary: null,
        regions: [],
        advisories: [],
        cacheStatus: 'ERROR',
        updatedAtKst: formatNowKst(),
        warning: 'WEATHER_UNAVAILABLE',
        detail: reason,
      });
    }
  });

  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ ok: false, error: 'API route not found' });
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const rootDist = path.resolve(__dirname, 'dist');
    const parentDist = path.resolve(__dirname, '..', 'dist');
    const distDir = fs.existsSync(rootDist) ? rootDist : parentDist;
    const indexHtml = path.resolve(distDir, 'index.html');
    if (fs.existsSync(distDir)) {
      app.use(
        '/assets',
        express.static(path.resolve(distDir, 'assets'), { maxAge: '1y', immutable: true })
      );
      app.use(express.static(distDir));
      app.get('*', (_req: Request, res: Response) => {
        res.sendFile(indexHtml);
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[비행기떠요?] Server listening on port ${PORT} (${IS_PROD ? 'production' : 'development'})`);
  });
}

void startServer();
