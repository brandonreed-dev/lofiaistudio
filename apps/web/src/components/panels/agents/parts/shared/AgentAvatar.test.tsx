import { beforeEach, describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import type { Agent } from '@lofiaistudio/shared';
import { installMemoryStorage } from '@/stores/shared/testStorage';
import { clearStudioOrigin, setStudioOrigin } from '@/lib/studioOrigin';
import { AgentAvatar } from './AgentAvatar';

/**
 * The avatar is the most reused media surface in the app (card, list, drawer, tasks), so
 * it is the second place the render-time resolution is pinned: a stored `/api/files/...`
 * avatar must reach the Studio, while the initial fallback is untouched.
 */
const AGENT = {
  id: 'agent-1',
  name: 'JAYNE',
  avatar: 'J',
  avatarImageUrl: '/api/files/lofiaistudio/avatars/jayne.png',
  status: 'active',
  colorA: '#111111',
  colorB: '#222222',
} as Agent;

beforeEach(() => {
  installMemoryStorage();
  clearStudioOrigin();
});

describe('AgentAvatar', () => {
  it('resolves the avatar against the configured Studio', () => {
    setStudioOrigin('http://192.168.1.20:3001');

    const { container } = render(<AgentAvatar agent={AGENT} size={32} />);

    const image = container.querySelector('img') as HTMLImageElement;
    expect(image.getAttribute('src')).toBe('http://192.168.1.20:3001/api/files/lofiaistudio/avatars/jayne.png');
    expect(image.crossOrigin).toBe('anonymous');
  });

  it('keeps the stored path on the web/PWA', () => {
    const { container } = render(<AgentAvatar agent={AGENT} size={32} />);

    const image = container.querySelector('img') as HTMLImageElement;
    expect(image.getAttribute('src')).toBe('/api/files/lofiaistudio/avatars/jayne.png');
    expect(image.crossOrigin).toBeNull();
  });

  it('falls back to the initial when there is no image', () => {
    const { container } = render(<AgentAvatar agent={{ ...AGENT, avatarImageUrl: undefined }} size={32} />);

    expect(container.querySelector('img')).toBeNull();
    expect(container.textContent).toContain('J');
  });
});
