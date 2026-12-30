export function Footer() {
  return (
    <footer className="mt-10 border-t border-slate-200/80 bg-white">
      <div className="mx-auto max-w-5xl space-y-2 px-4 py-6 text-center sm:px-6 sm:text-left">
        <p className="text-[13px] leading-relaxed text-slate-600">
          이 정보는 공공데이터 기반 참고용이며, 실제 반영까지 약간의 시차가 있을 수 있어요. 최종
          탑승·승선 여부는 꼭 해당 항공사·선사 및 해경 안내를 확인해 주세요.
        </p>
        <p className="text-xs text-slate-400">
          © 비행기떠요? (jeju.iuser.kr)
        </p>
      </div>
    </footer>
  );
}
