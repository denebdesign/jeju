export type ScenarioMode = 'clear' | 'caution' | 'typhoon';

export type MainTab = 'flights' | 'ferries' | 'weather';

/** Signal-light semantic level shared across flights, ferries, and weather */
export type SignalLevel = 'normal' | 'caution' | 'danger' | 'unknown';

export type FlightDirection = 'departure' | 'arrival';

export type FlightStatus = '정상' | '지연' | '결항' | '수속중' | '출발';

export type FlightRouteFilter =
  | '전체'
  | '김포'
  | '김해/부산'
  | '청주'
  | '대구'
  | '광주'
  | '기타';

export interface FlightRecord {
  id: string;
  flightNumber: string;
  airline: string;
  airlineCode: string;
  direction: FlightDirection;
  routeCategory: Exclude<FlightRouteFilter, '전체'>;
  origin: string;
  destination: string;
  scheduledTime: string;
  estimatedTime?: string;
  gate?: string;
  status: FlightStatus;
  signal: SignalLevel;
  reason?: string;
}

export type FerryStatus = '정상운항' | '부분통제' | '전면통제' | '운항종료';

export interface FerryLink {
  label: string;
  url: string;
}

export interface FerryRoute {
  id: string;
  routeName: string;
  subPorts: string;
  operator: string;
  status: FerryStatus;
  signal: SignalLevel;
  firstDeparture: string;
  lastDeparture: string;
  intervalNote: string;
  reason?: string;
  controlDetail?: string;
  links: FerryLink[];
}

export interface RegionalWeather {
  id: string;
  regionName: string;
  areaDetail: string;
  condition: string;
  signal: SignalLevel;
  temperatureC: number;
  windSpeedMs: number;
  windDirection: string;
  gustSpeedMs?: number;
  precipitationMm: number;
  visibilityKm: number;
  waveHeightM: number;
  advisoryLabel?: string;
}

export interface WeatherAdvisory {
  id: string;
  title: string;
  area: string;
  level: SignalLevel;
  issuedAt: string;
  summary: string;
}

export interface HeroWeatherBanner {
  signal: SignalLevel;
  headline: string;
  advisoryBadge: string;
  windSpeedMs: number;
  waveHeightM: number;
  temperatureC: number;
}

export interface HeroSummaryMetrics {
  flight: {
    signal: SignalLevel;
    label: string;
    detail: string;
    disruptionRatePct: number;
    totalCount: number;
    delayedCount: number;
    cancelledCount: number;
  };
  ferry: {
    signal: SignalLevel;
    label: string;
    detail: string;
    normalCount: number;
    partialCount: number;
    suspendedCount: number;
  };
  advisory: {
    signal: SignalLevel;
    label: string;
    detail: string;
    activeTypes: string[];
  };
}

export type DataSourceState = 'live' | 'stale' | 'mock';

export interface JejuLiveSnapshot {
  scenario: ScenarioMode;
  dataSource: 'live' | 'mock';
  sourceBreakdown: {
    flights: DataSourceState;
    ferries: DataSourceState;
    weather: DataSourceState;
  };
  sourceWarnings?: Partial<Record<'flights' | 'ferries' | 'weather', string>>;
  updatedAtKst: string;
  banner: HeroWeatherBanner;
  summary: HeroSummaryMetrics;
  flights: FlightRecord[];
  ferries: FerryRoute[];
  weatherRegions: RegionalWeather[];
  advisories: WeatherAdvisory[];
  guidanceLines: string[];
}
