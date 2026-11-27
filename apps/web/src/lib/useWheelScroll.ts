import { useEffect, useRef } from 'react';

/**
 * Map a vertical mouse wheel onto a horizontal strip (or guarantee a vertical panel scrolls).
 *
 * Native wheel handling is unreliable when a scroll container sits inside a grid/flex page: the
 * wheel is delivered to the nearest scrollable ancestor, which is often the page rather than the
 * strip under the pointer. The Code panel hit both halves of that — the file tabs would not move
 * sideways and the explorer body would not move at all. The listener is attached natively with
 * `passive: false` so `preventDefault` is allowed; React's synthetic `onWheel` is passive at the
 * root in React 18.
 */
export function useWheelScroll<T extends HTMLElement>(axis: 'x' | 'y') {
  const ref = useRef<T>(null);

  useEffect(() => {
    const element = ref.current;
    if (!element) return;

    const onWheel = (event: WheelEvent) => {
      // A pinch gesture is a browser zoom; never hijack it.
      if (event.ctrlKey) return;

      if (axis === 'x') {
        // A trackpad's horizontal gesture already works; only convert a vertical wheel.
        if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
        if (element.scrollWidth <= element.clientWidth) return;
        const before = element.scrollLeft;
        element.scrollLeft += event.deltaY;
        if (element.scrollLeft !== before) event.preventDefault();
        return;
      }

      if (element.scrollHeight <= element.clientHeight) return;
      const before = element.scrollTop;
      element.scrollTop += event.deltaY;
      if (element.scrollTop !== before) event.preventDefault();
    };

    element.addEventListener('wheel', onWheel, { passive: false });
    return () => element.removeEventListener('wheel', onWheel);
  }, [axis]);

  return ref;
}
