import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useState,
  type CSSProperties,
  type MouseEvent as ReactMouseEvent,
} from 'react';
import { useGraphStore } from './store/useGraph';
import './styles/main.css';
import './styles/layout.css';
import './styles/components.css';
import './styles/database.css';
import './styles/link-import.css';
import './styles/timeline.css';

import TopBar from './layout/TopBar';
import UniverseTree from './layout/UniverseTree';
import FocusStage from './core/FocusStage';
import RightSidePanel from './layout/RightSidePanel';
import ErrorBoundary from './components/ErrorBoundary';
import DataLoadBanner from './components/DataLoadBanner';
import RadialMenu from './components/RadialMenu';
import LinkImportProgress from './components/LinkImportProgress';
import { useHotkeys } from './hooks/useHotkeys';
import { useLinkImportJobs } from './hooks/useLinkImportJobs';
import {
  buildHotkeyCommand,
  getRadialRootActions,
  getShortcutActions,
  isActionDisabled,
  type HotkeyAction,
  type HotkeyExecutionContext,
  type HotkeyScope,
} from './knowledge/hotkeys';
import { dispatchHotkeyCommand } from './knowledge/hotkeyCommands';
import { READ_ONLY_DEPLOYMENT } from './knowledge/deploymentMode';

// 非默认视图按需加载：只有切到对应视图才拉取对应代码块
const TemporalIndexWorkspace = lazy(() => import('./core/TemporalIndexWorkspace'));
const NodeDatabase = lazy(() => import('./components/NodeDatabase'));
const QuestionDatabase = lazy(() => import('./components/QuestionDatabase'));
const SupertagLibrary = lazy(() => import('./components/SupertagLibrary'));
const MechanismLensPanel = lazy(() => import('./components/MechanismLensPanel'));
const ConceptBlocksWorkspace = lazy(() => import('./panels/ConceptBlocksWorkspace'));

const LEFT_PANEL_MIN_WIDTH = 180;
const LEFT_PANEL_MAX_WIDTH = 560;
const LEFT_PANEL_COLLAPSED_WIDTH = 42;
const RIGHT_PANEL_MIN_WIDTH = 280;
const RIGHT_PANEL_MAX_WIDTH = 1200;
// 至少给中间内容区保留的宽度
const CENTER_MIN_WIDTH = 480;

function clampLeftPanelWidth(width: number): number {
  return Math.min(LEFT_PANEL_MAX_WIDTH, Math.max(LEFT_PANEL_MIN_WIDTH, width));
}

function clampRightPanelWidth(width: number): number {
  const viewportCap = Math.max(
    RIGHT_PANEL_MIN_WIDTH,
    window.innerWidth - LEFT_PANEL_COLLAPSED_WIDTH - CENTER_MIN_WIDTH,
  );
  const maxWidth = Math.min(RIGHT_PANEL_MAX_WIDTH, viewportCap);
  return Math.min(maxWidth, Math.max(RIGHT_PANEL_MIN_WIDTH, width));
}

export default function App() {
  const notifications = useGraphStore((s) => s.notifications);
  const activeView = useGraphStore((s) => s.activeView);
  const selectedNodeId = useGraphStore((s) => s.selectedNodeId);
  const setActiveView = useGraphStore((s) => s.setActiveView);
  const initialize = useGraphStore((s) => s.initialize);
  const [leftPanelWidth, setLeftPanelWidth] = useState(260);
  const [rightPanelWidth, setRightPanelWidth] = useState(360);
  const [isLeftPanelCollapsed, setIsLeftPanelCollapsed] = useState(false);
  const [isIndexFocusMode, setIsIndexFocusMode] = useState(false);

  useEffect(() => {
    void initialize();
  }, [initialize]);

  const startLeftPanelResize = useCallback((event: ReactMouseEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsLeftPanelCollapsed(false);

    const startX = event.clientX;
    const startWidth = leftPanelWidth;

    const handleMouseMove = (moveEvent: MouseEvent) => {
      const nextWidth = startWidth + moveEvent.clientX - startX;
      setLeftPanelWidth(clampLeftPanelWidth(nextWidth));
    };

    const handleMouseUp = () => {
      document.body.classList.remove('is-resizing-left-panel');
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };

    document.body.classList.add('is-resizing-left-panel');
    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
  }, [leftPanelWidth]);

  const startRightPanelResize = useCallback((event: ReactMouseEvent<HTMLDivElement>) => {
    event.preventDefault();

    const startX = event.clientX;
    const startWidth = rightPanelWidth;

    const handleMouseMove = (moveEvent: MouseEvent) => {
      const nextWidth = startWidth + startX - moveEvent.clientX;
      setRightPanelWidth(clampRightPanelWidth(nextWidth));
    };

    const handleMouseUp = () => {
      document.body.classList.remove('is-resizing-right-panel');
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };

    document.body.classList.add('is-resizing-right-panel');
    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
  }, [rightPanelWidth]);

  /**
   * 焦点区域 → 单键直达键位（菜单本身是固定的，不受它影响）。
   *
   * 命中判定复用面板已有的稳定选择器，避免为「谁在上层」新增 props：
   * 左栏 = 目录树；右栏解释卡区块 = 解释卡；右栏问题区块 = 问题卡；
   * 其余（顶栏、中央视图）只保留全局键位。监听 `pointerdown` 与 `focusin` 两个真实
   * 交互入口 —— 只跟指针会在鼠标移出面板后把键位改掉，跟键盘焦点则覆盖 Tab 进来。
   */
  const [focusScope, setFocusScope] = useState<HotkeyScope>('global');

  useEffect(() => {
    const resolveScope = (target: EventTarget | null): HotkeyScope | null => {
      if (!(target instanceof Element)) return null;
      if (target.closest('.right-questions-list')) return 'question-card';
      if (target.closest('.explanation-panel')) return 'explanation';
      if (target.closest('#left-panel')) return 'tree';
      if (target.closest('#right-panel')) return 'explanation';
      return null;
    };
    const handleFocusIn = (event: FocusEvent) => {
      const scope = resolveScope(event.target);
      setFocusScope(scope ?? 'global');
    };
    const handlePointerDown = (event: PointerEvent) => {
      const scope = resolveScope(event.target);
      if (scope) setFocusScope(scope);
    };
    window.addEventListener('focusin', handleFocusIn);
    window.addEventListener('pointerdown', handlePointerDown, true);
    return () => {
      window.removeEventListener('focusin', handleFocusIn);
      window.removeEventListener('pointerdown', handlePointerDown, true);
    };
  }, []);

  const selectedTreeNodeId = useGraphStore((s) => s.selectedTreeNodeId);
  const selectedQuestionId = useGraphStore((s) => s.selectedQuestionId);

  const hotkeyContext = useMemo<HotkeyExecutionContext>(() => ({
    selectedTreeNodeId,
    selectedNodeId,
    selectedQuestionId,
    isReadOnly: READ_ONLY_DEPLOYMENT,
  }), [selectedNodeId, selectedQuestionId, selectedTreeNodeId]);

  const radialActions = useMemo(() => getRadialRootActions(), []);

  // 单键直达按焦点区域换键位，并滤掉当前被禁用的（只读 / 未选中不该有捷径）
  const shortcutActions = useMemo(
    () => getShortcutActions(focusScope)
      .filter((action) => !isActionDisabled(action, hotkeyContext).disabled),
    [focusScope, hotkeyContext],
  );

  const executeHotkeyAction = useCallback((action: HotkeyAction) => {
    const behavior = action.behavior;
    if (!behavior) return;

    if (behavior.kind === 'view') {
      setActiveView(behavior.view);
      return;
    }
    if (behavior.kind === 'toggle-sidebar') {
      setIsLeftPanelCollapsed((value) => !value);
      return;
    }

    const command = buildHotkeyCommand(behavior.command, {
      selectedTreeNodeId,
      selectedNodeId,
      selectedQuestionId,
    });
    if (command) dispatchHotkeyCommand(command);
  }, [selectedNodeId, selectedQuestionId, selectedTreeNodeId, setActiveView]);

  const hotkeys = useHotkeys({
    actions: shortcutActions,
    context: hotkeyContext,
    onExecuteAction: executeHotkeyAction,
  });

  // 后台链接导入：轮询任务表 + 完成时的副作用（重载数据 / 选中条目 / 通知）
  useLinkImportJobs();

  const appStyle = {
    '--left-panel-width': `${isLeftPanelCollapsed ? LEFT_PANEL_COLLAPSED_WIDTH : leftPanelWidth}px`,
    '--right-panel-width': `${rightPanelWidth}px`,
  } as CSSProperties;
  const isIndexFocusActive = activeView === 'index' && !!selectedNodeId && isIndexFocusMode;

  return (
    <div id="app" className={isIndexFocusActive ? 'is-index-focus' : undefined} style={appStyle}>
      {/* ── 顶栏 ── */}
      <header className="header" id="header">
        <TopBar isIndexFocusMode={isIndexFocusMode} onToggleIndexFocus={() => setIsIndexFocusMode((value) => !value)} />
      </header>

      {/* ── 左侧：目录树（永远显示） ── */}
      <aside className={`left-panel${isLeftPanelCollapsed ? ' left-panel--collapsed' : ''}`} id="left-panel">
        <UniverseTree
          isCollapsed={isLeftPanelCollapsed}
          onToggleCollapsed={() => setIsLeftPanelCollapsed((value) => !value)}
        />
        {!isLeftPanelCollapsed && (
          <div
            className="left-panel-resize-handle"
            onMouseDown={startLeftPanelResize}
            title="拖动调整目录宽度"
          />
        )}
      </aside>

      {/* ── 中间：主可视化区（永远是视图；问题也在此呈现） ── */}
      <main className="center-area" id="center-area">
        <DataLoadBanner />
        <ErrorBoundary key={activeView} scope="中间视图">
        <Suspense
          fallback={
            <section
              className="center-view"
              id="center-view"
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: 13,
                color: 'rgba(226,232,240,0.45)',
              }}
            >
              正在加载视图…
            </section>
          }
        >
        {activeView === 'index' ? (
          <section className="center-view" id="center-view">
            <TemporalIndexWorkspace />
          </section>
        ) : activeView === 'database' ? (
          <section className="center-view" id="center-view" style={{ height: '100%', padding: 16 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <h2 style={{ margin: 0, fontSize: 15 }}>🗄️ 节点库</h2>
              <button className="btn btn-sm" onClick={() => setActiveView('universe')}>← 返回视图</button>
            </div>
            <NodeDatabase />
          </section>
        ) : activeView === 'questions' ? (
          <section className="center-view" id="center-view" style={{ height: '100%', padding: 16 }}>
            <div className="qdb-page-header">
              <h2 className="qdb-page-title">❓ 问题库</h2>
              <button className="btn btn-sm" onClick={() => setActiveView('universe')}>← 返回视图</button>
            </div>
            <QuestionDatabase />
          </section>
        ) : activeView === 'supertags' ? (
          <section className="center-view" id="center-view" style={{ height: '100%', padding: 16 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <h2 style={{ margin: 0, fontSize: 15 }}># Supertag 库</h2>
              <button className="btn btn-sm" onClick={() => setActiveView('universe')}>← 返回视图</button>
            </div>
            <SupertagLibrary />
          </section>
        ) : activeView === 'mechanism' ? (
          <section className="center-view" id="center-view">
            <MechanismLensPanel />
          </section>
        ) : activeView === 'blocks' ? (
          <section className="center-view" id="center-view" style={{ height: '100%', overflow: 'hidden' }}>
            <ConceptBlocksWorkspace />
          </section>
        ) : (
          /* 默认：永远显示推理内核（核心视图） */
          <section className="center-view" id="center-view">
            <FocusStage />
          </section>
        )}
        </Suspense>
        </ErrorBoundary>
      </main>

      {/* ── 右侧：详情解释卡 + 关系网（错误边界在面板内部，避免破坏栅格命名区域） ── */}
      <RightSidePanel onResizeStart={startRightPanelResize} />

      {/* ── 通知 Toast ── */}
      <div
        id="notification-container"
        style={{
          position: 'fixed',
          bottom: 16,
          right: 16,
          zIndex: 9999,
          display: 'flex',
          flexDirection: 'column',
          gap: 8,
          pointerEvents: 'none',
        }}
      >
        {notifications.map((n) => {
          const colorMap: Record<string, string> = {
            info:    '#8b5cf6',
            success: '#10b981',
            warning: '#f59e0b',
            error:   '#ef4444',
          };
          const iconMap: Record<string, string> = {
            info:    'ℹ️',
            success: '✅',
            warning: '⚠️',
            error:   '❌',
          };
          const color = colorMap[n.type] || '#8b5cf6';
          return (
            <div
              key={n.id}
              style={{
                background:     'rgba(15,15,25,0.95)',
                border:         `1px solid ${color}40`,
                borderLeft:     `3px solid ${color}`,
                borderRadius:   8,
                padding:        '10px 14px',
                display:        'flex',
                alignItems:     'center',
                gap:            8,
                fontSize:       13,
                color:          '#e2e8f0',
                backdropFilter: 'blur(12px)',
                boxShadow:      `0 4px 24px rgba(0,0,0,0.4), 0 0 0 1px ${color}20`,
                maxWidth:       320,
                pointerEvents:  'auto',
                animation:      'slideInRight 0.3s ease',
              }}
            >
              <span>{iconMap[n.type]}</span>
              <span>{n.message}</span>
            </div>
          );
        })}
      </div>

      {/* ── 后台导入进度（浮在顶栏下方，不遮挡任何操作） ── */}
      <LinkImportProgress />

      {/* ── 环形快捷菜单：Space 长按（临时）/ 轻点（固定）呼出 ── */}
      <RadialMenu
        isOpen={hotkeys.isOpen}
        isPinned={hotkeys.isPinned}
        position={hotkeys.position}
        actions={radialActions}
        context={hotkeyContext}
        onSelectAction={executeHotkeyAction}
        onClose={hotkeys.closeMenu}
        onTogglePin={hotkeys.togglePin}
      />
    </div>
  );
}
