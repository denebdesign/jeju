import {
  AlertTriangle,
  CheckCircle2,
  CloudRain,
  Compass,
  Eye,
  ShieldAlert,
  Thermometer,
  Waves,
  Wind,
} from 'lucide-react';
import type { RegionalWeather, WeatherAdvisory } from '../types/status';
import { SIGNAL_STYLES } from '../utils/statusStyles';
import { StatusBadge } from './StatusBadge';

interface WeatherTabProps {
  regions: RegionalWeather[];
  advisories: WeatherAdvisory[];
  guidanceLines: string[];
}

export function WeatherTab({ regions, advisories, guidanceLines }: WeatherTabProps) {
  return (
    <section aria-label="제주 권역별 기상 및 특보 현황" className="space-y-3">
      {/* Beginner-friendly traveler guidance box */}
      <div className="space-y-2.5 rounded-2xl border border-sky-200/80 bg-sky-50/80 p-4 shadow-xs">
        <div className="flex items-center gap-2">
          <Compass className="h-5 w-5 shrink-0 text-[#0284C7]" strokeWidth={2.2} aria-hidden="true" />
          <h2 className="text-base font-bold text-slate-900">지금 제주, 탈 만할까요?</h2>
        </div>
        <div className="space-y-1.5 text-sm leading-relaxed text-slate-700">
          {guidanceLines.map((line, index) => (
            <p key={index}>{line}</p>
          ))}
        </div>
      </div>

      {/* Active advisories list */}
      <div className="space-y-2.5 pt-1">
        <h3 className="px-1 text-sm font-bold text-slate-900 tabular-nums">
          발효 중인 기상특보 ({advisories.length}건)
        </h3>
        {advisories.length === 0 ? (
          <div className="flex items-center gap-2.5 rounded-2xl border border-[#A7F3D0] bg-[#ECFDF5] px-4 py-3.5 text-sm font-medium text-[#047857] shadow-xs">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-[#059669]" aria-hidden="true" />
            <span>지금 발효 중인 기상특보가 없어요. 안심하고 다녀오세요!</span>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            {advisories.map((adv) => {
              const theme = SIGNAL_STYLES[adv.level];
              return (
                <article
                  key={adv.id}
                  className={`space-y-2 rounded-2xl border p-4 shadow-xs ${theme.bgSoft} ${theme.border}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-1.5">
                      {adv.level === 'danger' ? (
                        <ShieldAlert className={`h-4 w-4 shrink-0 ${theme.text}`} aria-hidden="true" />
                      ) : (
                        <AlertTriangle className={`h-4 w-4 shrink-0 ${theme.text}`} aria-hidden="true" />
                      )}
                      <h4 className={`truncate text-sm font-bold ${theme.text}`}>{adv.title}</h4>
                    </div>
                    <StatusBadge
                      label={adv.level === 'danger' ? '경보' : '주의'}
                      level={adv.level}
                      size="sm"
                      pulse={adv.level === 'danger'}
                    />
                  </div>
                  <p className="text-xs font-medium text-slate-600 tabular-nums">
                    {adv.area}
                    <span className="mx-1.5 text-slate-400" aria-hidden="true">·</span>
                    {adv.issuedAt}
                  </p>
                  <p className="text-[13px] leading-snug text-slate-700">{adv.summary}</p>
                </article>
              );
            })}
          </div>
        )}
      </div>

      {/* Regional weather cards */}
      <div className="space-y-2.5 pt-1">
        <h3 className="px-1 text-sm font-bold text-slate-900">제주 권역별 현재 기상</h3>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {regions.map((region) => {
            const label =
              region.signal === 'normal'
                ? '정상'
                : region.signal === 'caution'
                ? '주의'
                : region.signal === 'danger'
                ? '통제위험'
                : '확인필요';

            return (
              <article
                key={region.id}
                className="flex flex-col justify-between gap-3 rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h4 className="truncate text-[15px] font-bold text-slate-900">
                      {region.regionName}
                    </h4>
                    <p className="truncate text-xs text-slate-500">
                      {region.areaDetail}
                      <span className="mx-1.5 text-slate-300" aria-hidden="true">·</span>
                      {region.condition}
                    </p>
                  </div>
                  <StatusBadge label={label} level={region.signal} size="sm" pulse={false} />
                </div>

                {/* Metrics grid */}
                <dl className="grid grid-cols-2 gap-2.5 rounded-xl bg-slate-50 p-3 text-[13px] tabular-nums">
                  <div className="flex items-center justify-between gap-2">
                    <dt className="inline-flex items-center gap-1 whitespace-nowrap text-slate-500">
                      <Wind className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      바람
                    </dt>
                    <dd className="font-mono font-semibold text-slate-900">
                      {region.windSpeedMs.toFixed(1)}m/s
                    </dd>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <dt className="inline-flex items-center gap-1 whitespace-nowrap text-slate-500">
                      <Waves className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      파고
                    </dt>
                    <dd className="font-mono font-semibold text-slate-900">
                      {region.waveHeightM.toFixed(1)}m
                    </dd>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <dt className="inline-flex items-center gap-1 whitespace-nowrap text-slate-500">
                      <CloudRain className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      강수
                    </dt>
                    <dd className="font-mono font-semibold text-slate-900">
                      {region.precipitationMm.toFixed(1)}mm
                    </dd>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <dt className="inline-flex items-center gap-1 whitespace-nowrap text-slate-500">
                      <Eye className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      시정
                    </dt>
                    <dd className="font-mono font-semibold text-slate-900">
                      {region.visibilityKm.toFixed(1)}km
                    </dd>
                  </div>
                </dl>

                {/* Bottom subtle line */}
                <div className="flex items-center justify-between gap-2 text-xs text-slate-500 tabular-nums">
                  <span className="inline-flex items-center gap-1 truncate whitespace-nowrap">
                    <Thermometer className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                    {region.temperatureC}°C · {region.windDirection}
                    {region.gustSpeedMs ? ` (돌풍 ${region.gustSpeedMs.toFixed(1)}m/s)` : ''}
                  </span>
                </div>
              </article>
            );
          })}
        </div>
      </div>

      {/* Plain-language reference scale for travelers */}
      <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs">
        <h3 className="text-sm font-bold text-slate-900">바람·파고, 이 정도면 어떨까요?</h3>
        <div className="mt-3 grid grid-cols-1 gap-3 text-[13px] sm:grid-cols-3">
          <div className="rounded-xl border border-[#A7F3D0] bg-[#ECFDF5] px-3.5 py-2.5">
            <p className="font-bold text-[#047857]">정상 (양호)</p>
            <p className="mt-0.5 text-slate-600 tabular-nums">풍속 8m/s 미만 · 파고 1.5m 미만</p>
          </div>
          <div className="rounded-xl border border-[#FDE68A] bg-[#FFFBEB] px-3.5 py-2.5">
            <p className="font-bold text-[#B45309]">지연·주의</p>
            <p className="mt-0.5 text-slate-600 tabular-nums">풍속 10~14m/s · 파고 1.8~2.5m</p>
          </div>
          <div className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-3.5 py-2.5">
            <p className="font-bold text-[#B91C1C]">결항·통제 가능성 높음</p>
            <p className="mt-0.5 text-slate-600 tabular-nums">풍속 15m/s 이상 · 파고 2.5m 이상</p>
          </div>
        </div>
      </div>
    </section>
  );
}
