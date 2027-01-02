import 'dotenv/config';
import dns from 'dns';
import express, { type Request, type Response } from 'express';
import fs from 'fs';
import http from 'http';
import https from 'https';
import path from 'path';
import { fileURLToPath } from 'url';

// 공공데이터포털(apis.data.go.kr) IPv6 지연/타임아웃 방지: IPv4 우선 사용
dns.setDefaultResultOrder('ipv4first');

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
  if (err.name === 'AbortError') {
    return err.message.startsWith('UPSTREAM_TIMEOUT_') ? err.message : 'UPSTREAM_TIMEOUT';
  }
  const msg = err.message || 'ERROR';
  // 키가 섞일 가능성을 원천 차단하기 위해 짧은 상태 코드/영문·숫자·밑줄·콜론·파이프만 허용
  const cleaned = msg.replace(/[^A-Za-z0-9_:.\-|/\s]/g, '').trim().slice(0, 220);
  return cleaned || 'UPSTREAM_ERROR';
}

/** 키/인증 관련 오류인지 판별 (404/400 파라미터 오류 시 불필요한 키 재시도 방지) */
function isLikelyAuthError(err: unknown): boolean {
  const code = sanitizeErrorReason(err);
  return (
    code.includes('HTTP_401') ||
    code.includes('HTTP_403') ||
    code.includes('PORTAL_20') ||
    code.includes('PORTAL_30') ||
    code.includes('PORTAL_31') ||
    code.includes('PORTAL_32') ||
    code.includes('SERVICE_KEY') ||
    code.includes('ERR_SERVICE') ||
    code.includes('UNREGISTERED')
  );
}

/**
 * 타임아웃·IPv4 강제(family: 4, Connection: close) 외부 공공 API 호출
 * Node 22 undici(fetch)의 IPv6/keep-alive 지연으로 apis.data.go.kr 타임아웃이 발생하는 문제를 방지합니다.
 */
async function fetchExternalText(
  rawUrl: string,
  accept: string,
  timeoutMs: number = FETCH_TIMEOUT_MS,
  options?: { minimalHeaders?: boolean }
): Promise<string> {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('INVALID_PROTOCOL');
  }
  const client = parsed.protocol === 'https:' ? https : http;
  const headers: Record<string, string> = options?.minimalHeaders
    ? {
        Accept: accept,
        'User-Agent': 'curl/8.5.0',
      }
    : {
        Accept: accept,
        'Accept-Encoding': 'identity',
        Connection: 'close',
        'User-Agent': 'curl/8.5.0',
      };

  return new Promise<string>((resolve, reject) => {
    let settled = false;
    let socketConnected = false;
    let tlsSecured = parsed.protocol === 'http:';
    let gotResponse = false;
    let resStatus = 0;
    let receivedBytes = 0;
    let contentLength = '';
    let transferEncoding = '';
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      fn();
    };

    const req = client.request(
      parsed,
      {
        method: 'GET',
        family: 4,
        agent: false,
        headers,
      },
      (res) => {
        gotResponse = true;
        resStatus = res.statusCode ?? 0;
        contentLength = String(res.headers['content-length'] ?? '').replace(/[^0-9]/g, '');
        transferEncoding = String(res.headers['transfer-encoding'] ?? '')
          .replace(/[^A-Za-z0-9_-]/g, '')
          .slice(0, 12);
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => {
          receivedBytes += chunk.length;
          chunks.push(chunk);
        });
        res.on('error', (err: NodeJS.ErrnoException) => {
          finish(() => reject(new Error(`NET_${err.code || 'STREAM_ERR'}`)));
        });
        res.on('end', () => {
          const body = Buffer.concat(chunks).toString('utf8');
          const status = res.statusCode ?? 0;
          if (status < 200 || status >= 300) {
            const portalErr = extractPortalErrorCode(body);
            finish(() =>
              reject(new Error(`HTTP_${status}${portalErr ? `_${portalErr}` : ''}`))
            );
            return;
          }
          finish(() => resolve(body));
        });
      }
    );

    req.on('socket', (sock) => {
      sock.once('connect', () => {
        socketConnected = true;
      });
      sock.once('secureConnect', () => {
        tlsSecured = true;
      });
    });

    const timer = setTimeout(() => {
      let stage = 'TCP';
      if (gotResponse) {
        stage = `BODY_S${resStatus}_B${receivedBytes}${contentLength ? `_CL${contentLength}` : ''}${
          transferEncoding ? `_TE_${transferEncoding}` : ''
        }`;
      } else if (tlsSecured) {
        stage = 'HDR';
      } else if (socketConnected) {
        stage = 'TLS';
      }
      const abortErr = new Error(`UPSTREAM_TIMEOUT_${stage}`);
      abortErr.name = 'AbortError';
      req.destroy();
      finish(() => reject(abortErr));
    }, timeoutMs);

    req.on('close', () => clearTimeout(timer));
    req.on('error', (err: NodeJS.ErrnoException) => {
      clearTimeout(timer);
      finish(() => reject(new Error(`NET_${err.code || 'FETCH_FAILED'}`)));
    });

    req.end();
  });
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
  const trimmed = bodyText.trim();
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as Record<string, unknown>;
      const resp = (parsed.response ?? parsed) as Record<string, unknown>;
      const header = (resp.header ?? {}) as Record<string, unknown>;
      const code = String(header.resultCode ?? parsed.resultCode ?? '');
      const msg = String(header.resultMsg ?? parsed.resultMsg ?? parsed.errMsg ?? '');
      if (code && code !== '00' && code !== '0' && code !== '200') {
        return `CODE_${code}${msg ? `_${msg.replace(/[^A-Za-z0-9_:=()\-]/g, '').slice(0, 72)}` : ''}`;
      }
      const openErr = (parsed.OpenAPI_ServiceResponse as Record<string, unknown> | undefined)
        ?.cmmMsgHeader as Record<string, unknown> | undefined;
      if (openErr?.returnReasonCode && String(openErr.returnReasonCode) !== '00') {
        const rc = String(openErr.returnReasonCode);
        const rm = String(openErr.returnAuthMsg ?? openErr.errMsg ?? '').replace(/[^A-Za-z0-9_:=()\-]/g, '').slice(0, 72);
        return `PORTAL_${rc}${rm ? `_${rm}` : ''}`;
      }
    } catch {
      // fall through to XML check
    }
  }
  const returnReasonCode = extractXmlValue(bodyText, 'returnReasonCode');
  const resultCode = extractXmlValue(bodyText, 'resultCode');
  const errMsg = extractXmlValue(bodyText, 'errMsg');
  const returnAuthMsg = extractXmlValue(bodyText, 'returnAuthMsg');
  if (returnReasonCode && returnReasonCode !== '00') {
    return `PORTAL_${returnReasonCode}_${(returnAuthMsg || errMsg || 'ERR').replace(/[^A-Za-z0-9_:=()\-]/g, '').slice(0, 72)}`;
  }
  if (resultCode && resultCode !== '00' && resultCode !== '0' && resultCode !== '200') {
    return `CODE_${resultCode}`;
  }
  if (errMsg) {
    return `ERR_${errMsg.replace(/[^A-Za-z0-9_:=()\-]/g, '').slice(0, 72)}`;
  }
  return null;
}

type GenericRecord = Record<string, string>;

/** XML 단일 블록 내 모든 단순 리프 태그를 key-value 맵으로 변환 */
function xmlBlockToRecord(block: string): GenericRecord {
  const rec: GenericRecord = {};
  const regex = /<([A-Za-z0-9_:-]+)(?:\s[^>]*)?>([^<]*(?:<!\[CDATA\[[\s\S]*?\]\]>[^<]*)*)<\/\1>/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(block)) !== null) {
    const key = match[1];
    const val = match[2]
      .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .trim();
    rec[key] = val;
  }
  return rec;
}

function normalizeJsonRecord(raw: unknown): GenericRecord | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const out: GenericRecord = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (v === null || v === undefined) continue;
    if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
      out[k] = String(v).trim();
    }
  }
  return Object.keys(out).length > 0 ? out : null;
}

/**
 * JSON/XML 공용 레코드 추출기
 * - 배열·단일객체 모두 대응
 * - 실패 시 값(Value) 없이 키 이름(Structure Hint)만 안전하게 반환
 */
function parseRecordsFromBody(bodyText: string): {
  records: GenericRecord[];
  errorCode: string | null;
  shapeHint: string;
} {
  const trimmed = bodyText.trim();
  const portalErr = extractPortalErrorCode(trimmed);
  if (portalErr) {
    return { records: [], errorCode: portalErr, shapeHint: portalErr };
  }

  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      if (Array.isArray(parsed)) {
        const recs = parsed.map(normalizeJsonRecord).filter((r): r is GenericRecord => Boolean(r));
        return { records: recs, errorCode: null, shapeHint: `ARR_${recs.length}` };
      }
      const obj = parsed as Record<string, unknown>;
      const resp = (obj.response && typeof obj.response === 'object'
        ? obj.response
        : obj) as Record<string, unknown>;
      const body = (resp.body && typeof resp.body === 'object'
        ? resp.body
        : resp) as Record<string, unknown>;
      const bodyItems = body.items;

      let candidate: unknown = null;
      if (Array.isArray(bodyItems)) {
        candidate = bodyItems;
      } else if (bodyItems && typeof bodyItems === 'object') {
        const item = (bodyItems as Record<string, unknown>).item;
        candidate = item ?? bodyItems;
      } else if (Array.isArray(obj.data)) {
        candidate = obj.data;
      } else if (Array.isArray(obj.items)) {
        candidate = obj.items;
      } else if (Array.isArray(obj.list)) {
        candidate = obj.list;
      } else if (Array.isArray(obj.result)) {
        candidate = obj.result;
      } else if (obj.data && typeof obj.data === 'object') {
        candidate = obj.data;
      }

      const list = Array.isArray(candidate)
        ? candidate
        : candidate && typeof candidate === 'object'
        ? [candidate]
        : [];
      const recs = list.map(normalizeJsonRecord).filter((r): r is GenericRecord => Boolean(r));
      const keys = Object.keys(obj)
        .slice(0, 4)
        .map((k) => k.replace(/[^A-Za-z0-9_]/g, '').slice(0, 12))
        .join('_');
      return {
        records: recs,
        errorCode: null,
        shapeHint: recs.length > 0 ? `N_${recs.length}` : `KEYS_${keys || 'EMPTY'}`,
      };
    } catch {
      return { records: [], errorCode: 'BAD_JSON', shapeHint: 'BAD_JSON' };
    }
  }

  // XML fallback
  const itemBlocks = extractXmlBlocks(trimmed, 'item');
  const rowBlocks = itemBlocks.length > 0 ? itemBlocks : extractXmlBlocks(trimmed, 'row');
  const recs = rowBlocks
    .map(xmlBlockToRecord)
    .filter((r) => Object.keys(r).length > 0);
  const rootTag = trimmed.match(/<([A-Za-z0-9_:-]+)(?:\s|>)/)?.[1] ?? 'NO_TAG';
  return {
    records: recs,
    errorCode: null,
    shapeHint: recs.length > 0 ? `XML_${recs.length}` : `XML_${rootTag.slice(0, 16)}`,
  };
}

/** 대소문자 무시 필드 별칭 조회 */
function pickField(record: GenericRecord, aliases: string[]): string {
  for (const name of aliases) {
    if (record[name]) return record[name];
  }
  const lowerEntries = Object.entries(record).map(([k, v]) => [k.toLowerCase(), v] as const);
  for (const name of aliases) {
    const target = name.toLowerCase();
    const found = lowerEntries.find(([k, v]) => k === target && v);
    if (found) return found[1];
  }
  return '';
}

function formatHhmm(raw: string): string {
  const s = raw.trim();
  if (!s) return '--:--';
  // ISO / 공백 구분 일시 ("2027-01-02 19:35:00" 또는 "2027-01-02T19:35")
  const colonMatch = s.match(/(?:T|\s|^)(\d{2}):(\d{2})/);
  if (colonMatch) return `${colonMatch[1]}:${colonMatch[2]}`;
  const digits = s.replace(/\D/g, '');
  // YYYYMMDDHHmm / YYYYMMDDHHmmss (12~14자리)
  if (digits.length >= 12) {
    return `${digits.slice(8, 10)}:${digits.slice(10, 12)}`;
  }
  // HHmm / HHmmss (4~6자리)
  if (digits.length >= 4 && digits.length <= 6) {
    return `${digits.slice(0, 2)}:${digits.slice(2, 4)}`;
  }
  // Hmm (3자리, 예: "830" -> "08:30", "100" -> "01:00")
  if (digits.length === 3) {
    return `0${digits[0]}:${digits.slice(1, 3)}`;
  }
  // m / mm (1~2자리, 예: "30" -> "00:30")
  if (digits.length === 1 || digits.length === 2) {
    return `00:${digits.padStart(2, '0')}`;
  }
  return s || '--:--';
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
// 1. 한국공항공사(KAC) 실시간 항공기 운항정보 조회_GW (B551178/flight-status)
// ------------------------------------------------------------------
let lastFlightSchemaKeys: string[] | null = null;

function mapKacFlightRecord(
  rec: GenericRecord,
  index: number,
  forcedDirection?: 'departure' | 'arrival'
) {
  const flightNo =
    pickField(rec, [
      'airFln',
      'airFltNo',
      'flightNum',
      'fltNo',
      'fltId',
      'flightId',
      'flightName',
      'fltName',
      'flightNo',
      'flightNumber',
      'air_fln',
      'flight_no',
      'flt_no',
      'fln',
    ]) || `FLT${index}`;
  const airline =
    pickField(rec, [
      'airlineKorean',
      'airlineKor',
      'alNm',
      'airline',
      'airlineName',
      'airline_korean',
    ]) || '항공사';
  const boardingRaw = pickField(rec, [
    'boardingKor',
    'depAirport',
    'depAptNm',
    'depAirportNm',
    'depCityNm',
    'origin',
    'startAirport',
    'schDeptCityCode',
    'depAirportCode',
    'boarding_kor',
  ]);
  const arrivedRaw = pickField(rec, [
    'arrivedKor',
    'arrAirport',
    'arrAptNm',
    'arrAirportNm',
    'arrCityNm',
    'destination',
    'endAirport',
    'schArvCityCode',
    'arrAirportCode',
    'arrived_kor',
  ]);

  // 출발지/도착지 실제 지명 기준으로 제주 출발·도착 우선 판별
  const isBoardingJeju =
    boardingRaw.includes('제주') || boardingRaw.toUpperCase() === 'CJU';
  const isArrivingJeju =
    arrivedRaw.includes('제주') || arrivedRaw.toUpperCase() === 'CJU';

  let direction: 'departure' | 'arrival';
  if (isBoardingJeju && !isArrivingJeju) {
    direction = 'departure';
  } else if (isArrivingJeju && !isBoardingJeju) {
    direction = 'arrival';
  } else {
    direction = forcedDirection ?? 'departure';
  }

  const boardingKor = boardingRaw || (direction === 'departure' ? '제주' : '국내선');
  const arrivedKor = arrivedRaw || (direction === 'arrival' ? '제주' : '국내선');

  const stdRaw = pickField(rec, [
    'scheduledatetime',
    'scheduleDateTime',
    'std',
    'sta',
    'schTime',
    'schTm',
    'stdTime',
    'stdTm',
    'staTime',
    'staTm',
    'planTm',
    'scheduleTime',
    'scheduledTime',
    'depTime',
    'arrTime',
    'depStd',
    'arrSta',
    'schdTime',
    'std_tm',
    'std_time',
    'flTime',
  ]);
  const std = formatHhmm(stdRaw);
  const etdRaw = pickField(rec, [
    'estimateddatetime',
    'estimatedDateTime',
    'etd',
    'eta',
    'estTime',
    'estTm',
    'etdTime',
    'etdTm',
    'etaTime',
    'etaTm',
    'chgTm',
    'chgTime',
    'estimatedTime',
    'atd',
    'ata',
  ]);
  const etd = etdRaw ? formatHhmm(etdRaw) : undefined;
  const gate =
    pickField(rec, ['gate', 'gateNo', 'boardingGate', 'boardingBridge', 'gate_no']) ||
    undefined;
  const rmkKor = pickField(rec, [
    'rmkKor',
    'remark',
    'rmk',
    'status',
    'flightStatus',
    'operStatus',
    'delayReason',
    'rmk_kor',
  ]);
  const mapped = normalizeFlightStatus(rmkKor);
  const otherAirport = direction === 'departure' ? arrivedKor : boardingKor;
  const routeCategory = normalizeRouteCategory(otherAirport);

  if (index === 0) {
    if (flightNo === `FLT${index}` || std === '--:--') {
      lastFlightSchemaKeys = Object.keys(rec)
        .map((k) => k.replace(/[^A-Za-z0-9_]/g, '').slice(0, 24))
        .filter(Boolean)
        .slice(0, 24);
    } else {
      lastFlightSchemaKeys = null;
    }
  }

  return {
    id: `${direction}-${flightNo}-${std}-${index}`,
    flightNo,
    airline,
    direction,
    route: `${boardingKor} → ${arrivedKor}`,
    destination: routeCategory,
    scheduledTime: std,
    estimatedTime: etd && etd !== std ? etd : undefined,
    gate,
    status: mapped.status,
    reason:
      mapped.status === '결항' || mapped.status === '지연'
        ? pickField(rec, ['delayReason', 'rmkKor', 'remark']) ||
          (mapped.status === '결항' ? '운항 통제 또는 기상 사유' : '운항 지연')
        : undefined,
  };
}

async function loadKacFlights() {
  const keyVariants = buildServiceKeyVariants(KAC_FLIGHT_API_KEY);
  const { toTmFc: todayYmd } = getKmaAdvisoryDates();
  const base = 'https://apis.data.go.kr/B551178/flight-status';
  const PROBE_TIMEOUT_MS = 7500;
  const diag: string[] = [];

  const fetchList = async (label: string, url: string) => {
    try {
      const text = await fetchExternalText(
        url,
        'application/json, application/xml, text/xml',
        PROBE_TIMEOUT_MS
      );
      const parsed = parseRecordsFromBody(text);
      if (parsed.errorCode) {
        throw new Error(`${label}:${parsed.errorCode}`);
      }
      return parsed;
    } catch (err) {
      const reason = sanitizeErrorReason(err);
      throw new Error(reason.startsWith(`${label}:`) ? reason : `${label}:${reason}`);
    }
  };

  const isParamError = (err: unknown) => {
    const code = sanitizeErrorReason(err);
    return code.includes('NOT_MANAGE_PARAM') || code.includes('CODE_132') || code.includes('HTTP_400');
  };

  for (let ki = 0; ki < keyVariants.length; ki++) {
    const key = keyVariants[ki];
    let sawAuthError = false;

    // 1) 출발(/depart) + 도착(/arrival) 병렬 조회 (지원되지 않는 파라미터 오류 시 최소 파라미터 재시도)
    const depQueries = [
      `${base}/depart?serviceKey=${key}&schDate=${todayYmd}&schAirportCode=CJU&numOfRows=40&pageNo=1&_type=json`,
      `${base}/depart?serviceKey=${key}&schDate=${todayYmd}&schAirportCode=CJU`,
      `${base}/depart?serviceKey=${key}&numOfRows=40&pageNo=1`,
    ];
    const arrQueries = [
      `${base}/arrival?serviceKey=${key}&schDate=${todayYmd}&schAirportCode=CJU&numOfRows=40&pageNo=1&_type=json`,
      `${base}/arrival?serviceKey=${key}&schDate=${todayYmd}&schAirportCode=CJU`,
      `${base}/arrival?serviceKey=${key}&numOfRows=40&pageNo=1`,
    ];

    const fetchWithParamFallback = async (label: string, urls: string[]) => {
      let lastErr: unknown = new Error(`${label}:EMPTY`);
      for (const url of urls) {
        try {
          return await fetchList(label, url);
        } catch (err) {
          lastErr = err;
          if (!isParamError(err)) throw err;
        }
      }
      throw lastErr;
    };

    const [depSettled, arrSettled] = await Promise.allSettled([
      fetchWithParamFallback('DEP', depQueries),
      fetchWithParamFallback('ARR', arrQueries),
    ]);
    const isJejuFlight = (r: GenericRecord) => {
      const dep = `${r.depAirport ?? ''} ${r.depAirportCode ?? ''} ${r.boardingKor ?? ''}`;
      const arr = `${r.arrAirport ?? ''} ${r.arrAirportCode ?? ''} ${r.arrivedKor ?? ''}`;
      return (
        dep.includes('제주') ||
        dep.toUpperCase().includes('CJU') ||
        arr.includes('제주') ||
        arr.toUpperCase().includes('CJU')
      );
    };

    const depFiltered =
      depSettled.status === 'fulfilled'
        ? depSettled.value.records.filter(isJejuFlight)
        : [];
    const arrFiltered =
      arrSettled.status === 'fulfilled'
        ? arrSettled.value.records.filter(isJejuFlight)
        : [];
    const depRecords = depFiltered.map((r, i) => mapKacFlightRecord(r, i, 'departure'));
    const arrRecords = arrFiltered.map((r, i) => mapKacFlightRecord(r, i, 'arrival'));

    // 중복 편(동일 방향·편명·예정시각) 제거
    const seen = new Set<string>();
    const combined = [...depRecords, ...arrRecords].filter((f) => {
      const k = `${f.direction}:${f.flightNo}:${f.scheduledTime}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
    if (combined.length > 0) return combined.slice(0, 80);
    if (depSettled.status === 'rejected') {
      const depReason = sanitizeErrorReason(depSettled.reason);
      diag.push(depReason);
      if (isLikelyAuthError(depSettled.reason)) sawAuthError = true;
      if (depReason.includes('UPSTREAM_TIMEOUT') && arrSettled.status === 'rejected') {
        break;
      }
    } else if (arrSettled.status === 'rejected') {
      diag.push(sanitizeErrorReason(arrSettled.reason));
      if (isLikelyAuthError(arrSettled.reason)) sawAuthError = true;
    } else {
      diag.push(`DA:${depSettled.value.shapeHint}_${arrSettled.value.shapeHint}`);
    }

    // 2) 실시간 상세(/info) 조회 (출도착 통합)
    try {
      const infoRes = await fetchWithParamFallback('INF', [
        `${base}/info?serviceKey=${key}&schDate=${todayYmd}&schAirCode=CJU&numOfRows=80&pageNo=1&_type=json`,
        `${base}/info?serviceKey=${key}&schAirCode=CJU`,
        `${base}/info?serviceKey=${key}&numOfRows=80&pageNo=1`,
      ]);
      const jejuRecords = infoRes.records.filter((r) => {
        const joined = Object.values(r).join(' ');
        return joined.includes('제주') || joined.toUpperCase().includes('CJU');
      });
      const source = jejuRecords.length > 0 ? jejuRecords : infoRes.records;
      if (source.length > 0) {
        return source.slice(0, 80).map((r, i) => mapKacFlightRecord(r, i));
      }
      diag.push(`INF:${infoRes.shapeHint}`);
    } catch (err) {
      diag.push(sanitizeErrorReason(err));
      if (isLikelyAuthError(err)) sawAuthError = true;
    }

    // 인증키 오류가 아닐 때 불필요한 두 번째 키 시도는 생략해 타임아웃 방지
    if (!sawAuthError) break;
  }

  throw new Error(diag.slice(0, 3).join('|') || 'KAC_EMPTY');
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
        // 네트워크/타임아웃 오류는 시각(offset)을 바꿔 재시도하지 않고 즉시 반환
        if (err instanceof Error && (err.name === 'AbortError' || err.message.startsWith('NET_'))) {
          throw err;
        }
      }
    }
    if (!isLikelyAuthError(lastError)) break;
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
  // 공공데이터포털 동시 요청 제한 방지를 위해 고유 격자별로 순차 조회
  const uniqueCache = new Map<string, Awaited<ReturnType<typeof fetchKmaGrid>>>();
  const gridResults: Array<Awaited<ReturnType<typeof fetchKmaGrid>>> = [];
  for (const g of JEJU_GRIDS) {
    const k = `${g.nx},${g.ny}`;
    let obs = uniqueCache.get(k);
    if (!obs) {
      obs = await fetchKmaGrid(g.nx, g.ny);
      uniqueCache.set(k, obs);
    }
    gridResults.push(obs);
  }
  const advisories = await fetchKmaAdvisories().catch(() => []);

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
// 3. 한국해양교통안전공단(KOMSA) 여객선 운항상태 정보 (B554035/ferry-route-info-v4)
// ------------------------------------------------------------------
let lastFerrySchemaKeys: string[] | null = null;

async function loadKomsaFerries() {
  const keyVariants = buildServiceKeyVariants(KOMSA_FERRY_API_KEY);
  const todayYmd = getKmaAdvisoryDates().toTmFc;
  const base = 'https://apis.data.go.kr/B554035/ferry-route-info-v4/get-ferry-route-info-v4';
  const FERRY_TIMEOUT_MS = 12000;
  const diag: string[] = [];
  const accepted: string[] = [];

  // 공식 명세 요청변수 사용 (개발계정 일일 트래픽 100건 보호를 위해 단일 호출, numOfRows=300 타임아웃 방지)
  const candidates: Array<{ label: string; buildUrl: (key: string) => string }> = [
    {
      label: 'V4',
      buildUrl: (k) =>
        `${base}?serviceKey=${k}&pageNo=1&numOfRows=100&dataType=JSON&rlvtYmd=${todayYmd}`,
    },
  ];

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
    '화순',
    '애월',
    '비양도',
  ];

  for (let ki = 0; ki < keyVariants.length; ki++) {
    const key = keyVariants[ki];
    let sawAuthError = false;

    for (const candidate of candidates) {
      try {
        const text = await fetchExternalText(
          candidate.buildUrl(key),
          '*/*',
          FERRY_TIMEOUT_MS,
          { minimalHeaders: true }
        );
        const parsed = parseRecordsFromBody(text);
        if (parsed.errorCode) {
          throw new Error(`${candidate.label}:${parsed.errorCode}`);
        }
        if (parsed.records.length === 0) {
          diag.push(`${candidate.label}:${parsed.shapeHint}`);
          continue;
        }

        const filtered = parsed.records.filter((it) => {
          const joined = Object.values(it).join(' ');
          return jejuKeywords.some((kw) => joined.includes(kw));
        });

        if (filtered.length === 0) {
          const sampleKeys = Object.keys(parsed.records[0])
            .slice(0, 4)
            .map((k) => k.replace(/[^A-Za-z0-9_]/g, '').slice(0, 12))
            .join('_');
          diag.push(`${candidate.label}:NO_JEJU_N${parsed.records.length}_${sampleKeys}`);
          break;
        }

        const classifyFerryStatus = (
          raw: string
        ): '정상운항' | '부분통제' | '전면통제' | '운항종료' | '확인필요' => {
          if (raw.includes('통제') && raw.includes('부분')) return '부분통제';
          if (
            raw.includes('결항') ||
            raw.includes('통제') ||
            raw.includes('비운항') ||
            raw.includes('휴항') ||
            raw.includes('중단') ||
            raw === 'Y'
          ) {
            return '전면통제';
          }
          if (
            raw.includes('종료') ||
            raw.includes('마감') ||
            raw.includes('입항') ||
            raw.includes('도착')
          ) {
            return '운항종료';
          }
          if (
            raw.includes('출항') ||
            raw.includes('운항') ||
            raw.includes('정상') ||
            raw.includes('접안') ||
            raw.includes('대기') ||
            raw === 'N'
          ) {
            return '정상운항';
          }
          return '확인필요';
        };

        const toMinutes = (hhmm: string): number => {
          const m = hhmm.match(/^(\d{2}):(\d{2})$/);
          return m ? Number(m[1]) * 60 + Number(m[2]) : Number.MAX_SAFE_INTEGER;
        };

        // KOMSA v4는 동일 항로·선박의 상태변경 이력을 다중 행으로 반환하므로 항로별로 집계
        type RouteGroup = {
          routeName: string;
          ports: Set<string>;
          ships: Set<string>;
          sailTimes: string[];
          statuses: Array<'정상운항' | '부분통제' | '전면통제' | '운항종료' | '확인필요'>;
          latestChgDt: string;
          latestStatusRaw: string;
          latestReason: string;
          latestShip: string;
        };
        const groups = new Map<string, RouteGroup>();

        for (let idx = 0; idx < filtered.length; idx++) {
          const it = filtered[idx];
          const statusRaw = pickField(it, [
            'nvg_stts_nm',
            'nvgSttsNm',
            'oprt_stts_nm',
            'oprt_stts',
            'oprtStsNm',
            'oprtStatus',
            'ctrl_yn',
            'status',
          ]);
          const rowStatus = classifyFerryStatus(statusRaw);
          const rawRoute =
            pickField(it, ['lcns_seawy_nm', 'nvg_seawy_nm', 'lcnsSeawyNm', 'nvgSeawyNm', 'routeNm']) ||
            `제주 항로 ${idx + 1}`;
          const routeName = rawRoute.includes('-')
            ? rawRoute
                .split('-')
                .map((s) => s.trim())
                .filter(Boolean)
                .join(' ↔ ')
            : rawRoute;
          const port = pickField(it, ['portcl_nm', 'port_nm', 'dep_port_nm', 'portNm']);
          const ship = pickField(it, ['psnshp_nm', 'psnshpNm', 'ship_nm', 'shipNm']);
          const sailTmRaw = pickField(it, ['sail_tm', 'sailTm', 'dep_tm', 'depTm']);
          const sailHhmm = sailTmRaw ? formatHhmm(sailTmRaw) : '';
          const chgDt = pickField(it, ['nvg_stts_chg_dt', 'nvgSttsChgDt', 'chg_dt']);
          const reason = pickField(it, ['ctrl_rsn', 'ctrlRsn', 'reason']);

          const key = routeName;
          let g = groups.get(key);
          if (!g) {
            g = {
              routeName,
              ports: new Set(),
              ships: new Set(),
              sailTimes: [],
              statuses: [],
              latestChgDt: '',
              latestStatusRaw: '',
              latestReason: '',
              latestShip: '',
            };
            groups.set(key, g);
          }
          if (port) g.ports.add(port);
          if (ship) g.ships.add(ship);
          if (sailHhmm && sailHhmm !== '--:--' && !g.sailTimes.includes(sailHhmm)) {
            g.sailTimes.push(sailHhmm);
          }
          g.statuses.push(rowStatus);
          if (!g.latestChgDt || chgDt >= g.latestChgDt) {
            g.latestChgDt = chgDt;
            g.latestStatusRaw = statusRaw;
            g.latestShip = ship || g.latestShip;
            if (reason) g.latestReason = reason;
          }
        }

        const mappedFerries = Array.from(groups.values())
          .slice(0, 12)
          .map((g, idx) => {
            const sortedTimes = g.sailTimes
              .slice()
              .sort((a, b) => toMinutes(a) - toMinutes(b));
            const firstBoat = sortedTimes[0] ?? '--:--';
            const lastBoat = sortedTimes[sortedTimes.length - 1] ?? firstBoat;

            const hasNormal = g.statuses.includes('정상운항');
            const hasControl = g.statuses.includes('전면통제') || g.statuses.includes('부분통제');
            const allEnded = g.statuses.length > 0 && g.statuses.every((s) => s === '운항종료');

            let status: '정상운항' | '부분통제' | '전면통제' | '운항종료' | '확인필요' = '확인필요';
            if (hasNormal && hasControl) status = '부분통제';
            else if (hasControl && !hasNormal) status = '전면통제';
            else if (hasNormal) status = '정상운항';
            else if (allEnded) status = '운항종료';

            const subParts = [...Array.from(g.ports).slice(0, 2), ...Array.from(g.ships).slice(0, 2)];
            const portsLabel = subParts.length > 0 ? subParts.join(' · ') : '제주 연안여객터미널';
            const chgTime = g.latestChgDt ? formatHhmm(g.latestChgDt) : '';
            const statusSummary = g.latestStatusRaw
              ? `최근 상태: ${g.latestStatusRaw}${chgTime && chgTime !== '--:--' ? ` (${chgTime} 기준)` : ''}${
                  g.latestShip ? ` · ${g.latestShip}` : ''
                }`
              : '바다 날씨는 수시로 바뀌니 출발 전 선사 공지도 꼭 확인하세요.';

            return {
              id: `komsa-${idx}`,
              routeName: g.routeName,
              ports: portsLabel,
              status,
              firstBoat,
              lastBoat,
              reason: g.latestReason || (hasControl ? g.latestStatusRaw || undefined : undefined),
              notice:
                status === '운항종료'
                  ? '오늘 운항이 마감되었어요. 내일 첫배를 확인해 주세요.'
                  : statusSummary,
              officialUrl: 'https://mtis.komsa.or.kr/',
            };
          });

        if (mappedFerries[0]?.status === '확인필요' || mappedFerries[0]?.routeName.startsWith('제주 항로')) {
          lastFerrySchemaKeys = Object.keys(filtered[0])
            .map((k) => k.replace(/[^A-Za-z0-9_]/g, '').slice(0, 24))
            .filter(Boolean)
            .slice(0, 24);
        } else {
          lastFerrySchemaKeys = null;
        }
        return mappedFerries;
      } catch (err) {
        const reason = sanitizeErrorReason(err);
        const tagged = reason.startsWith(`${candidate.label}:`) ? reason : `${candidate.label}:${reason}`;
        diag.push(tagged);
        if (!reason.includes('CODE_132') && !reason.includes('NOT_MANAGE_PARAM')) {
          accepted.push(tagged);
        }
        if (isLikelyAuthError(err)) {
          sawAuthError = true;
          break;
        }
        if (reason.includes('UPSTREAM_TIMEOUT') || reason.includes('NET_')) {
          break;
        }
      }
    }

    if (!sawAuthError) break;
  }

  const summary = accepted.length > 0 ? accepted.slice(0, 6).join('|') : diag.slice(-3).join('|');
  throw new Error(summary || 'KOMSA_EMPTY');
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
      rev: 'v5.3-ferry-diag',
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
        ...(lastFlightSchemaKeys ? { schemaKeys: lastFlightSchemaKeys } : {}),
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
      // 개발계정 일일 트래픽(100건) 보호: 15분 캐시 (운영계정 전환 후 2~5분으로 단축 가능)
      const saved = setCached('ferries', items, 900_000);
      res.json({
        items: saved.data,
        cacheStatus: 'MISS',
        updatedAtKst: saved.updatedAtKst,
        warning: null,
        ...(lastFerrySchemaKeys ? { schemaKeys: lastFerrySchemaKeys } : {}),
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
