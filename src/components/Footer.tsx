import { useState } from 'react';
import { ExternalLink, MessageSquare, Plane, X } from 'lucide-react';

const INQUIRY_URL = 'https://iuser.kr/g5/bbs/board.php?bo_table=qa';
const DOMAIN_URL = 'https://jeju.iuser.kr';

type LegalModalType = 'privacy' | 'terms' | null;

export function Footer() {
  const [openModal, setOpenModal] = useState<LegalModalType>(null);

  return (
    <>
      <footer className="mt-10 border-t border-slate-200/80 bg-white">
        <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
          {/* Brand Lockup & Description */}
          <div className="space-y-2.5">
            <div className="flex items-center gap-2.5">
              <span
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#0284C7] text-white"
                aria-hidden="true"
              >
                <Plane className="h-4 w-4 -rotate-12" strokeWidth={2.2} />
              </span>
              <span className="text-[17px] font-bold tracking-tight text-slate-900">
                비행기떠요?
              </span>
            </div>

            <p className="max-w-3xl text-[13px] leading-relaxed text-slate-600">
              날씨 안 좋을 때 제주공항 항공편, 우도·마라도·추자도 여객선 운항 여부, 기상특보를 3초
              만에 확인하는 서비스입니다.
            </p>
            <p className="max-w-3xl text-xs leading-relaxed text-slate-500">
              이 정보는 공공데이터 기반 참고용이며, 실제 반영까지 약간의 시차가 있을 수 있어요. 최종
              탑승·승선 여부는 꼭 해당 항공사·선사 및 해경 안내를 확인해 주세요.
            </p>

            {/* Domain & Inquiry Links */}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 pt-1 text-[13px] text-slate-600">
              <span className="inline-flex items-center gap-1.5">
                <span className="text-slate-500">공식 도메인:</span>
                <a
                  href={DOMAIN_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-semibold text-[#0284C7] transition-colors hover:text-[#0369A1] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0284C7] focus-visible:rounded"
                >
                  <span>jeju.iuser.kr</span>
                  <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                </a>
              </span>

              <span className="hidden text-slate-300 sm:inline" aria-hidden="true">
                |
              </span>

              <span className="inline-flex items-center gap-1.5">
                <MessageSquare className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                <span className="text-slate-500">문의:</span>
                <a
                  href={INQUIRY_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-semibold text-[#0284C7] transition-colors hover:text-[#0369A1] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0284C7] focus-visible:rounded"
                >
                  <span>iuser.kr 문의게시판</span>
                  <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                </a>
              </span>
            </div>
          </div>

          {/* Bottom Copyright & Policy Row */}
          <div className="mt-6 flex flex-col gap-2 border-t border-slate-100 pt-4 text-xs text-slate-400 sm:flex-row sm:items-center sm:justify-between">
            <p>© 2027 비행기떠요? (jeju.iuser.kr). All rights reserved.</p>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <a
                href={INQUIRY_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="transition-colors hover:text-slate-600 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0284C7] focus-visible:rounded"
              >
                문의하기
              </a>
              <span className="text-slate-300" aria-hidden="true">
                ·
              </span>
              <button
                type="button"
                onClick={() => setOpenModal('privacy')}
                className="transition-colors hover:text-slate-600 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0284C7] focus-visible:rounded"
              >
                개인정보처리방침
              </button>
              <span className="text-slate-300" aria-hidden="true">
                ·
              </span>
              <button
                type="button"
                onClick={() => setOpenModal('terms')}
                className="transition-colors hover:text-slate-600 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0284C7] focus-visible:rounded"
              >
                이용약관
              </button>
            </div>
          </div>
        </div>
      </footer>

      {/* Lightweight Policy Dialog */}
      {openModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="footer-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-xs"
          onClick={() => setOpenModal(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-3">
              <h2 id="footer-modal-title" className="text-base font-bold text-slate-900">
                {openModal === 'privacy' ? '개인정보처리방침' : '이용약관'}
              </h2>
              <button
                type="button"
                onClick={() => setOpenModal(null)}
                aria-label="닫기"
                className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {openModal === 'privacy' ? (
              <div className="mt-4 space-y-2.5 text-[13px] leading-relaxed text-slate-600">
                <p>
                  비행기떠요?(jeju.iuser.kr)는 회원가입이나 로그인을 요구하지 않으며, 이용자의
                  이름·연락처·위치 등 개인정보를 수집하거나 저장하지 않습니다.
                </p>
                <p>
                  서비스 안정화 및 오류 확인을 위한 기본 접속 로그만 호스팅 환경에서 최소한으로
                  처리됩니다.
                </p>
                <p>
                  개인정보 및 서비스 관련 문의는{' '}
                  <a
                    href={INQUIRY_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-semibold text-[#0284C7] underline"
                  >
                    iuser.kr 문의게시판
                  </a>
                  을 이용해 주세요.
                </p>
              </div>
            ) : (
              <div className="mt-4 space-y-2.5 text-[13px] leading-relaxed text-slate-600">
                <p>
                  본 서비스는 한국공항공사, 기상청, 한국해양교통안전공단의 공공데이터를 바탕으로
                  제주 항공·여객선·기상 정보를 알기 쉽게 제공하는 참고용 서비스입니다.
                </p>
                <p>
                  데이터 갱신 시차나 기상 급변으로 실제 운항 현황과 다를 수 있으므로, 최종 탑승·승선
                  여부는 반드시 해당 항공사·선사 및 해경의 공식 안내를 확인해 주세요.
                </p>
                <p>
                  참고 정보 이용으로 발생한 지연·결항 등 손해에 대해서는 별도의 책임을 지지
                  않습니다.
                </p>
              </div>
            )}

            <div className="mt-5 flex justify-end">
              <button
                type="button"
                onClick={() => setOpenModal(null)}
                className="min-h-[40px] rounded-xl bg-[#0284C7] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#0369A1]"
              >
                확인
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
