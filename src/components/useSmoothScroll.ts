import { useCallback, useEffect, useRef, type RefObject } from 'react';

function isLandscapeRotated(): boolean {
  if (typeof document === 'undefined') return false;
  return document.body.dataset.landscapeRotated === 'true';
}

/**
 * Smooth pointer/touch drag + wheel scrolling for horizontal sliders.
 * Works across desktop mouse drag, mobile touch, and CSS 90deg-rotated landscape view
 * without swallowing normal button clicks (< 6px movement).
 */
export function useHorizontalDragScroll(ref: RefObject<HTMLDivElement | null>): {
  onPointerDown: (e: React.PointerEvent<HTMLDivElement>) => void;
  onClickCapture: (e: React.MouseEvent<HTMLDivElement>) => void;
} {
  const dragStateRef = useRef<{
    active: boolean;
    pointerId: number;
    startClientX: number;
    startClientY: number;
    startScrollLeft: number;
    moved: boolean;
  }>({
    active: false,
    pointerId: -1,
    startClientX: 0,
    startClientY: 0,
    startScrollLeft: 0,
    moved: false,
  });

  const suppressNextClickRef = useRef(false);

  useEffect(() => {
    const handlePointerMove = (e: PointerEvent) => {
      const st = dragStateRef.current;
      const el = ref.current;
      if (!st.active || !el || e.pointerId !== st.pointerId) return;

      const rawDx = e.clientX - st.startClientX;
      const rawDy = e.clientY - st.startClientY;
      // In CSS rotate(90deg) landscape fallback, visual +X aligns with screen +Y
      const visualDx = isLandscapeRotated() ? rawDy : rawDx;

      if (!st.moved && Math.abs(visualDx) < 6) return;
      st.moved = true;
      el.scrollLeft = st.startScrollLeft - visualDx;
    };

    const handlePointerEnd = (e: PointerEvent) => {
      const st = dragStateRef.current;
      if (!st.active || e.pointerId !== st.pointerId) return;
      if (st.moved) {
        suppressNextClickRef.current = true;
        window.setTimeout(() => {
          suppressNextClickRef.current = false;
        }, 80);
      }
      st.active = false;
      st.moved = false;
    };

    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    window.addEventListener('pointerup', handlePointerEnd, { passive: true });
    window.addEventListener('pointercancel', handlePointerEnd, { passive: true });
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerEnd);
      window.removeEventListener('pointercancel', handlePointerEnd);
    };
  }, [ref]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (el.scrollWidth <= el.clientWidth) return;
      const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      if (delta !== 0) {
        el.scrollLeft += delta;
        e.preventDefault();
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [ref]);

  const onPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const el = ref.current;
      if (!el) return;
      // Left mouse button or touch/pen
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      dragStateRef.current = {
        active: true,
        pointerId: e.pointerId,
        startClientX: e.clientX,
        startClientY: e.clientY,
        startScrollLeft: el.scrollLeft,
        moved: false,
      };
    },
    [ref],
  );

  const onClickCapture = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    if (suppressNextClickRef.current) {
      e.preventDefault();
      e.stopPropagation();
      suppressNextClickRef.current = false;
    }
  }, []);

  return { onPointerDown, onClickCapture };
}

/**
 * Ensures smooth bidirectional vertical scrolling on touch/pointer devices,
 * including inside CSS 90deg-rotated landscape containers where native touch axes swap.
 */
export function useVerticalDragScroll(ref: RefObject<HTMLDivElement | null>): {
  onPointerDown: (e: React.PointerEvent<HTMLDivElement>) => void;
  onClickCapture: (e: React.MouseEvent<HTMLDivElement>) => void;
} {
  const dragStateRef = useRef<{
    active: boolean;
    pointerId: number;
    startClientX: number;
    startClientY: number;
    startScrollTop: number;
    moved: boolean;
  }>({
    active: false,
    pointerId: -1,
    startClientX: 0,
    startClientY: 0,
    startScrollTop: 0,
    moved: false,
  });
  const suppressNextClickRef = useRef(false);

  useEffect(() => {
    const handlePointerMove = (e: PointerEvent) => {
      const st = dragStateRef.current;
      const el = ref.current;
      if (!st.active || !el || e.pointerId !== st.pointerId) return;

      const rawDx = e.clientX - st.startClientX;
      const rawDy = e.clientY - st.startClientY;
      // In CSS rotate(90deg), visual +Y aligns with screen -X
      const visualDy = isLandscapeRotated() ? -rawDx : rawDy;

      if (!st.moved && Math.abs(visualDy) < 7) return;
      st.moved = true;
      el.scrollTop = st.startScrollTop - visualDy;
    };

    const handlePointerEnd = (e: PointerEvent) => {
      const st = dragStateRef.current;
      if (!st.active || e.pointerId !== st.pointerId) return;
      if (st.moved) {
        suppressNextClickRef.current = true;
        window.setTimeout(() => {
          suppressNextClickRef.current = false;
        }, 80);
      }
      st.active = false;
      st.moved = false;
    };

    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    window.addEventListener('pointerup', handlePointerEnd, { passive: true });
    window.addEventListener('pointercancel', handlePointerEnd, { passive: true });
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerEnd);
      window.removeEventListener('pointercancel', handlePointerEnd);
    };
  }, [ref]);

  const onPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      // Only activate JS vertical drag fallback for CSS-rotated landscape or direct mouse drag outside inputs
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) {
        return;
      }
      const rotated = isLandscapeRotated();
      // Native touch pan-y is optimal in upright orientation; only take over in rotated mode or touch-free drag
      if (!rotated && e.pointerType === 'touch') return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;

      const el = ref.current;
      if (!el) return;
      dragStateRef.current = {
        active: true,
        pointerId: e.pointerId,
        startClientX: e.clientX,
        startClientY: e.clientY,
        startScrollTop: el.scrollTop,
        moved: false,
      };
    },
    [ref],
  );

  const onClickCapture = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    if (suppressNextClickRef.current) {
      e.preventDefault();
      e.stopPropagation();
      suppressNextClickRef.current = false;
    }
  }, []);

  return { onPointerDown, onClickCapture };
}
