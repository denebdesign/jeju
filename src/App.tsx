import { useCallback, useEffect, useRef, useState } from 'react';
import { FerryTab } from './components/FerryTab';
import { FlightTab } from './components/FlightTab';
import { Footer } from './components/Footer';
import { Header } from './components/Header';
import { HeroSummary } from './components/HeroSummary';
import { TabNav } from './components/TabNav';
import { WeatherTab } from './components/WeatherTab';
import { fetchJejuLiveStatus } from './services/api';
import { SCENARIO_META } from './services/mockData';
import type { JejuLiveSnapshot, MainTab, ScenarioMode } from './types/status';

export default function App() {
  const [scenario, setScenario] = useState<ScenarioMode>('caution');
  const [activeTab, setActiveTab] = useState<MainTab>('flights');
  const [snapshot, setSnapshot] = useState<JejuLiveSnapshot | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((message: string) => {
    setToastMessage(message);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastMessage(null);
      toastTimerRef.current = null;
    }, 2200);
  }, []);

  const loadStatus = useCallback(
    async (targetScenario: ScenarioMode, announce?: string, preferLive: boolean = true) => {
      setIsRefreshing(true);
      setErrorMessage(null);
      try {
        const nextSnapshot = await fetchJejuLiveStatus(targetScenario, preferLive);
        setSnapshot(nextSnapshot);
        if (announce) {
          showToast(announce);
        }
      } catch {
        setErrorMessage('정보를 불러오지 못했어요. 잠시 후 다시 눌러 주세요.');
      } finally {
        window.setTimeout(() => {
          setIsRefreshing(false);
        }, 200);
      }
    },
    [showToast]
  );

  useEffect(() => {
    void loadStatus('caution', undefined, true);
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, [loadStatus]);

  const handleScenarioChange = (nextScenario: ScenarioMode) => {
    setScenario(nextScenario);
    void loadStatus(
      nextScenario,
      `${SCENARIO_META[nextScenario].shortLabel} 상태로 바꿨어요.`,
      false
    );
  };

  const handleRefresh = () => {
    void loadStatus(scenario, '지금 시각으로 새로 불러왔어요.', true);
  };

  return (
    <div className="flex min-h-screen flex-col bg-[#F8FAFC] text-slate-900">
      <Header isRefreshing={isRefreshing} onRefresh={handleRefresh} />

      <div className="flex-1">
        {errorMessage && (
          <div className="mx-auto max-w-5xl px-4 pt-4 sm:px-6">
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-sm text-[#B91C1C] shadow-xs"
            >
              <span>{errorMessage}</span>
              <button
                type="button"
                onClick={handleRefresh}
                className="min-h-[36px] rounded-lg border border-[#FECACA] bg-white px-3 text-xs font-semibold text-[#B91C1C] hover:bg-red-50"
              >
                다시 시도
              </button>
            </div>
          </div>
        )}

        {!snapshot ? (
          <div
            className="mx-auto max-w-5xl space-y-3 px-4 pt-5 sm:px-6"
            aria-busy="true"
            aria-label="운항 정보 로딩 중"
          >
            <div className="h-16 animate-pulse rounded-2xl bg-slate-200/70" />
            <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
              <div className="h-28 animate-pulse rounded-2xl bg-slate-200/70" />
              <div className="h-28 animate-pulse rounded-2xl bg-slate-200/70" />
              <div className="h-28 animate-pulse rounded-2xl bg-slate-200/70" />
            </div>
            <div className="h-64 animate-pulse rounded-2xl bg-slate-200/70" />
          </div>
        ) : (
          <>
            <div className="mx-auto max-w-5xl px-4 pb-2 pt-4 sm:px-6 sm:pt-5">
              <HeroSummary
                snapshot={snapshot}
                scenario={scenario}
                activeTab={activeTab}
                onScenarioChange={handleScenarioChange}
                onTabChange={setActiveTab}
              />
            </div>

            {/* Sticky Main Tab Bar pinned cleanly at top-0 with backdrop blur */}
            <TabNav activeTab={activeTab} onTabChange={setActiveTab} />

            <main className="mx-auto w-full max-w-5xl px-4 pt-3 sm:px-6">
              {(() => {
                const activeKey =
                  activeTab === 'flights'
                    ? 'flights'
                    : activeTab === 'ferries'
                    ? 'ferries'
                    : 'weather';
                const tabState = snapshot.sourceBreakdown[activeKey];
                const tabLabel =
                  activeTab === 'flights'
                    ? '항공편'
                    : activeTab === 'ferries'
                    ? '여객선'
                    : '기상·특보';
                if (tabState === 'live') return null;
                if (tabState === 'stale') {
                  return (
                    <div className="mb-3 rounded-xl border border-[#FDE68A] bg-[#FFFBEB] px-3.5 py-2 text-xs font-medium text-[#B45309]">
                      {tabLabel} API 응답이 잠시 지연되어 직전 실시간 정보를 보여드리고 있어요.
                    </div>
                  );
                }
                if (snapshot.dataSource === 'live') {
                  return (
                    <div className="mb-3 rounded-xl border border-slate-200 bg-slate-100 px-3.5 py-2 text-xs font-medium text-slate-600">
                      현재 {tabLabel} API 응답을 받지 못해 임시 예시 데이터를 표시 중이에요.
                    </div>
                  );
                }
                return null;
              })()}
              <div className="transition-opacity duration-150">
                {activeTab === 'flights' && <FlightTab flights={snapshot.flights} />}
                {activeTab === 'ferries' && <FerryTab ferries={snapshot.ferries} />}
                {activeTab === 'weather' && (
                  <WeatherTab
                    regions={snapshot.weatherRegions}
                    advisories={snapshot.advisories}
                    guidanceLines={snapshot.guidanceLines}
                  />
                )}
              </div>
            </main>
          </>
        )}
      </div>

      <Footer />

      {/* Transient feedback toast */}
      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 left-1/2 z-50 -translate-x-1/2 whitespace-nowrap rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-medium text-white shadow-lg"
        >
          {toastMessage}
        </div>
      )}
    </div>
  );
}
