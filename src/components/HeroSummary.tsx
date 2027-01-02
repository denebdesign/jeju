import {
  AlertTriangle,
  CheckCircle2,
  CloudSun,
  Plane,
  ShieldAlert,
  Ship,
  Thermometer,
  Waves,
  Wind,
} from 'lucide-react';
import { SCENARIO_META } from '../services/mockData';
import type { JejuLiveSnapshot, MainTab, ScenarioMode, SignalLevel } from '../types/status';
import { SIGNAL_STYLES } from '../utils/statusStyles';
import { StatusBadge } from './StatusBadge';

interface HeroSummaryProps {
  snapshot: JejuLiveSnapshot;
  scenario: ScenarioMode;
  activeTab: MainTab;
  onScenarioChange: (mode: ScenarioMode) => void;
  onTabChange: (tab: MainTab) => void;
}

const SCENARIO_ORDER: ScenarioMode[] = ['clear', 'caution', 'typhoon'];

function SignalIcon({ level, className }: { level: SignalLevel; className?: string }) {
  if (level === 'danger') return <ShieldAlert className={className} strokeWidth={2.2} />;
  if (level === 'caution') return <AlertTriangle className={className} strokeWidth={2.2} />;
  return <CheckCircle2 className={className} strokeWidth={2.2} />;
}

/** Compact mobile-safe headline so 390px 3-column summary cards never wrap awkwardly */
function getCompactFlightLabel(label: string): string {
  if (label === '일부 지연·결항') return '일부 지연';
  return label;
}

function getCompactAdvisoryLabel(activeTypes: string[], fallback: string): string {
  if (activeTypes.length === 0) return '없음';
  if (activeTypes.length >= 2) return `${activeTypes[0]} 외 ${activeTypes.length - 1}`;
  return activeTypes[0] ?? fallback;
}

export function HeroSummary({
  snapshot,
  scenario,
  activeTab,
  onScenarioChange,
  onTabChange,
}: HeroSummaryProps) {
  const { banner, summary, updatedAtKst } = snapshot;
  const bannerTheme = SIGNAL_STYLES[banner.signal];
  const flightTheme = SIGNAL_STYLES[summary.flight.signal];
  const ferryTheme = SIGNAL_STYLES[summary.ferry.signal];
  const advisoryTheme = SIGNAL_STYLES[summary.advisory.signal];

  return (
    <section aria-label="운항 현황 요약" className="space-y-3">
      {/* Intro line, timestamp & demo scenario toggle */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0 space-y-1">
          <h1 className="text-balance text-[19px] font-bold tracking-tight text-slate-900 sm:text-2xl">
            제주 하늘길·바닷길 3초 확인
          </h1>
          <p className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-slate-500 tabular-nums sm:text-[13px]">
            <span className="whitespace-nowrap">기준 시각: {updatedAtKst} (KST)</span>
            <span aria-hidden="true">·</span>
            <span
              className={
                snapshot.dataSource === 'live'
                  ? 'font-semibold text-[#047857]'
                  : 'text-slate-500'
              }
            >
              {(() => {
                const { flights, ferries, weather } = snapshot.sourceBreakdown;
                const liveCount = [flights, ferries, weather].filter((s) => s !== 'mock').length;
                if (liveCount === 3) return '실시간 공공데이터';
                if (liveCount === 0) return '데모 시나리오';
                const liveNames: string[] = [];
                if (flights !== 'mock') liveNames.push('항공');
                if (ferries !== 'mock') liveNames.push('여객선');
                if (weather !== 'mock') liveNames.push('기상');
                return `부분 실연동 (${liveNames.join('·')})`;
              })()}
            </span>
          </p>
        </div>

        {/* Scenario Switcher */}
        <div
          className="inline-flex w-full items-center gap-1 rounded-xl bg-slate-200/70 p-1 sm:w-auto"
          role="group"
          aria-label="기상 시나리오 전환"
        >
          {SCENARIO_ORDER.map((mode) => {
            const isActive = scenario === mode;
            const meta = SCENARIO_META[mode];
            const activeAccent =
              mode === 'clear'
                ? 'text-[#047857]'
                : mode === 'caution'
                ? 'text-[#B45309]'
                : 'text-[#B91C1C]';

            return (
              <button
                key={mode}
                type="button"
                onClick={() => onScenarioChange(mode)}
                aria-pressed={isActive}
                className={`min-h-[40px] flex-1 whitespace-nowrap rounded-lg px-2 text-xs font-semibold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0284C7] sm:flex-none sm:px-3 ${
                  isActive
                    ? `bg-white shadow-xs ${activeAccent}`
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {meta.shortLabel}
              </button>
            );
          })}
        </div>
      </div>

      {/* Weather summary banner */}
      <div
        className={`flex flex-col gap-2.5 rounded-2xl border p-4 shadow-xs sm:flex-row sm:items-center sm:justify-between ${bannerTheme.bgSoft} ${bannerTheme.border}`}
      >
        <div className="flex min-w-0 items-start gap-2.5 sm:items-center">
          <SignalIcon
            level={banner.signal}
            className={`mt-0.5 h-5 w-5 shrink-0 sm:mt-0 ${bannerTheme.text}`}
          />
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <p className={`text-sm font-bold leading-snug ${bannerTheme.strongText}`}>
                {banner.advisoryBadge}
              </p>
              <StatusBadge
                label={bannerTheme.label}
                level={banner.signal}
                size="sm"
                pulse={banner.signal === 'danger'}
              />
            </div>
            <p className="text-[13px] leading-snug text-slate-700">{banner.headline}</p>
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 pl-7 text-[13px] font-semibold text-slate-700 tabular-nums sm:pl-0">
          <span className="inline-flex items-center gap-1 whitespace-nowrap">
            <Wind className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
            {banner.windSpeedMs.toFixed(1)}m/s
          </span>
          <span className="inline-flex items-center gap-1 whitespace-nowrap">
            <Waves className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
            파고 {banner.waveHeightM.toFixed(1)}m
          </span>
          <span className="inline-flex items-center gap-1 whitespace-nowrap">
            <Thermometer className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
            {banner.temperatureC}°C
          </span>
        </div>
      </div>

      {/* 3-Column Hero Summary Cards (390px safe no-wrap typography) */}
      <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
        {/* Card 1: Flights */}
        <button
          type="button"
          onClick={() => onTabChange('flights')}
          className={`flex min-h-[104px] min-w-0 flex-col justify-between rounded-2xl border bg-white p-3 text-left shadow-xs transition-all hover:border-slate-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0284C7] sm:p-4 ${
            activeTab === 'flights'
              ? 'border-[#0284C7]/60 ring-1 ring-[#0284C7]/20'
              : 'border-slate-200/90'
          }`}
        >
          <div className="flex w-full items-center justify-between gap-1">
            <span className="truncate whitespace-nowrap text-[11px] font-medium text-slate-500 sm:text-xs">
              항공 (제주)
            </span>
            <Plane className="hidden h-4 w-4 shrink-0 text-slate-400 sm:block" aria-hidden="true" />
          </div>
          <div className="mt-2 min-w-0 space-y-1">
            <p className={`truncate whitespace-nowrap text-[14px] font-bold leading-tight sm:hidden ${flightTheme.strongText}`}>
              {getCompactFlightLabel(summary.flight.label)}
            </p>
            <p className={`hidden truncate whitespace-nowrap text-xl font-bold leading-tight sm:block ${flightTheme.strongText}`}>
              {summary.flight.label}
            </p>
            <p className="truncate whitespace-nowrap text-[11px] font-semibold text-slate-700 tabular-nums sm:text-[13px]">
              지연·결항 {summary.flight.disruptionRatePct}%
            </p>
            <p className="hidden truncate whitespace-nowrap text-xs text-slate-500 tabular-nums sm:block">
              {summary.flight.detail}
            </p>
          </div>
        </button>

        {/* Card 2: Ferries */}
        <button
          type="button"
          onClick={() => onTabChange('ferries')}
          className={`flex min-h-[104px] min-w-0 flex-col justify-between rounded-2xl border bg-white p-3 text-left shadow-xs transition-all hover:border-slate-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0284C7] sm:p-4 ${
            activeTab === 'ferries'
              ? 'border-[#0284C7]/60 ring-1 ring-[#0284C7]/20'
              : 'border-slate-200/90'
          }`}
        >
          <div className="flex w-full items-center justify-between gap-1">
            <span className="truncate whitespace-nowrap text-[11px] font-medium text-slate-500 sm:text-xs">
              여객선
            </span>
            <Ship className="hidden h-4 w-4 shrink-0 text-slate-400 sm:block" aria-hidden="true" />
          </div>
          <div className="mt-2 min-w-0 space-y-1">
            <p className={`truncate whitespace-nowrap text-[14px] font-bold leading-tight sm:text-xl ${ferryTheme.strongText}`}>
              {summary.ferry.label}
            </p>
            <p className="truncate whitespace-nowrap text-[11px] font-semibold text-slate-700 tabular-nums sm:text-[13px]">
              정상 {summary.ferry.normalCount}/{snapshot.ferries.length}항로
            </p>
            <p className="hidden truncate whitespace-nowrap text-xs text-slate-500 tabular-nums sm:block">
              {summary.ferry.detail}
            </p>
          </div>
        </button>

        {/* Card 3: Weather Advisories */}
        <button
          type="button"
          onClick={() => onTabChange('weather')}
          className={`flex min-h-[104px] min-w-0 flex-col justify-between rounded-2xl border bg-white p-3 text-left shadow-xs transition-all hover:border-slate-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0284C7] sm:p-4 ${
            activeTab === 'weather'
              ? 'border-[#0284C7]/60 ring-1 ring-[#0284C7]/20'
              : 'border-slate-200/90'
          }`}
        >
          <div className="flex w-full items-center justify-between gap-1">
            <span className="truncate whitespace-nowrap text-[11px] font-medium text-slate-500 sm:text-xs">
              특보
            </span>
            <CloudSun className="hidden h-4 w-4 shrink-0 text-slate-400 sm:block" aria-hidden="true" />
          </div>
          <div className="mt-2 min-w-0 space-y-1">
            <p className={`truncate whitespace-nowrap text-[14px] font-bold leading-tight sm:hidden ${advisoryTheme.strongText}`}>
              {getCompactAdvisoryLabel(summary.advisory.activeTypes, summary.advisory.label)}
            </p>
            <p className={`hidden truncate whitespace-nowrap text-xl font-bold leading-tight sm:block ${advisoryTheme.strongText}`}>
              {summary.advisory.label}
            </p>
            <p className="truncate whitespace-nowrap text-[11px] font-semibold text-slate-700 tabular-nums sm:text-[13px]">
              {summary.advisory.detail}
            </p>
            <p className="hidden truncate whitespace-nowrap text-xs text-slate-500 sm:block">
              {summary.advisory.activeTypes.length > 0
                ? '권역별 바람·파고 확인'
                : '전 권역 특보 해제'}
            </p>
          </div>
        </button>
      </div>
    </section>
  );
}
