import { colors } from '../../theme/tokens';
import { cn } from '@/lib/utils';

export type TabId = 'today' | 'me' | 'inbox' | 'family' | 'icebox' | 'investments' | 'planning' | 'completed';

interface Tab {
  id: TabId;
  label: string;
  badge?: number;
}

interface TabBarProps {
  tabs: Tab[];
  activeTab: TabId;
  onTabChange: (tab: TabId) => void;
}

export function TabBar({ tabs, activeTab, onTabChange }: TabBarProps) {
  return (
    <nav className="flex min-w-0 items-center gap-1 overflow-x-auto px-2 py-2 sm:gap-2 sm:px-5 sm:py-3">
      {tabs.map((tab) => {
        const isActive = activeTab === tab.id;
        return (
          <button
            key={tab.id}
            onClick={() => onTabChange(tab.id)}
            className={cn(
              "relative shrink-0 px-2.5 py-2.5 sm:px-4 sm:py-1.5 text-[13px] font-medium rounded-full transition-all duration-200",
              "focus:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
              isActive
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            <span className="flex items-center gap-1.5">
              {tab.label}
              {tab.badge !== undefined && tab.badge > 0 && (
                <span
                  style={{ background: isActive ? colors.activeBadge : colors.segmentedTrack, color: isActive ? colors.surface : colors.ink }}
                  className={cn(
                    "inline-flex items-center justify-center min-w-[1.125rem] h-[1.125rem] px-1 text-[10px] font-semibold rounded-full",
                    isActive
                      ? "bg-primary-foreground/20 text-primary-foreground"
                      : "bg-muted text-muted-foreground"
                  )}
                >
                  {tab.badge}
                </span>
              )}
            </span>
          </button>
        );
      })}
    </nav>
  );
}
