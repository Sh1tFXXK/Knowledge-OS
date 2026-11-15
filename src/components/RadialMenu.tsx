import { useState, useMemo, useCallback, useEffect } from 'react';
import type { HotkeyAction, HotkeyExecutionContext } from '../knowledge/hotkeys';
import { isActionDisabled } from '../knowledge/hotkeys';
import { isEditableElement } from '../hooks/useHotkeys';
import { ChevronLeft, Lock } from 'lucide-react';
import '../styles/radial-menu.css';

export interface RadialMenuProps {
  isOpen: boolean;
  isPinned: boolean;
  position: { x: number; y: number };
  actions: HotkeyAction[];
  context: HotkeyExecutionContext;
  onSelectAction: (action: HotkeyAction) => void;
  onClose: () => void;
  onTogglePin?: () => void;
}

/** SVG Arc Path Generator */
function describeArc(
  x: number,
  y: number,
  innerRadius: number,
  outerRadius: number,
  startAngle: number,
  endAngle: number,
): string {
  const startAngleRad = ((startAngle - 90) * Math.PI) / 180.0;
  const endAngleRad = ((endAngle - 90) * Math.PI) / 180.0;

  const x1 = x + outerRadius * Math.cos(startAngleRad);
  const y1 = y + outerRadius * Math.sin(startAngleRad);
  const x2 = x + outerRadius * Math.cos(endAngleRad);
  const y2 = y + outerRadius * Math.sin(endAngleRad);

  const x3 = x + innerRadius * Math.cos(endAngleRad);
  const y3 = y + innerRadius * Math.sin(endAngleRad);
  const x4 = x + innerRadius * Math.cos(startAngleRad);
  const y4 = y + innerRadius * Math.sin(startAngleRad);

  const largeArcFlag = endAngle - startAngle <= 180 ? 0 : 1;

  return [
    `M ${x1} ${y1}`,
    `A ${outerRadius} ${outerRadius} 0 ${largeArcFlag} 1 ${x2} ${y2}`,
    `L ${x3} ${y3}`,
    `A ${innerRadius} ${innerRadius} 0 ${largeArcFlag} 0 ${x4} ${y4}`,
    'Z',
  ].join(' ');
}

export default function RadialMenu({
  isOpen,
  isPinned,
  position,
  actions,
  context,
  onSelectAction,
  onClose,
  onTogglePin,
}: RadialMenuProps) {
  const [parentAction, setParentAction] = useState<HotkeyAction | null>(null);
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  /** 键盘高亮位（方向键移动 / 回车执行）；鼠标悬停优先 */
  const [keyboardIndex, setKeyboardIndex] = useState(0);

  // 每次关闭/换作用域都要回到第一级：否则下次呼出会停在上次的子菜单里
  useEffect(() => {
    if (!isOpen) {
      setParentAction(null);
      setHoveredIndex(null);
      setKeyboardIndex(0);
    }
  }, [isOpen]);

  useEffect(() => {
    setParentAction(null);
    setHoveredIndex(null);
    setKeyboardIndex(0);
  }, [actions]);

  const currentActions = useMemo(() => {
    if (parentAction && parentAction.children && parentAction.children.length > 0) {
      return parentAction.children;
    }
    return actions;
  }, [actions, parentAction]);

  const numSectors = currentActions.length;
  const anglePerSector = 360 / Math.max(1, numSectors);

  const innerRadius = 45;
  const outerRadius = 145;
  const centerRadius = (innerRadius + outerRadius) / 2;

  const handleSectorClick = useCallback(
    (action: HotkeyAction) => {
      const { disabled } = isActionDisabled(action, context);
      if (disabled) return;

      if (action.children && action.children.length > 0) {
        setParentAction(action);
        setHoveredIndex(null);
        return;
      }

      // 执行动作一律收起菜单：面板动作多半会打开自己的模态框/表单，覆盖层留着会挡住它
      onSelectAction(action);
      onClose();
    },
    [context, onClose, onSelectAction],
  );

  const handleCenterClick = useCallback(() => {
    if (parentAction) {
      setParentAction(null);
      setHoveredIndex(null);
    } else {
      if (onTogglePin) {
        onTogglePin();
      } else {
        onClose();
      }
    }
  }, [onClose, onTogglePin, parentAction]);

  const goToRootStage = useCallback(() => {
    setParentAction(null);
    setHoveredIndex(null);
    setKeyboardIndex(0);
  }, []);

  /**
   * 轮盘打开时的键盘操作（菜单自己接管按键，不再走全局单键直达）：
   *   1–9 / 语义键 → 命中对应扇区（分组=进入二级，叶子=执行）
   *   ↑↓←→          → 移动键盘高亮
   *   Enter        → 执行当前高亮
   *   Escape       → 返回上一级；在第一级则关闭
   * 用捕获阶段 + stopPropagation 抢在全局 hook 之前，避免同一次按键被处理两遍。
   */
  useEffect(() => {
    if (!isOpen) return;

    const handleMenuKey = (event: KeyboardEvent) => {
      if (event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key === 'Space') return; // Space 是呼出键，菜单开着时不再重复处理

      const target = event.target;
      if (target instanceof HTMLElement && isEditableElement(target)) return;

      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        if (parentAction) goToRootStage();
        else onClose();
        return;
      }

      const count = currentActions.length;
      if (event.key === 'ArrowRight' || event.key === 'ArrowDown' || event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
        event.preventDefault();
        event.stopPropagation();
        const step = event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 1;
        setKeyboardIndex((current) => (count ? (current + step + count) % count : 0));
        return;
      }

      if (event.key === 'Enter') {
        event.preventDefault();
        event.stopPropagation();
        const action = currentActions[keyboardIndex];
        if (action) handleSectorClick(action);
        return;
      }

      // 数字键 = 按位置选（1..9）
      const positionIndex = /^[1-9]$/.test(event.key) ? Number(event.key) - 1 : -1;
      if (positionIndex >= 0 && positionIndex < count) {
        event.preventDefault();
        event.stopPropagation();
        setKeyboardIndex(positionIndex);
        handleSectorClick(currentActions[positionIndex]);
        return;
      }

      // 语义键 = 命中该扇区自己声明的 shortcut
      const pressed = event.key.toUpperCase();
      const matchIndex = currentActions.findIndex(
        (action) => (action.shortcut ?? '').toUpperCase() === pressed,
      );
      if (matchIndex >= 0) {
        event.preventDefault();
        event.stopPropagation();
        setKeyboardIndex(matchIndex);
        handleSectorClick(currentActions[matchIndex]);
      }
    };

    window.addEventListener('keydown', handleMenuKey, true);
    return () => window.removeEventListener('keydown', handleMenuKey, true);
  }, [currentActions, goToRootStage, handleSectorClick, isOpen, keyboardIndex, onClose, parentAction]);

  if (!isOpen) return null;

  // 鼠标悬停优先，其次是键盘高亮位（两个来源共用一套高亮样式）
  const activeIndex = hoveredIndex ?? keyboardIndex;
  const activeAction = currentActions[activeIndex] ?? null;
  const activeDisabledInfo = activeAction
    ? isActionDisabled(activeAction, context)
    : null;

  return (
    <div
      className="radial-menu-overlay"
      id="radial-menu-overlay"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        className="radial-menu-container"
        id="radial-menu-container"
        data-radial-stage={parentAction ? parentAction.id : 'root'}
        data-radial-sector-count={numSectors}
        style={{ left: position.x, top: position.y }}
      >
        {context.isReadOnly && (
          <div className="radial-menu-readonly-badge" id="radial-menu-readonly-badge">
            🔒 只读模式：修改类动作已锁定
          </div>
        )}
        <svg
          className="radial-menu-svg"
          width="320"
          height="320"
          viewBox="0 0 320 320"
        >
          {currentActions.map((action, idx) => {
            const startAngle = idx * anglePerSector;
            const endAngle = (idx + 1) * anglePerSector;
            const pathData = describeArc(160, 160, innerRadius, outerRadius, startAngle + 1, endAngle - 1);
            const { disabled } = isActionDisabled(action, context);
            const isActive = activeIndex === idx;

            return (
              <path
                key={action.id}
                d={pathData}
                data-radial-action={action.id}
                data-radial-sector-index={idx}
                aria-label={action.label}
                className={`radial-menu-sector${isActive ? ' is-hovered' : ''}${
                  disabled ? ' is-disabled' : ''
                }`}
                onPointerEnter={() => { setHoveredIndex(idx); setKeyboardIndex(idx); }}
                onPointerLeave={() => setHoveredIndex(null)}
                onClick={() => handleSectorClick(action)}
              />
            );
          })}
        </svg>

        <div className="radial-menu-labels">
          {currentActions.map((action, idx) => {
            const midAngle = (idx + 0.5) * anglePerSector;
            const rad = ((midAngle - 90) * Math.PI) / 180.0;
            const itemX = 160 + centerRadius * Math.cos(rad);
            const itemY = 160 + centerRadius * Math.sin(rad);

            const IconComponent = action.icon;
            const { disabled } = isActionDisabled(action, context);
            const isActive = activeIndex === idx;
            const hasChildren = !!action.children?.length;

            return (
              <div
                key={action.id}
                data-radial-label={action.id}
                className={`radial-menu-item-overlay${isActive ? ' is-hovered' : ''}${
                  hasChildren ? ' has-children' : ''
                }${disabled ? ' is-disabled' : ''}`}
                style={{ left: itemX, top: itemY }}
              >
                <div className="radial-menu-item-icon">
                  {disabled ? <Lock size={16} /> : <IconComponent size={18} />}
                </div>
                <div className="radial-menu-item-title">{action.label}</div>
                {/* 每个扇区都带键位：动作自己声明的 shortcut，没有就退回「按位置」的序号键 */}
                <span className="radial-menu-item-shortcut">{action.shortcut ?? String(idx + 1)}</span>
                {hasChildren && <span className="radial-menu-item-more">二级</span>}
              </div>
            );
          })}
        </div>

        <div
          className="radial-menu-center-hub"
          id="radial-menu-center-hub"
          onClick={handleCenterClick}
          title={parentAction ? '返回上一级' : isPinned ? '已固定 (点击切换)' : '点击固定'}
        >
          {isPinned && !parentAction && <span className="radial-menu-pin-badge">📌</span>}
          {parentAction ? (
            <>
              <ChevronLeft size={18} color="#c4b5fd" />
              <span className="radial-menu-center-title">返回</span>
            </>
          ) : (
            <>
              {/* 第一级是固定的（目录 / 解释卡 / 问题卡 / 视图切换 / 导航切换），
                  中心不再显示「当前作用域」，只提示呼出方式 */}
              <span className="radial-menu-center-title">快捷</span>
              <span className="radial-menu-center-sub">
                {isPinned ? '📌 固定' : 'Space'}
              </span>
            </>
          )}
        </div>

        {activeAction && (
          <div className="radial-menu-tooltip">
            {activeDisabledInfo?.disabled
              ? `⚠️ ${activeDisabledInfo.reason}`
              : activeAction.description || activeAction.label}
          </div>
        )}
      </div>
    </div>
  );
}

