import { render } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import { Avatar } from './avatar';
import { axeViolations, describeViolations } from '@/test/axe';

describe('Avatar', () => {
  it('renders an image when imageUrl is provided', () => {
    const { container } = render(<Avatar imageUrl="https://example.com/avatar.png" />);
    const img = container.querySelector('img');
    expect(img).not.toBeNull();
    expect(img?.getAttribute('src')).toBe('https://example.com/avatar.png');
  });

  it('renders a label when no imageUrl is provided', () => {
    const { container } = render(<Avatar label="JD" />);
    expect(container.textContent).toBe('JD');
    expect(container.querySelector('img')).toBeNull();
  });

  it('applies gradient background when colorA and colorB are provided', () => {
    const { container } = render(<Avatar colorA="#ff0000" colorB="#00ff00" label="AB" />);
    const div = container.firstChild as HTMLElement;
    expect(div.style.background).toBe('linear-gradient(135deg, rgb(255, 0, 0), rgb(0, 255, 0))');
  });

  it('applies solid background when backgroundColor is provided', () => {
    const { container } = render(<Avatar backgroundColor="#123456" label="X" />);
    const div = container.firstChild as HTMLElement;
    expect(div.style.background).toBe('rgb(18, 52, 86)');
  });

  it('applies the correct size', () => {
    const { container } = render(<Avatar size={48} label="X" />);
    const div = container.firstChild as HTMLElement;
    expect(div.style.width).toBe('48px');
    expect(div.style.height).toBe('48px');
  });

  it('applies border radius', () => {
    const { container } = render(<Avatar borderRadius="8px" size={32} label="X" />);
    const div = container.firstChild as HTMLElement;
    expect(div.style.borderRadius).toBe('8px');
  });

  it('renders with title attribute', () => {
    const { container } = render(<Avatar title="User Avatar" label="U" />);
    const div = container.firstChild as HTMLElement;
    expect(div.getAttribute('title')).toBe('User Avatar');
  });

  it('has no accessibility violations', async () => {
    render(<Avatar label="JD" />);

    expect(describeViolations(await axeViolations(document.body))).toBe('');
  });
});
