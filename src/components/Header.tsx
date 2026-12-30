import { Plane, RefreshCw } from 'lucide-react';

interface HeaderProps {
  isRefreshing: boolean;
  onRefresh: () => void;
}

export function Header({ isRefreshing, onRefresh }: HeaderProps) {
  return (
    <header className="border-b border-slate-200/80 bg-white">
      <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-3 px-4 sm:px-6">
        <div className="flex min-w-0 items-center gap-2">
          <span
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#0284C7] text-white"
            aria-hidden="true"
          >
            <Plane className="h-4 w-4 -rotate-12" strokeWidth={2.2} />
          </span>
          <span className="truncate whitespace-nowrap text-[17px] font-bold tracking-tight text-slate-900">
            비행기떠요?
          </span>
        </div>

        <button
          type="button"
          onClick={onRefresh}
          disabled={isRefreshing}
          className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0284C7] focus-visible:ring-offset-1 active:scale-[0.98] disabled:opacity-60"
          aria-label="지금 상태 새로고침"
        >
          <RefreshCw
            className={`h-4 w-4 text-[#0284C7] ${isRefreshing ? 'animate-spin' : ''}`}
            strokeWidth={2.2}
          />
          <span>새로고침</span>
        </button>
      </div>
    </header>
  );
}
