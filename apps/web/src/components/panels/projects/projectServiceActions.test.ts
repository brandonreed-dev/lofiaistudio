import { describe, expect, it } from 'vitest';
import type { ProjectNode, SupervisorSnapshot } from '@lofiaistudio/shared';
import { nodeActionAvailability, serviceStatus, supervisedServiceForNode } from './projectServiceActions';

/**
 * The node → process rules.
 *
 * The rule these pin is the one the conventions keep repeating: **no control that cannot act**. A node with
 * no service must offer nothing rather than three disabled buttons, and supervision being off must be said
 * rather than discovered by pressing Start and reading a 503.
 */
function node(overrides: Partial<ProjectNode> = {}): ProjectNode {
  return { id: 'n1', type: 'service', label: 'ComfyUI', x: 0, y: 0, config: {}, ...overrides };
}

function snapshot(state: 'running' | 'stopped', enabled = true): SupervisorSnapshot {
  return {
    enabled,
    services: [
      {
        service: 'comfyui',
        label: 'ComfyUI',
        kind: 'external',
        adapters: ['comfyui'],
        state,
        restarts: 0,
      },
    ] as SupervisorSnapshot['services'],
  };
}

describe('supervisedServiceForNode', () => {
  it('reads config.service, and refuses an id the service table does not know', () => {
    expect(supervisedServiceForNode(node({ config: { service: 'comfyui' } }))).toBe('comfyui');
    // A typo is not a service: the canvas must not try to start it.
    expect(supervisedServiceForNode(node({ config: { service: 'comfui' } }))).toBeNull();
    expect(supervisedServiceForNode(node())).toBeNull();
    expect(supervisedServiceForNode(undefined)).toBeNull();
  });
});

describe('nodeActionAvailability', () => {
  it('offers nothing for a node that names no service, and says how to change that', () => {
    const rules = nodeActionAvailability(node(), snapshot('running'));

    expect(rules.canControl).toBe(false);
    expect(rules.canStart).toBe(false);
    expect(rules.reason).toContain('config.service');
  });

  it('offers nothing when supervision is off, and names the flag', () => {
    const rules = nodeActionAvailability(node({ config: { service: 'comfyui' } }), snapshot('stopped', false));

    // The endpoints exist; the flag is what makes them answer 503, so the button is not drawn.
    expect(rules.canControl).toBe(false);
    expect(rules.reason).toContain('LOFIAISTUDIO_SUPERVISOR');
  });

  it('offers Start for a stopped process and Restart/Stop for a running one', () => {
    const serviceNode = node({ config: { service: 'comfyui' } });

    expect(nodeActionAvailability(serviceNode, snapshot('stopped'))).toMatchObject({
      canStart: true,
      canStop: false,
      canRestart: false,
      reason: null,
    });
    expect(nodeActionAvailability(serviceNode, snapshot('running'))).toMatchObject({
      canStart: false,
      canStop: true,
      canRestart: true,
      reason: null,
    });
  });
});

describe('serviceStatus', () => {
  it('finds the row for a service, and nothing for a null one', () => {
    expect(serviceStatus(snapshot('running'), 'comfyui')?.state).toBe('running');
    expect(serviceStatus(snapshot('running'), null)).toBeUndefined();
    expect(serviceStatus(undefined, 'comfyui')).toBeUndefined();
  });
});
