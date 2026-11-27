import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { useWheelScroll } from './useWheelScroll';

function Strip({ axis }: { axis: 'x' | 'y' }) {
  const ref = useWheelScroll<HTMLDivElement>(axis);
  return (
    <div ref={ref} data-testid={`strip-${axis}`} style={{ overflow: axis === 'x' ? 'auto' : 'auto' }}>
      <div style={{ width: 500, height: 500 }} />
    </div>
  );
}

describe('useWheelScroll', () => {
  it('converts a vertical wheel into horizontal movement when the strip overflows', () => {
    render(<Strip axis="x" />);
    const strip = screen.getByTestId('strip-x');
    Object.defineProperty(strip, 'scrollWidth', { configurable: true, value: 500 });
    Object.defineProperty(strip, 'clientWidth', { configurable: true, value: 100 });
    strip.scrollLeft = 0;

    const event = new WheelEvent('wheel', { deltaY: 60, bubbles: true, cancelable: true });
    strip.dispatchEvent(event);

    expect(strip.scrollLeft).toBe(60);
    expect(event.defaultPrevented).toBe(true);
  });

  it('leaves a wheel alone when the strip does not overflow', () => {
    render(<Strip axis="x" />);
    const strip = screen.getByTestId('strip-x');
    Object.defineProperty(strip, 'scrollWidth', { configurable: true, value: 100 });
    Object.defineProperty(strip, 'clientWidth', { configurable: true, value: 100 });

    const event = new WheelEvent('wheel', { deltaY: 60, bubbles: true, cancelable: true });
    strip.dispatchEvent(event);

    expect(event.defaultPrevented).toBe(false);
  });

  it('scrolls a vertical panel and ignores a pinch gesture', () => {
    render(<Strip axis="y" />);
    const strip = screen.getByTestId('strip-y');
    Object.defineProperty(strip, 'scrollHeight', { configurable: true, value: 500 });
    Object.defineProperty(strip, 'clientHeight', { configurable: true, value: 100 });
    strip.scrollTop = 0;

    const scroll = new WheelEvent('wheel', { deltaY: 40, bubbles: true, cancelable: true });
    strip.dispatchEvent(scroll);
    expect(strip.scrollTop).toBe(40);

    const pinch = new WheelEvent('wheel', { deltaY: 40, ctrlKey: true, bubbles: true, cancelable: true });
    strip.dispatchEvent(pinch);
    expect(pinch.defaultPrevented).toBe(false);
  });

  it('does not throw when the ref is not attached', () => {
    expect(() => fireEvent.scroll(document.body)).not.toThrow();
  });
});
