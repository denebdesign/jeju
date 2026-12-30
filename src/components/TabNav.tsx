import { CloudSun, Plane, Ship } from 'lucide-react';
import type { MainTab } from '../types/status';

interface TabNavProps {
  activeTab: MainTab;
  onTabChange: (tab: MainTab) => void;
}

const TABS: { id: MainTab; label: string; icon: typeof Plane }[] = [
  { id: 'flights', label: '항공편', icon: Plane },
  { id: 'ferries', label: '여객선', icon: Ship },
  { id: 'weather', label: '기상·특보', icon: CloudSun },
];

export function TabNav({ activeTab, onTabChange }: TabNavProps) {
  return (
    <div className="sticky top-0 z-30 border-b border-slate-200/80 bg-[#F8FAFC]/88 py-2 backdrop-blur-md">
      <div className="mx-auto max-w-5xl px-4 sm:px-6">
        <nav
          aria-label="상세 정보 탭"
          className="grid grid-cols-3 gap-1.5 rounded-2xl border border-slate-200/90 bg-white/95 p-1 shadow-xs"
        >
          {TABS.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onTabChange(tab.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 whitespace-nowrap rounded-xl px-2 text-[13px] font-semibold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0284C7] sm:text-sm ${
                  isActive
                    ? 'bg-[#0284C7] text-white shadow-xs'
                    : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" strokeWidth={2.2} aria-hidden="true" />
                <span className="whitespace-nowrap">{tab.label}</span>
              </button>
            );
          })}
        </nav>
      </div>
    </div>
  );
}
