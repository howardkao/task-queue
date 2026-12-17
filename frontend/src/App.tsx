import { colors, radius } from './theme/tokens';
import { useState, useEffect, lazy, Suspense, useCallback, useRef } from 'react';
import { QueryClient, QueryClientProvider, MutationCache, QueryCache } from '@tanstack/react-query';
import { TabBar } from './components/shared/TabBar';
import type { TabId } from './components/shared/TabBar';
import { AddTaskPopover } from './components/shared/AddTaskPopover';
import { SideDrawer } from './components/shared/SideDrawer';
import { useIceboxedTasks, useMeInbox } from './hooks/useTasks';
import { useAuth } from './hooks/useAuth';
import { ToastProvider, useToast } from './components/shared/Toast';
import { useIsMobile } from './hooks/useViewport';
import { PendingCompleteBar } from './components/shared/PendingCompleteBar';

const TodayView = lazy(() => import('./components/TodayView/TodayView').then(module => ({ default: module.TodayView })));
const FocusView = lazy(() => import('./components/FocusView/FocusView').then(module => ({ default: module.FocusView })));
const InboxView = lazy(() => import('./components/InboxView/InboxView').then(module => ({ default: module.InboxView })));
const CompletedView = lazy(() => import('./components/CompletedView/CompletedView').then(module => ({ default: module.CompletedView })));
const IceboxView = lazy(() => import('./components/IceboxView/IceboxView').then(module => ({ default: module.IceboxView })));
const InvestmentListView = lazy(() => import('./components/InvestmentsView/InvestmentListView').then(module => ({ default: module.InvestmentListView })));
const InvestmentDetailView = lazy(() => import('./components/InvestmentsView/InvestmentDetailView').then(module => ({ default: module.InvestmentDetailView })));
const PlanningView = lazy(() => import('./components/PlanningView/PlanningView').then(module => ({ default: module.PlanningView })));
const Login = lazy(() => import('./components/Auth/Login').then(module => ({ default: module.Login })));
const AdminPanel = lazy(() => import('./components/Auth/AdminPanel').then(module => ({ default: module.AdminPanel })));

/** React Query errors routed here; set from AppContent so toasts use current showToast. */
const queryErrorSink: { current: ((error: Error) => void) | null } = { current: null };

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: 1,
    },
  },
  queryCache: new QueryCache({
    onError: (error) => {
      queryErrorSink.current?.(error as Error);
    },
  }),
  mutationCache: new MutationCache({
    onError: (error) => {
      queryErrorSink.current?.(error as Error);
    },
  }),
});

function AppContent() {
  const { showToast } = useToast();

  const notifyQueryError = useCallback(
    (error: Error) => {
      // Queries that start before sign-in finishes are not worth an error message.
      if (error.message === 'Authentication required') return;
      showToast(error.message || 'Something went wrong');
    },
    [showToast],
  );

  useEffect(() => {
    queryErrorSink.current = notifyQueryError;
    return () => {
      queryErrorSink.current = null;
    };
  }, [notifyQueryError]);

  const { user, loading: authLoading, signOut } = useAuth();
  // Keep the legacy "me" and "planning" tab IDs for Plan and Retros.
  const [activeTab, setActiveTab] = useState<TabId>('today');
  const [inboxOpened, setInboxOpened] = useState(false);
  const inbox = useMeInbox(user?.uid ?? '');
  const { data: iceboxTasks = [] } = useIceboxedTasks({ enabled: !!user });
  const [openInvestmentId, setOpenInvestmentId] = useState<string | null>(null);
  const [showAdmin, setShowAdmin] = useState(false);
  const [showMenu, setShowMenu] = useState(false);
  const [addTaskOpen, setAddTaskOpen] = useState(false);
  const addTaskButton = useRef<HTMLButtonElement>(null);
  const isMobile = useIsMobile();

  const handleTabChange = useCallback((tab: TabId) => {
    setActiveTab(tab);
    if (tab === 'inbox') setInboxOpened(true);
    if (tab !== 'investments') setOpenInvestmentId(null);
    setShowMenu(false);
  }, []);

  const openInbox = useCallback(() => handleTabChange('inbox'), [handleTabChange]);

  const handleSignOut = () => {
    setShowMenu(false);
    setAddTaskOpen(false);
    signOut();
  };

  const closeAddTask = useCallback((restoreFocus: boolean) => {
    setAddTaskOpen(false);
    if (restoreFocus) addTaskButton.current?.focus();
  }, []);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const target = e.target;
      if (target instanceof Element && target.closest('input, textarea, select')) return;
      if (e.key === 'n') {
        if (!user || e.defaultPrevented || e.isComposing || e.repeat || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
        if (target instanceof HTMLElement && target.isContentEditable) return;
        e.preventDefault();
        setAddTaskOpen(true);
        return;
      }
      const tab = primaryTabs.find((_, index) => e.key === String(index + 1));
      if (tab) handleTabChange(tab.id);
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [handleTabChange, user]);

  // Auth loading spinner
  if (authLoading && !user) {
    return (
      <div style={{
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        minHeight: '100vh', background: colors.paper,
        fontFamily: "'DM Sans', sans-serif",
        color: colors.ink3, fontSize: '15px',
      }}>
        Loading...
      </div>
    );
  }

  // Not logged in
  if (!user) {
    return (
      <Suspense fallback={<FullPageLoading />}>
        <Login />
      </Suspense>
    );
  }

  return (
    <div style={{
      fontFamily: "'DM Sans', sans-serif",
      background: colors.paper,
      color: colors.ink,
      height: '100vh',
      minHeight: '100vh',
      display: 'flex',
      flexDirection: 'column',
      overflow: 'hidden',
    }}>
      <div style={{
        position: 'relative',
        display: 'flex',
        alignItems: 'center',
        borderBottom: `1px solid ${colors.line}`,
        background: colors.surface,
        flexShrink: 0,
      }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <TabBar
            tabs={primaryTabs.map(tab => tab.id === 'inbox' ? { ...tab, badge: inbox.inboxTasks.length } : tab)}
            activeTab={activeTab}
            onTabChange={handleTabChange}
          />
        </div>
        <div style={{
          display: 'flex', alignItems: 'center', gap: '8px',
          padding: isMobile ? '6px 8px 6px 0' : '12px 16px', flexShrink: 0,
        }}>
          <div style={{ position: isMobile ? undefined : 'relative' }}>
            <button
              ref={addTaskButton}
              type="button"
              onClick={() => setAddTaskOpen(open => !open)}
              aria-haspopup="dialog"
              aria-expanded={addTaskOpen}
              aria-controls={addTaskOpen ? 'header-add-task' : undefined}
              aria-keyshortcuts="N"
              style={addTaskBtn}
            >
              <span aria-hidden="true" style={{ fontSize: '16px', lineHeight: 1 }}>+</span>
              Add task
              {!isMobile && <kbd aria-hidden="true" style={addTaskShortcut}>N</kbd>}
            </button>
            {addTaskOpen && (
              <AddTaskPopover isMobile={isMobile} triggerRef={addTaskButton} onClose={closeAddTask} />
            )}
          </div>
          <button
            onClick={() => setShowMenu(true)}
            style={menuBtn}
            aria-label="Open menu"
            title="Open menu"
          >
            {isMobile ? '☰' : 'Menu'}
          </button>
        </div>
      </div>

      <SideDrawer open={showMenu} onClose={() => setShowMenu(false)} title="Menu">
        <div style={{ display: 'grid', gap: '8px' }}>
          <button
            onClick={() => handleTabChange('icebox')}
            style={drawerActionBtn}
          >
            Icebox
            {iceboxTasks.length > 0 && (
              <span style={drawerBadge}>{iceboxTasks.length}</span>
            )}
          </button>

          <button
            onClick={() => handleTabChange('completed')}
            style={drawerActionBtn}
          >
            Completed
          </button>

          {user.isAdmin && (
            <button
              onClick={() => {
                setShowMenu(false);
                setShowAdmin(true);
              }}
              style={drawerActionBtn}
            >
              Invites
            </button>
          )}

          <div style={{ fontSize: '12px', color: colors.ink3, padding: '6px 4px' }}>
            {user.email}
          </div>

          <button onClick={handleSignOut} style={drawerActionBtn}>
            Sign Out
          </button>
        </div>
      </SideDrawer>

      <div style={{ flex: 1, minHeight: 0, overflow: 'hidden' }}>
        <Suspense fallback={<SectionLoading />}>
          {activeTab === 'today' && <FocusView />}
          {activeTab === 'me' && (
            <TodayView plannerScope="me" inboxCount={inbox.inboxTasks.length} onOpenInbox={openInbox} />
          )}
          {activeTab === 'family' && <TodayView plannerScope="family" />}
          {activeTab === 'planning' && <PlanningView onOpenPlanner={() => handleTabChange('me')} />}
          {inboxOpened && (
            <div hidden={activeTab !== 'inbox'} style={{ height: '100%' }}>
              <InboxView
                key={user.uid}
                uid={user.uid}
                tasks={inbox.inboxTasks}
                meTasks={inbox.meTasks}
                investments={inbox.investments}
                loading={inbox.loading}
                loadError={inbox.loadError}
              />
            </div>
          )}

          {activeTab === 'icebox' && (
            <IceboxView />
          )}

          {activeTab === 'completed' && <CompletedView />}

          {activeTab === 'investments' && !openInvestmentId && (
            <InvestmentListView onOpenInvestment={setOpenInvestmentId} />
          )}

          {activeTab === 'investments' && openInvestmentId && (
            <InvestmentDetailView
              investmentId={openInvestmentId}
              onBack={() => setOpenInvestmentId(null)}
            />
          )}
        </Suspense>
      </div>

      <PendingCompleteBar />

      {showAdmin && (
        <Suspense fallback={null}>
          <AdminPanel onClose={() => setShowAdmin(false)} />
        </Suspense>
      )}
    </div>
  );
}

const primaryTabs: Array<{ id: TabId; label: string }> = [
  { id: 'today', label: 'Today' },
  { id: 'me', label: 'Plan' },
  { id: 'inbox', label: 'Inbox' },
  { id: 'family', label: 'Family' },
  { id: 'investments', label: 'Investments' },
  { id: 'planning', label: 'Retros' },
];

function FullPageLoading() {
  return (
    <div style={{
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      minHeight: '100vh',
      background: colors.paper,
      fontFamily: "'DM Sans', sans-serif",
      color: colors.ink3,
      fontSize: '15px',
    }}>
      Loading...
    </div>
  );
}

function SectionLoading() {
  return (
    <div style={{
      height: '100%',
      padding: '24px 16px',
      color: colors.ink3,
      fontSize: '14px',
      textAlign: 'center',
      boxSizing: 'border-box',
    }}>
      Loading...
    </div>
  );
}

const headerBtn: React.CSSProperties = {
  padding: '6px 12px',
  border: `1px solid ${colors.controlBorder}`,
  borderRadius: '8px',
  background: colors.surface,
  cursor: 'pointer',
  fontSize: '12px',
  fontWeight: 600,
  color: colors.ink,
  fontFamily: 'inherit',
};

const menuBtn: React.CSSProperties = {
  ...headerBtn,
  minWidth: '42px',
  textAlign: 'center',
  background: colors.surface,
  border: `1px solid ${colors.controlBorder}`,
  borderRadius: radius.pill,
  padding: '6px 14px',
  minHeight: '40px',
  fontSize: '18px',
  color: colors.ink,
};

const addTaskBtn: React.CSSProperties = {
  ...headerBtn,
  display: 'flex',
  alignItems: 'center',
  gap: '6px',
  minHeight: '40px',
  border: 'none',
  borderRadius: radius.pill,
  background: colors.ink,
  color: colors.surface,
  fontSize: '13px',
  whiteSpace: 'nowrap',
};

const addTaskShortcut: React.CSSProperties = {
  padding: '0 5px',
  borderRadius: '4px',
  background: colors.activeBadge,
  fontFamily: 'inherit',
  fontSize: '11px',
};

const drawerActionBtn: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '8px',
  width: '100%',
  padding: '10px 12px',
  border: `1px solid ${colors.controlBorder}`,
  borderRadius: '10px',
  background: colors.surface,
  cursor: 'pointer',
  color: colors.ink,
  fontSize: '14px',
  fontWeight: 600,
  fontFamily: 'inherit',
};

const drawerBadge: React.CSSProperties = {
  background: colors.ink,
  color: colors.surface,
  fontSize: '11px',
  fontWeight: 700,
  padding: '2px 7px',
  borderRadius: radius.pill,
};

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <AppContent />
      </ToastProvider>
    </QueryClientProvider>
  );
}

export default App;
