import { useState, useRef, useCallback, useEffect, useMemo } from "react";
import type React from "react";

const LONG_PRESS_MS = 400;
const MOVE_CANCEL_PX = 9;
const CLICK_SUPPRESS_WINDOW_MS = 650;

const INTERACTIVE_SELECTOR =
  "button, a, input, select, textarea, [data-no-long-press='true']";

export interface UseLongPressMultiSelectOptions {
  /** Currently visible/ordered item IDs (used for Select All & desktop Shift+Click ranges). */
  orderedIds: string[];
  /** Controlled selected IDs (optional). */
  selectedIds?: string[];
  /** Controlled selection change callback (optional). */
  onSelectedIdsChange?: (next: string[]) => void;
  /** Controlled selection mode flag (optional). */
  isSelectionMode?: boolean;
  /** Controlled selection mode change callback (optional). */
  onSelectionModeChange?: (active: boolean) => void;
  /** Disable Escape key clearing selection (e.g., while a sub-modal is open). */
  disableEscape?: boolean;
  /** Disable gesture entirely (e.g., read-only role). */
  disabled?: boolean;
  /** Optional hold duration override in ms. */
  holdMs?: number;
}

export interface LongPressHandlers {
  onPointerDown: (e: React.PointerEvent<HTMLElement>) => void;
  onPointerMove: (e: React.PointerEvent<HTMLElement>) => void;
  onPointerUp: () => void;
  onPointerCancel: () => void;
  onPointerLeave: () => void;
  onContextMenu: (e: React.MouseEvent<HTMLElement>) => void;
}

function triggerHaptic() {
  try {
    if (
      typeof navigator !== "undefined" &&
      typeof navigator.vibrate === "function"
    ) {
      navigator.vibrate(15);
    }
  } catch {
    // Ignore vibration permission/support errors
  }
}

export function useLongPressMultiSelect({
  orderedIds,
  selectedIds: controlledSelectedIds,
  onSelectedIdsChange,
  isSelectionMode: controlledMode,
  onSelectionModeChange,
  disableEscape = false,
  disabled = false,
  holdMs = LONG_PRESS_MS,
}: UseLongPressMultiSelectOptions) {
  const [internalSelectedIds, setInternalSelectedIds] = useState<string[]>([]);
  const [internalMode, setInternalMode] = useState(false);

  const selectedIds = controlledSelectedIds ?? internalSelectedIds;
  const isSelectionMode = controlledMode ?? internalMode;

  const setSelectedIds = useCallback(
    (updater: string[] | ((prev: string[]) => string[])) => {
      if (onSelectedIdsChange) {
        const next =
          typeof updater === "function" ? updater(selectedIds) : updater;
        onSelectedIdsChange(next);
      } else {
        setInternalSelectedIds(updater);
      }
    },
    [onSelectedIdsChange, selectedIds],
  );

  const setSelectionMode = useCallback(
    (next: boolean) => {
      if (onSelectionModeChange) {
        onSelectionModeChange(next);
      } else {
        setInternalMode(next);
      }
    },
    [onSelectionModeChange],
  );

  const timerRef = useRef<number | null>(null);
  const startPosRef = useRef<{ x: number; y: number } | null>(null);
  const lastTouchRef = useRef(false);
  const suppressClickUntilRef = useRef(0);
  const lastInteractedIdRef = useRef<string | null>(null);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const visibleSelectedCount = useMemo(
    () => orderedIds.filter((id) => selectedSet.has(id)).length,
    [orderedIds, selectedSet],
  );
  const allVisibleSelected =
    orderedIds.length > 0 && visibleSelectedCount === orderedIds.length;
  const someVisibleSelected =
    visibleSelectedCount > 0 && visibleSelectedCount < orderedIds.length;

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    startPosRef.current = null;
  }, []);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  const enterSelectionWith = useCallback(
    (id: string) => {
      triggerHaptic();
      suppressClickUntilRef.current = Date.now() + CLICK_SUPPRESS_WINDOW_MS;
      setSelectionMode(true);
      lastInteractedIdRef.current = id;
      setSelectedIds((prev) => (prev.includes(id) ? prev : [...prev, id]));
    },
    [setSelectedIds, setSelectionMode],
  );

  const toggleItem = useCallback(
    (id: string, opts?: { shiftKey?: boolean; keepModeWhenEmpty?: boolean }) => {
      if (disabled) return;
      const useRange =
        Boolean(opts?.shiftKey) &&
        lastInteractedIdRef.current !== null &&
        orderedIds.includes(lastInteractedIdRef.current) &&
        orderedIds.includes(id);

      if (useRange) {
        const anchor = lastInteractedIdRef.current!;
        const startIdx = orderedIds.indexOf(anchor);
        const endIdx = orderedIds.indexOf(id);
        const [from, to] =
          startIdx <= endIdx ? [startIdx, endIdx] : [endIdx, startIdx];
        const rangeIds = orderedIds.slice(from, to + 1);
        setSelectionMode(true);
        setSelectedIds((prev) => {
          const next = new Set(prev);
          rangeIds.forEach((rid) => next.add(rid));
          return Array.from(next);
        });
        lastInteractedIdRef.current = id;
        return;
      }

      lastInteractedIdRef.current = id;
      const exists = selectedSet.has(id);
      const next = exists
        ? selectedIds.filter((x) => x !== id)
        : [...selectedIds, id];
      setSelectedIds(next);
      if (next.length > 0) {
        setSelectionMode(true);
      } else if (!opts?.keepModeWhenEmpty) {
        setSelectionMode(false);
      }
    },
    [
      disabled,
      orderedIds,
      selectedIds,
      selectedSet,
      setSelectedIds,
      setSelectionMode,
    ],
  );

  const toggleSelectAll = useCallback(() => {
    if (disabled || orderedIds.length === 0) return;
    if (allVisibleSelected) {
      const visibleSet = new Set(orderedIds);
      setSelectedIds((prev) => prev.filter((id) => !visibleSet.has(id)));
    } else {
      setSelectionMode(true);
      setSelectedIds((prev) => {
        const merged = new Set(prev);
        orderedIds.forEach((id) => merged.add(id));
        return Array.from(merged);
      });
    }
  }, [
    allVisibleSelected,
    disabled,
    orderedIds,
    setSelectedIds,
    setSelectionMode,
  ]);

  const clearSelection = useCallback(() => {
    setSelectedIds([]);
  }, [setSelectedIds]);

  const exitSelection = useCallback(() => {
    clearTimer();
    setSelectedIds([]);
    setSelectionMode(false);
    lastInteractedIdRef.current = null;
  }, [clearTimer, setSelectedIds, setSelectionMode]);

  useEffect(() => {
    if (!isSelectionMode || disableEscape) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      exitSelection();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [disableEscape, exitSelection, isSelectionMode]);

  const consumeSuppressedClick = useCallback((): boolean => {
    if (Date.now() <= suppressClickUntilRef.current) {
      suppressClickUntilRef.current = 0;
      return true;
    }
    return false;
  }, []);

  /**
   * Call inside a card's onClick handler.
   * Returns `true` if the click was handled by selection mode / long-press suppression
   * and the normal card action should NOT run.
   */
  const interceptCardClick = useCallback(
    (id: string, e?: React.MouseEvent<HTMLElement>): boolean => {
      if (consumeSuppressedClick()) {
        e?.preventDefault();
        e?.stopPropagation();
        return true;
      }
      if (isSelectionMode) {
        e?.preventDefault();
        e?.stopPropagation();
        toggleItem(id, { shiftKey: e?.shiftKey });
        return true;
      }
      return false;
    },
    [consumeSuppressedClick, isSelectionMode, toggleItem],
  );

  const getPressHandlers = useCallback(
    (id: string): LongPressHandlers => ({
      onPointerDown: (e) => {
        if (disabled) return;
        lastTouchRef.current = e.pointerType === "touch";
        // Ignore non-primary mouse buttons
        if (e.pointerType === "mouse" && e.button !== 0) return;
        // Ignore presses starting on inner buttons, links, inputs, etc.
        const target = e.target as HTMLElement | null;
        if (target && target !== e.currentTarget) {
          const interactive = target.closest(INTERACTIVE_SELECTOR);
          if (interactive && interactive !== e.currentTarget) {
            return;
          }
        }
        clearTimer();
        startPosRef.current = { x: e.clientX, y: e.clientY };
        timerRef.current = window.setTimeout(() => {
          timerRef.current = null;
          startPosRef.current = null;
          enterSelectionWith(id);
        }, holdMs);
      },
      onPointerMove: (e) => {
        if (!startPosRef.current || timerRef.current === null) return;
        const dx = e.clientX - startPosRef.current.x;
        const dy = e.clientY - startPosRef.current.y;
        if (Math.hypot(dx, dy) > MOVE_CANCEL_PX) {
          clearTimer();
        }
      },
      onPointerUp: () => {
        clearTimer();
      },
      onPointerCancel: () => {
        clearTimer();
      },
      onPointerLeave: () => {
        clearTimer();
      },
      onContextMenu: (e) => {
        // Suppress mobile native long-press menu when holding cards to select
        if (
          lastTouchRef.current ||
          Date.now() <= suppressClickUntilRef.current
        ) {
          e.preventDefault();
        }
      },
    }),
    [clearTimer, disabled, enterSelectionWith, holdMs],
  );

  return {
    selectedIds,
    selectedSet,
    selectedCount: selectedIds.length,
    visibleSelectedCount,
    isSelectionMode,
    allVisibleSelected,
    someVisibleSelected,
    setSelectionMode,
    setSelectedIds,
    toggleItem,
    toggleSelectAll,
    clearSelection,
    exitSelection,
    interceptCardClick,
    consumeSuppressedClick,
    getPressHandlers,
  };
}
