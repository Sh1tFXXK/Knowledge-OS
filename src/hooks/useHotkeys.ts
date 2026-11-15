import { useEffect, useRef, useState, useCallback } from 'react';
import type { HotkeyAction, HotkeyExecutionContext } from '../knowledge/hotkeys';

export interface UseHotkeysOptions {
  actions: HotkeyAction[];
  context: HotkeyExecutionContext;
  onExecuteAction: (action: HotkeyAction) => void;
  holdThresholdMs?: number;
}

export interface UseHotkeysResult {
  isOpen: boolean;
  isPinned: boolean;
  position: { x: number; y: number };
  openMenu: (x?: number, y?: number, pinned?: boolean) => void;
  closeMenu: () => void;
  togglePin: () => void;
}

/** Check if the target or active element is currently inside an editable element or input */
export function isEditableElement(el: EventTarget | null): boolean {
  if (!el || !(el instanceof HTMLElement)) return false;
  const tagName = el.tagName.toLowerCase();
  if (tagName === 'input' || tagName === 'textarea' || tagName === 'select') {
    return true;
  }
  if (el.isContentEditable) {
    return true;
  }
  return false;
}

export function useHotkeys({
  actions,
  context,
  onExecuteAction,
  holdThresholdMs = 220,
}: UseHotkeysOptions): UseHotkeysResult {
  const [isOpen, setIsOpen] = useState(false);
  const [isPinned, setIsPinned] = useState(false);
  const [position, setPosition] = useState({ x: window.innerWidth / 2, y: window.innerHeight / 2 });

  const spaceDownTimeRef = useRef<number | null>(null);
  const spaceTimerRef = useRef<number | null>(null);
  const mousePosRef = useRef({ x: window.innerWidth / 2, y: window.innerHeight / 2 });
  const isHeldTriggeredRef = useRef(false);

  // Keep mouse position up to date
  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      mousePosRef.current = { x: e.clientX, y: e.clientY };
    };
    window.addEventListener('mousemove', handleMouseMove, { passive: true });
    return () => window.removeEventListener('mousemove', handleMouseMove);
  }, []);

  const openMenu = useCallback((x?: number, y?: number, pinned: boolean = false) => {
    const posX = x ?? mousePosRef.current.x;
    const posY = y ?? mousePosRef.current.y;
    // Keep away from screen edges so circular radial menu (radius ~150px) is visible
    const safeX = Math.min(Math.max(160, posX), window.innerWidth - 160);
    const safeY = Math.min(Math.max(160, posY), window.innerHeight - 160);
    setPosition({ x: safeX, y: safeY });
    setIsOpen(true);
    setIsPinned(pinned);
  }, []);

  const closeMenu = useCallback(() => {
    setIsOpen(false);
    setIsPinned(false);
    isHeldTriggeredRef.current = false;
    if (spaceTimerRef.current) {
      clearTimeout(spaceTimerRef.current);
      spaceTimerRef.current = null;
    }
  }, []);

  const togglePin = useCallback(() => {
    setIsPinned((prev) => !prev);
  }, []);

  // Keyboard shortcut listener (Space hold/tap and direct shortcuts)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing) return;
      if (isEditableElement(e.target)) return;

      // Close on Escape
      if (e.key === 'Escape') {
        if (isOpen) {
          e.preventDefault();
          closeMenu();
        }
        return;
      }

      // Space key handling for Hold / Tap radial menu
      if (e.code === 'Space') {
        if (e.repeat) return;
        e.preventDefault();
        spaceDownTimeRef.current = Date.now();
        isHeldTriggeredRef.current = false;

        // Start timer for Hold trigger
        if (spaceTimerRef.current) clearTimeout(spaceTimerRef.current);
        spaceTimerRef.current = window.setTimeout(() => {
          isHeldTriggeredRef.current = true;
          openMenu(undefined, undefined, false);
        }, holdThresholdMs);

        return;
      }

      // Direct shortcuts dispatched when radial menu is NOT open (or handled globally)
      if (!isOpen && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const pressedKey = e.key.toUpperCase();
        const matched = actions.find((act) => act.shortcut?.toUpperCase() === pressedKey);
        if (matched) {
          e.preventDefault();
          onExecuteAction(matched);
        }
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        if (isEditableElement(e.target)) return;
        e.preventDefault();

        if (spaceTimerRef.current) {
          clearTimeout(spaceTimerRef.current);
          spaceTimerRef.current = null;
        }

        const downTime = spaceDownTimeRef.current;
        spaceDownTimeRef.current = null;
        if (!downTime) return;

        const held = Date.now() - downTime >= holdThresholdMs;

        if (isOpen) {
          // 固定态下轻点 = 收起；长按（已由定时器打开）保持临时态
          if (!held && isPinned) closeMenu();
          return;
        }

        // 菜单没开着就一定要开：长按被主线程卡住、定时器还没来得及触发就被 keyup
        // 清掉时（大视图首次渲染期间实测会发生），这里必须补开，否则按键被静默吞掉。
        openMenu(undefined, undefined, !held);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      if (spaceTimerRef.current) clearTimeout(spaceTimerRef.current);
    };
  }, [actions, closeMenu, holdThresholdMs, isPinned, isOpen, onExecuteAction, openMenu]);

  return {
    isOpen,
    isPinned,
    position,
    openMenu,
    closeMenu,
    togglePin,
  };
}
