import { useMemo, useState } from 'react';
import {
  ArrowRight,
  PlaneLanding,
  PlaneTakeoff,
  Search,
  X,
} from 'lucide-react';
import type { FlightDirection, FlightRecord, FlightRouteFilter } from '../types/status';
import { StatusBadge } from './StatusBadge';

interface FlightTabProps {
  flights: FlightRecord[];
}

const ROUTE_FILTERS: FlightRouteFilter[] = [
  '전체',
  '김포',
  '김해/부산',
  '청주',
  '대구',
  '광주',
  '기타',
];

export function FlightTab({ flights }: FlightTabProps) {
  const [direction, setDirection] = useState<FlightDirection>('departure');
  const [routeFilter, setRouteFilter] = useState<FlightRouteFilter>('전체');
  const [searchQuery, setSearchQuery] = useState('');

  const directionFlights = useMemo(
    () => flights.filter((flight) => flight.direction === direction),
    [flights, direction]
  );

  const filteredFlights = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return directionFlights.filter((flight) => {
      const matchesRoute = routeFilter === '전체' || flight.routeCategory === routeFilter;
      const matchesQuery =
        !query ||
        flight.flightNumber.toLowerCase().includes(query) ||
        flight.airline.toLowerCase().includes(query) ||
        flight.origin.toLowerCase().includes(query) ||
        flight.destination.toLowerCase().includes(query);
      return matchesRoute && matchesQuery;
    });
  }, [directionFlights, routeFilter, searchQuery]);

  const counts = useMemo(() => {
    const normal = directionFlights.filter((f) => f.signal === 'normal').length;
    const delayed = directionFlights.filter((f) => f.status === '지연').length;
    const cancelled = directionFlights.filter((f) => f.status === '결항').length;
    return { normal, delayed, cancelled };
  }, [directionFlights]);

  const resetFilters = () => {
    setRouteFilter('전체');
    setSearchQuery('');
  };

  return (
    <section aria-label="제주국제공항 항공편 현황" className="space-y-3">
      {/* Controls card */}
      <div className="space-y-3 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          {/* Departure / Arrival Toggle */}
          <div
            className="grid w-full grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1 sm:w-56"
            role="group"
            aria-label="출발 및 도착 선택"
          >
            <button
              type="button"
              onClick={() => setDirection('departure')}
              aria-pressed={direction === 'departure'}
              className={`inline-flex min-h-[40px] items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-sm font-semibold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0284C7] ${
                direction === 'departure'
                  ? 'bg-white text-[#0284C7] shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <PlaneTakeoff className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>출발</span>
            </button>
            <button
              type="button"
              onClick={() => setDirection('arrival')}
              aria-pressed={direction === 'arrival'}
              className={`inline-flex min-h-[40px] items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-sm font-semibold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0284C7] ${
                direction === 'arrival'
                  ? 'bg-white text-[#0284C7] shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <PlaneLanding className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>도착</span>
            </button>
          </div>

          {/* Search input */}
          <div className="relative flex-1 sm:max-w-xs">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="편명이나 항공사로 찾아보세요 (예: KE1204, 대한항공)"
              aria-label="편명이나 항공사로 검색"
              className="min-h-[42px] w-full rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-9 text-sm text-slate-900 placeholder:text-slate-400 transition-colors focus:border-[#0284C7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0284C7]/20"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="검색어 지우기"
                className="absolute right-1.5 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-200/70 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>

        {/* Route Filter Chips (40px+ touch targets, hidden scrollbar) */}
        <div
          className="no-scrollbar -mx-1 flex items-center gap-2 overflow-x-auto px-1 pb-0.5"
          role="group"
          aria-label="노선 필터"
        >
          {ROUTE_FILTERS.map((filter) => {
            const isActive = routeFilter === filter;
            return (
              <button
                key={filter}
                type="button"
                onClick={() => setRouteFilter(filter)}
                aria-pressed={isActive}
                className={`min-h-[40px] shrink-0 whitespace-nowrap rounded-xl border px-3.5 text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0284C7] ${
                  isActive
                    ? 'border-[#0284C7] bg-[#0284C7] text-white shadow-xs'
                    : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50'
                }`}
              >
                {filter}
              </button>
            );
          })}
        </div>
      </div>

      {/* Inline count summary */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-[13px] text-slate-600 tabular-nums">
        <p>
          조회 결과 <strong className="font-semibold text-slate-900">{filteredFlights.length}</strong>편
          <span className="mx-1.5 text-slate-300" aria-hidden="true">|</span>
          <span className="font-medium text-[#047857]">정상 {counts.normal}</span>
          <span className="mx-1.5 text-slate-300" aria-hidden="true">·</span>
          <span className="font-medium text-[#B45309]">지연 {counts.delayed}</span>
          <span className="mx-1.5 text-slate-300" aria-hidden="true">·</span>
          <span className="font-medium text-[#B91C1C]">결항 {counts.cancelled}</span>
        </p>
      </div>

      {/* Flight List */}
      {filteredFlights.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-slate-200/80 bg-white px-4 py-12 text-center shadow-xs">
          <p className="text-sm font-semibold text-slate-800">
            조건에 맞는 항공편이 없어요. 필터를 초기화해 보세요.
          </p>
          <p className="text-[13px] text-slate-500">
            노선을 ‘전체’로 바꾸거나 다른 편명으로 다시 찾아볼 수 있어요.
          </p>
          <button
            type="button"
            onClick={resetFilters}
            className="mt-1 inline-flex min-h-[40px] items-center rounded-xl border border-slate-200 bg-white px-4 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0284C7]"
          >
            필터 초기화
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {filteredFlights.map((flight) => {
            const isDelayedWithNewTime = Boolean(flight.estimatedTime && flight.status === '지연');
            const isCancelled = flight.status === '결항';

            return (
              <article
                key={flight.id}
                className="flex flex-col justify-between gap-3 rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs transition-colors hover:border-slate-300"
              >
                <div className="flex items-start justify-between gap-3">
                  {/* Left: flight number, airline, route */}
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className="font-mono text-base font-semibold tracking-tight text-slate-900 tabular-nums">
                        {flight.flightNumber}
                      </span>
                      <span className="text-[13px] text-slate-500 tabular-nums">
                        {flight.airline}
                        {flight.gate && (
                          <>
                            <span className="mx-1.5 text-slate-300" aria-hidden="true">·</span>
                            탑승구 {flight.gate}
                          </>
                        )}
                      </span>
                    </div>

                    <p className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-800">
                      <span>{flight.origin}</span>
                      <ArrowRight className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                      <span>{flight.destination}</span>
                    </p>
                  </div>

                  {/* Right: unified StatusBadge */}
                  <StatusBadge label={flight.status} level={flight.signal} />
                </div>

                {/* Bottom row: times + reason */}
                <div className="flex flex-wrap items-end justify-between gap-x-3 gap-y-2 border-t border-slate-100 pt-3">
                  <div className="flex items-baseline gap-2 tabular-nums">
                    <span className="text-xs font-medium text-slate-500">
                      {flight.direction === 'departure' ? '출발' : '도착'}
                    </span>

                    {isDelayedWithNewTime ? (
                      <span className="flex items-baseline gap-1.5">
                        <span className="font-mono text-xs font-medium text-slate-400 line-through">
                          {flight.scheduledTime}
                        </span>
                        <span className="font-mono text-lg font-bold leading-none text-[#B45309]">
                          {flight.estimatedTime}
                        </span>
                        <span className="text-[11px] font-semibold text-[#B45309]">변경</span>
                      </span>
                    ) : (
                      <span
                        className={`font-mono text-lg font-bold leading-none ${
                          isCancelled
                            ? 'text-slate-400 line-through'
                            : 'text-slate-900'
                        }`}
                      >
                        {flight.scheduledTime}
                      </span>
                    )}
                  </div>

                  {flight.reason && (
                    <p
                      className={`text-[13px] font-medium leading-snug ${
                        isCancelled ? 'text-[#B91C1C]' : 'text-[#B45309]'
                      }`}
                    >
                      {flight.reason}
                    </p>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
