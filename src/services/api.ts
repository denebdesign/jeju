import type {
  DataSourceState,
  FerryRoute,
  FlightRecord,
  FlightRouteFilter,
  HeroSummaryMetrics,
  JejuLiveSnapshot,
  RegionalWeather,
  ScenarioMode,
  SignalLevel,
  WeatherAdvisory,
} from '../types/status';
import { MOCK_SCENARIOS } from './mockData';

/**
 * 프록시 연동용 공유 타입 (Express server.ts 응답 스키마 호환)
 */
export type ScenarioType = 'clear' | 'windy' | 'typhoon';

export type ProxyFlightStatus = '정상' | '지연' | '결항' | '수속중' | '출발' | '도착';
export type ProxyFerryStatus = '정상운항' | '부분통제' | '전면통제' | '운항종료' | '확인필요';

export interface FlightItem {
  id: string;
  flightNo: string;
  airline: string;
  direction: 'departure' | 'arrival';
  route: string;
  destination: string;
  scheduledTime: string;
  estimatedTime?: string;
  gate?: string;
  status: ProxyFlightStatus;
  reason?: string;
}

export interface FerryItem {
  id: string;
  routeName: string;
  ports: string;
  status: ProxyFerryStatus;
  firstBoat: string;
  lastBoat: string;
  reason?: string;
  notice?: string;
  officialUrl: string;
}

export interface WeatherWarningSummary {
  level: 'normal' | 'advisory' | 'warning';
  title: string;
  description: string;
  windSpeedMs: number;
  waveHeightM: number;
  temperatureC: number;
  guideMessage: string;
}

export interface RadarResponse<T> {
  data: T;
  updatedAtKst: string;
  source: 'LIVE' | 'STALE_FALLBACK' | 'MOCK';
  warning?: string | null;
}

/**
 * 기본값은 동일 출처(/api/*)를 호출합니다.
 * 프론트엔드를 별도 도메인에 정적 호스팅할 때만 VITE_PROXY_BASE_URL을 지정하세요.
 * API 인증키는 브라우저에 두지 않고 server.ts(process.env)에서만 사용합니다.
 */
const PROXY_BASE_URL = ((import.meta.env.VITE_PROXY_BASE_URL as string | undefined) ?? '').replace(
  /\/$/,
  ''
);
const FETCH_TIMEOUT_MS = 18000;

const VALID_ROUTE_CATEGORIES = new Set<Exclude<FlightRouteFilter, '전체'>>([
  '김포',
  '김해/부산',
  '청주',
  '대구',
  '광주',
  '기타',
]);

export function mapScenarioTypeToMode(type: ScenarioType): ScenarioMode {
  return type === 'windy' ? 'caution' : type;
}

/** 현재 KST 기준 시각을 YYYY-MM-DD HH:MM 형식으로 반환 */
export function formatKstTimestamp(date: Date = new Date()): string {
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
 * 서버 프록시(/api/* 또는 VITE_PROXY_BASE_URL/api/*) 공통 fetch 유틸
 */
export async function fetchFromProxy<T>(path: string): Promise<{
  payload: T;
  updatedAtKst: string;
  cacheStatus: string;
  warning: string | null;
}> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

  try {
    const res = await fetch(`${PROXY_BASE_URL}${path}`, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });

    if (!res.ok) {
      throw new Error(`Proxy HTTP ${res.status}`);
    }

    const json = (await res.json()) as Record<string, unknown>;
    return {
      payload: json as T,
      updatedAtKst:
        typeof json.updatedAtKst === 'string' && json.updatedAtKst
          ? json.updatedAtKst.replace(/\s*\(KST\)\s*$/i, '')
          : formatKstTimestamp(),
      cacheStatus: typeof json.cacheStatus === 'string' ? json.cacheStatus : 'MISS',
      warning: typeof json.warning === 'string' ? json.warning : null,
    };
  } finally {
    window.clearTimeout(timer);
  }
}

function mapProxyFlightStatus(status: ProxyFlightStatus): {
  status: FlightRecord['status'];
  signal: SignalLevel;
} {
  if (status === '결항') return { status: '결항', signal: 'danger' };
  if (status === '지연') return { status: '지연', signal: 'caution' };
  if (status === '수속중') return { status: '수속중', signal: 'normal' };
  if (status === '출발') return { status: '출발', signal: 'normal' };
  return { status: '정상', signal: 'normal' };
}

function mapProxyFlight(item: FlightItem): FlightRecord {
  const [originPart, destPart] = item.route.split('→').map((s) => s.trim());
  const routeCategory = VALID_ROUTE_CATEGORIES.has(
    item.destination as Exclude<FlightRouteFilter, '전체'>
  )
    ? (item.destination as Exclude<FlightRouteFilter, '전체'>)
    : '기타';
  const mappedStatus = mapProxyFlightStatus(item.status);
  const airlineCodeMatch = item.flightNo.match(/^[A-Z0-9]{2}/i);

  return {
    id: item.id,
    flightNumber: item.flightNo,
    airline: item.airline,
    airlineCode: airlineCodeMatch ? airlineCodeMatch[0].toUpperCase() : '',
    direction: item.direction,
    routeCategory,
    origin: originPart || (item.direction === 'departure' ? '제주' : item.destination),
    destination: destPart || (item.direction === 'arrival' ? '제주' : item.destination),
    scheduledTime: item.scheduledTime,
    estimatedTime: item.estimatedTime,
    gate: item.gate,
    status: mappedStatus.status,
    signal: mappedStatus.signal,
    reason: item.reason,
  };
}

function mapProxyFerry(item: FerryItem): FerryRoute {
  let signal: SignalLevel = 'unknown';
  let status: FerryRoute['status'] = '운항종료';

  if (item.status === '정상운항') {
    signal = 'normal';
    status = '정상운항';
  } else if (item.status === '부분통제') {
    signal = 'caution';
    status = '부분통제';
  } else if (item.status === '전면통제') {
    signal = 'danger';
    status = '전면통제';
  } else {
    signal = 'unknown';
    status = '운항종료';
  }

  return {
    id: item.id,
    routeName: item.routeName,
    subPorts: item.ports,
    operator: '공식 운항 안내',
    status,
    signal,
    firstDeparture: item.firstBoat,
    lastDeparture: item.lastBoat,
    intervalNote: item.notice ?? '출발 전 선사 운항 일정을 확인해 주세요.',
    reason: item.reason,
    controlDetail: item.notice,
    links: [{ label: '한국해양교통안전공단 확인', url: item.officialUrl }],
  };
}

/**
 * 여행객 눈높이 기상·운항 영향 가이드 자동 생성 (2~3줄)
 */
export function buildTravelerGuidance(
  regions: RegionalWeather[],
  advisories: WeatherAdvisory[]
): string[] {
  const airport = regions.find((r) => r.regionName.includes('공항')) ?? regions[0];
  const maxWave = Math.max(...regions.map((r) => r.waveHeightM));
  const maxWind = Math.max(...regions.map((r) => r.windSpeedMs));
  const hasTyphoon = advisories.some((a) => a.title.includes('태풍'));

  if (hasTyphoon || maxWind >= 20 || maxWave >= 4.0) {
    return [
      `지금 파도가 최대 ${maxWave.toFixed(1)}m까지 치고 바람도 거세서 비행기·배 모두 뜨기 어려워요.`,
      '무작정 공항이나 항구로 나오기보다 숙소·실내에서 항공사·선사 공지를 먼저 확인하세요.',
      '특보가 풀린 뒤에도 앞선 편이 밀릴 수 있으니 다음 일정은 여유 있게 잡아 두는 게 좋아요.',
    ];
  }

  if (maxWind >= 10 || maxWave >= 1.8 || advisories.length > 0) {
    return [
      `공항 바람이 ${airport?.windSpeedMs.toFixed(1) ?? maxWind.toFixed(1)}m/s로 꽤 강해 일부 비행기가 늦어지거나 취소될 수 있어요.`,
      `바다 파고도 최대 ${maxWave.toFixed(1)}m라 우도행은 일부만, 마라도·추자도행은 쉬어가는 경우가 많아요.`,
      '출발 전에 항공사 앱과 선사 공지를 한 번 더 확인하시고, 공항엔 평소보다 30분쯤 일찍 가세요.',
    ];
  }

  return [
    `바람은 ${maxWind.toFixed(1)}m/s 이하로 잔잔하고 파고도 ${maxWave.toFixed(1)}m라 비행기·배 모두 타기 좋은 날이에요.`,
    '우도·마라도·추자도 배편도 순조로워요. 신분증만 챙기면 가볍게 다녀올 수 있어요.',
    '다만 제주 바다는 해 질 녘 바람이 갑자기 세질 수 있어 막배 시간은 미리 확인해 두세요.',
  ];
}

function buildSummaryMetrics(
  flights: FlightRecord[],
  ferries: FerryRoute[],
  advisories: WeatherAdvisory[]
): HeroSummaryMetrics {
  const totalCount = flights.length;
  const delayedCount = flights.filter((f) => f.status === '지연').length;
  const cancelledCount = flights.filter((f) => f.status === '결항').length;
  const disruptionRatePct =
    totalCount > 0 ? Math.round(((delayedCount + cancelledCount) / totalCount) * 100) : 0;

  let flightSignal: SignalLevel = 'normal';
  let flightLabel = '원활';
  if (totalCount > 0 && cancelledCount >= Math.ceil(totalCount * 0.4)) {
    flightSignal = 'danger';
    flightLabel = '다수 결항';
  } else if (cancelledCount > 0 || delayedCount > 0) {
    flightSignal = 'caution';
    flightLabel = '일부 지연·결항';
  }

  const normalCount = ferries.filter((f) => f.status === '정상운항').length;
  const partialCount = ferries.filter((f) => f.status === '부분통제').length;
  const suspendedCount = ferries.filter((f) => f.status === '전면통제').length;

  let ferrySignal: SignalLevel = 'normal';
  let ferryLabel = '정상운항';
  if (suspendedCount === ferries.length && ferries.length > 0) {
    ferrySignal = 'danger';
    ferryLabel = '전면통제';
  } else if (suspendedCount > 0 || partialCount > 0) {
    ferrySignal = 'caution';
    ferryLabel = '부분통제';
  } else if (normalCount === 0 && ferries.length > 0) {
    ferrySignal = 'unknown';
    ferryLabel = '운항종료';
  }

  const activeTypes = advisories.map((a) => {
    if (a.title.includes('태풍')) return '태풍';
    if (a.title.includes('급변풍')) return '급변풍';
    if (a.title.includes('풍랑')) return '풍랑';
    if (a.title.includes('강풍')) return '강풍';
    if (a.title.includes('호우')) return '호우';
    return a.title;
  });
  const uniqueActive = Array.from(new Set(activeTypes));

  let advisorySignal: SignalLevel = 'normal';
  let advisoryLabel = '특보 없음';
  if (advisories.some((a) => a.level === 'danger')) {
    advisorySignal = 'danger';
    advisoryLabel = uniqueActive.slice(0, 2).join(' · ') || '경보 발효';
  } else if (advisories.length > 0) {
    advisorySignal = 'caution';
    advisoryLabel = uniqueActive.slice(0, 2).join(' · ') || '주의보 발효';
  }

  return {
    flight: {
      signal: flightSignal,
      label: flightLabel,
      detail:
        disruptionRatePct === 0
          ? `지연·결항률 0% (${totalCount}편 정상)`
          : `지연 ${delayedCount} · 결항 ${cancelledCount}`,
      disruptionRatePct,
      totalCount,
      delayedCount,
      cancelledCount,
    },
    ferry: {
      signal: ferrySignal,
      label: ferryLabel,
      detail:
        ferrySignal === 'normal'
          ? `${normalCount}개 항로 정상`
          : ferrySignal === 'danger'
          ? `${suspendedCount}개 항로 전면통제`
          : ferrySignal === 'unknown'
          ? '금일 운항 마감'
          : `부분 ${partialCount} · 통제 ${suspendedCount}`,
      normalCount,
      partialCount,
      suspendedCount,
    },
    advisory: {
      signal: advisorySignal,
      label: advisoryLabel,
      detail:
        uniqueActive.length === 0 ? '기상 양호' : `${advisories.length}건 발효 중`,
      activeTypes: uniqueActive,
    },
  };
}

// 직전 성공한 실시간 응답을 메모리에 보관해 일시적인 오류 시 데모로 깜빡이지 않도록 보호
let lastLiveFlights: RadarResponse<FlightRecord[]> | null = null;
let lastLiveFerries: RadarResponse<FerryRoute[]> | null = null;
let lastLiveWeather: RadarResponse<{
  summary?: WeatherWarningSummary | null;
  regions?: RegionalWeather[];
  advisories?: WeatherAdvisory[];
}> | null = null;

async function fetchKacFlights(): Promise<{
  res: RadarResponse<FlightRecord[]> | null;
  warning?: string;
}> {
  try {
    const res = await fetchFromProxy<{ items?: FlightItem[] }>('/api/flights');
    if (res.cacheStatus === 'UNCONFIGURED') return { res: null, warning: '키 미설정' };
    const items = Array.isArray(res.payload?.items) ? res.payload.items : null;
    if (!items || items.length === 0) return { res: null, warning: '응답 비어있음' };
    const wrapped: RadarResponse<FlightRecord[]> = {
      data: items.map(mapProxyFlight),
      updatedAtKst: res.updatedAtKst,
      source: res.cacheStatus === 'STALE' ? 'STALE_FALLBACK' : 'LIVE',
      warning: res.warning,
    };
    lastLiveFlights = wrapped;
    return { res: wrapped };
  } catch {
    return {
      res: lastLiveFlights
        ? { ...lastLiveFlights, source: 'STALE_FALLBACK' }
        : null,
      warning: '항공 API 응답 지연',
    };
  }
}

async function fetchKomsaFerries(): Promise<{
  res: RadarResponse<FerryRoute[]> | null;
  warning?: string;
}> {
  try {
    const res = await fetchFromProxy<{ items?: FerryItem[] }>('/api/ferries');
    if (res.cacheStatus === 'UNCONFIGURED') return { res: null, warning: '키 미설정' };
    const items = Array.isArray(res.payload?.items) ? res.payload.items : null;
    if (!items || items.length === 0) return { res: null, warning: '응답 비어있음' };
    const wrapped: RadarResponse<FerryRoute[]> = {
      data: items.map(mapProxyFerry),
      updatedAtKst: res.updatedAtKst,
      source: res.cacheStatus === 'STALE' ? 'STALE_FALLBACK' : 'LIVE',
      warning: res.warning,
    };
    lastLiveFerries = wrapped;
    return { res: wrapped };
  } catch {
    return {
      res: lastLiveFerries
        ? { ...lastLiveFerries, source: 'STALE_FALLBACK' }
        : null,
      warning: '여객선 API 응답 지연',
    };
  }
}

async function fetchKmaWeather(): Promise<{
  res: RadarResponse<{
    summary?: WeatherWarningSummary | null;
    regions?: RegionalWeather[];
    advisories?: WeatherAdvisory[];
  }> | null;
  warning?: string;
}> {
  try {
    const res = await fetchFromProxy<{
      summary?: WeatherWarningSummary | null;
      regions?: RegionalWeather[];
      advisories?: WeatherAdvisory[];
    }>('/api/weather');
    if (res.cacheStatus === 'UNCONFIGURED' || !res.payload?.regions?.length) {
      return { res: null, warning: '키 미설정' };
    }
    const wrapped: RadarResponse<{
      summary?: WeatherWarningSummary | null;
      regions?: RegionalWeather[];
      advisories?: WeatherAdvisory[];
    }> = {
      data: res.payload,
      updatedAtKst: res.updatedAtKst,
      source: res.cacheStatus === 'STALE' ? 'STALE_FALLBACK' : 'LIVE',
      warning: res.warning,
    };
    lastLiveWeather = wrapped;
    return { res: wrapped };
  } catch {
    return {
      res: lastLiveWeather
        ? { ...lastLiveWeather, source: 'STALE_FALLBACK' }
        : null,
      warning: '기상 API 응답 지연',
    };
  }
}

function toSourceState(res: RadarResponse<unknown> | null): DataSourceState {
  if (!res) return 'mock';
  return res.source === 'LIVE' ? 'live' : 'stale';
}

/**
 * 대시보드 통합 조회 함수
 * - preferLive=true(기본): 동일 출처 /api/* 프록시에서 실데이터를 우선 조회합니다.
 * - 일시적인 오류 시 직전 정상 실데이터(STALE)를 유지해 데모/실연동 깜빡임을 막습니다.
 * - 사용자가 시나리오 토글(맑음/강풍/태풍)을 직접 누른 경우(preferLive=false) 즉시 해당 데모 시나리오를 표시합니다.
 */
export async function fetchJejuLiveStatus(
  scenario: ScenarioMode = 'caution',
  preferLive: boolean = true
): Promise<JejuLiveSnapshot> {
  let flightsRes: RadarResponse<FlightRecord[]> | null = null;
  let ferriesRes: RadarResponse<FerryRoute[]> | null = null;
  let weatherRes: RadarResponse<{
    summary?: WeatherWarningSummary | null;
    regions?: RegionalWeather[];
    advisories?: WeatherAdvisory[];
  }> | null = null;
  const sourceWarnings: Partial<Record<'flights' | 'ferries' | 'weather', string>> = {};

  if (preferLive) {
    const [flightsOut, ferriesOut, weatherOut] = await Promise.all([
      fetchKacFlights(),
      fetchKomsaFerries(),
      fetchKmaWeather(),
    ]);
    flightsRes = flightsOut.res;
    ferriesRes = ferriesOut.res;
    weatherRes = weatherOut.res;
    if (flightsOut.warning) sourceWarnings.flights = flightsOut.warning;
    if (ferriesOut.warning) sourceWarnings.ferries = ferriesOut.warning;
    if (weatherOut.warning) sourceWarnings.weather = weatherOut.warning;
  }

  const raw = MOCK_SCENARIOS[scenario];
  const resolvedFlights = flightsRes?.data ?? raw.flights;
  const resolvedFerries = ferriesRes?.data ?? raw.ferries;
  const resolvedRegions = weatherRes?.data.regions?.length
    ? weatherRes.data.regions
    : raw.weatherRegions;
  const resolvedAdvisories = weatherRes ? (weatherRes.data.advisories ?? []) : raw.advisories;

  const isLiveResolved = Boolean(flightsRes || ferriesRes || weatherRes);
  const proxySummary = weatherRes?.data.summary ?? null;
  const summary = buildSummaryMetrics(resolvedFlights, resolvedFerries, resolvedAdvisories);
  const guidanceLines = proxySummary?.guideMessage
    ? [proxySummary.guideMessage]
    : buildTravelerGuidance(resolvedRegions, resolvedAdvisories);

  const overallBannerSignal: SignalLevel = proxySummary
    ? proxySummary.level === 'warning'
      ? 'danger'
      : proxySummary.level === 'advisory'
      ? 'caution'
      : 'normal'
    : resolvedAdvisories.some((a) => a.level === 'danger') || summary.flight.signal === 'danger'
    ? 'danger'
    : resolvedAdvisories.length > 0 || summary.flight.signal === 'caution'
    ? 'caution'
    : 'normal';

  return {
    scenario,
    dataSource: isLiveResolved ? 'live' : 'mock',
    sourceBreakdown: {
      flights: toSourceState(flightsRes),
      ferries: toSourceState(ferriesRes),
      weather: toSourceState(weatherRes),
    },
    sourceWarnings: Object.keys(sourceWarnings).length > 0 ? sourceWarnings : undefined,
    updatedAtKst:
      flightsRes?.updatedAtKst ??
      ferriesRes?.updatedAtKst ??
      weatherRes?.updatedAtKst ??
      formatKstTimestamp(),
    banner: {
      signal: overallBannerSignal,
      headline: proxySummary?.description ?? raw.headline,
      advisoryBadge: proxySummary?.title ?? raw.advisoryBadge,
      windSpeedMs: proxySummary?.windSpeedMs ?? raw.bannerWindMs,
      waveHeightM: proxySummary?.waveHeightM ?? raw.bannerWaveM,
      temperatureC: proxySummary?.temperatureC ?? raw.bannerTempC,
    },
    summary,
    flights: resolvedFlights,
    ferries: resolvedFerries,
    weatherRegions: resolvedRegions,
    advisories: resolvedAdvisories,
    guidanceLines,
  };
}
