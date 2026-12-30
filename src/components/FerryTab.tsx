import { Anchor, Clock, ExternalLink, Info } from 'lucide-react';
import type { FerryRoute } from '../types/status';
import { SIGNAL_STYLES } from '../utils/statusStyles';
import { StatusBadge } from './StatusBadge';

interface FerryTabProps {
  ferries: FerryRoute[];
}

export function FerryTab({ ferries }: FerryTabProps) {
  return (
    <section aria-label="제주 여객선 항로 현황" className="space-y-3">
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {ferries.map((ferry) => {
          const isEnded = ferry.status === '운항종료';
          const isRestricted = ferry.status === '부분통제' || ferry.status === '전면통제';
          const badgeLevel = isEnded ? 'unknown' : ferry.signal;
          const theme = SIGNAL_STYLES[badgeLevel];

          return (
            <article
              key={ferry.id}
              className="flex flex-col justify-between gap-3.5 rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs transition-colors hover:border-slate-300"
            >
              {/* Header: large route title + right-aligned StatusBadge */}
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 space-y-1">
                  <h2 className="text-lg font-bold leading-snug tracking-tight text-slate-900">
                    {ferry.routeName}
                  </h2>
                  <p className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[13px] text-slate-500">
                    <Anchor className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                    <span>{ferry.subPorts}</span>
                    <span className="text-slate-300" aria-hidden="true">·</span>
                    <span>{ferry.operator}</span>
                  </p>
                </div>

                <StatusBadge label={ferry.status} level={badgeLevel} />
              </div>

              {/* Sailing times */}
              <div className="grid grid-cols-2 gap-3 rounded-xl bg-slate-50 px-3.5 py-3 tabular-nums">
                <div>
                  <p className="text-xs text-slate-500">첫배 시각</p>
                  <p className="mt-0.5 font-mono text-base font-bold text-slate-900">
                    {ferry.firstDeparture}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">막배 시각</p>
                  <p className="mt-0.5 font-mono text-base font-bold text-slate-900">
                    {ferry.lastDeparture}
                  </p>
                </div>
                <p className="col-span-2 border-t border-slate-200/70 pt-2 text-[13px] text-slate-600">
                  {ferry.intervalNote}
                </p>
              </div>

              {/* Calm ended-service notice (distinct from red cancellation) */}
              {isEnded && (
                <div className="flex items-start gap-2 rounded-xl border border-[#CBD5E1] bg-[#F1F5F9] px-3.5 py-2.5">
                  <Clock className="mt-0.5 h-4 w-4 shrink-0 text-[#475569]" aria-hidden="true" />
                  <div className="space-y-0.5">
                    <p className="text-[13px] font-bold text-[#475569]">
                      오늘 운항이 마감되었어요. 내일 첫배를 확인해 주세요.
                    </p>
                    {ferry.controlDetail && (
                      <p className="text-xs leading-snug text-slate-600">
                        {ferry.controlDetail}
                      </p>
                    )}
                  </div>
                </div>
              )}

              {/* Control reason + re-check notice when restricted/suspended */}
              {!isEnded && isRestricted && (
                <div
                  className={`space-y-1.5 rounded-xl border px-3.5 py-2.5 ${theme.bgSoft} ${theme.border}`}
                >
                  {ferry.reason && (
                    <p className={`text-[13px] font-bold ${theme.text}`}>
                      통제 사유: {ferry.reason}
                    </p>
                  )}
                  {ferry.controlDetail && (
                    <p className="text-[13px] leading-snug text-slate-700">
                      {ferry.controlDetail}
                    </p>
                  )}
                  <p className="flex items-start gap-1.5 border-t border-slate-900/5 pt-1.5 text-xs font-medium text-slate-600">
                    <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-500" aria-hidden="true" />
                    <span>바다 날씨는 수시로 바뀌니 출발 전 선사 공지도 꼭 확인하세요.</span>
                  </p>
                </div>
              )}

              {/* Full-width mobile-friendly official verification link buttons */}
              <div className="flex flex-col gap-2 pt-0.5 sm:flex-row">
                {ferry.links.map((link) => (
                  <a
                    key={link.label}
                    href={link.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-slate-200 bg-white px-3.5 text-[13px] font-semibold text-[#0284C7] transition-colors hover:border-[#0284C7]/40 hover:bg-sky-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0284C7] active:scale-[0.99] sm:flex-1"
                  >
                    <span>{link.label}</span>
                    <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  </a>
                ))}
              </div>
            </article>
          );
        })}
      </div>

      <p className="px-1 text-xs leading-relaxed text-slate-500">
        섬 배편은 바람·파도에 따라 출항 직전에도 바뀔 수 있어요. 배 타실 땐 실물 신분증도 꼭 챙겨 주세요.
      </p>
    </section>
  );
}
