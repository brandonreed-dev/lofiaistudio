import { describe, expect, it } from 'vitest';
import { LOFIAISTUDIO_PROJECT_ID, LOFIAISTUDIO_PROJECT_NAME } from '@lofiaistudio/shared';
import { createLoFiAIStudioProject } from './lofiaistudio-project.js';

/**
 * The reference project — the graph a fresh install opens.
 *
 * It is a **document** (a canvas the user reads to learn how the app is shaped), so what matters is
 * that it stays renderable and correctly attributed:
 *
 * - the id is the **shared** constant, not a local literal: the scope rules, the built-in
 *   reconciliation and the Code panel's repository workspace all name it, and a second copy is how
 *   two of them start to disagree;
 * - `builtIn` is set, which is what makes `ensureBuiltInProjects` add-only rather than overwriting;
 * - every edge points at a node that exists — a dangling edge renders as nothing and a reader
 *   cannot tell it from a missing box.
 */
const NOW = '2026-11-06T12:00:00.000Z';

describe('createLoFiAIStudioProject', () => {
  it('uses the shared id and name, and marks itself built-in', () => {
    const project = createLoFiAIStudioProject(NOW);

    expect(project.id).toBe(LOFIAISTUDIO_PROJECT_ID);
    expect(project.name).toBe(LOFIAISTUDIO_PROJECT_NAME);
    expect(project.builtIn).toBe(true);
    expect(project.status).toBe('active');
  });

  it('stamps the timestamp it is given on both sides', () => {
    // The seed passes the row's own clock, so the project cannot claim to be newer than the store.
    const project = createLoFiAIStudioProject(NOW);

    expect(project.createdAt).toBe(NOW);
    expect(project.updatedAt).toBe(NOW);
  });

  it('gives every node a unique id, a type and a position the canvas can draw', () => {
    const project = createLoFiAIStudioProject(NOW);
    const ids = project.nodes.map((node) => node.id);

    expect(ids.length).toBeGreaterThan(5);
    expect(new Set(ids).size).toBe(ids.length);
    for (const node of project.nodes) {
      // The type is what the canvas looks up in its catalogue; this module does not own that
      // list, so the assertion is that the field is present and non-empty.
      expect(node.type, node.id).toBeTruthy();
      expect(node.label, node.id).toBeTruthy();
      expect(Number.isFinite(node.x) && Number.isFinite(node.y), node.id).toBe(true);
    }
  });

  it('draws only edges whose ends exist', () => {
    // A dangling edge is invisible on the canvas, so this is the invariant that keeps the
    // document readable as the graph is edited.
    const project = createLoFiAIStudioProject(NOW);
    const ids = new Set(project.nodes.map((node) => node.id));

    expect(project.edges.length).toBeGreaterThan(0);
    for (const edge of project.edges) {
      expect(ids.has(edge.from), `${edge.id} → ${edge.from}`).toBe(true);
      expect(ids.has(edge.to), `${edge.id} → ${edge.to}`).toBe(true);
    }
  });

  it('models both environments, so the environment filter has something to show', () => {
    const project = createLoFiAIStudioProject(NOW);
    const types = project.nodes.map((node) => node.type);

    expect(types).toContain('environment.dev');
    expect(types).toContain('environment.prod');
  });

  it('builds a fresh copy each call, so a caller cannot mutate the module', () => {
    const first = createLoFiAIStudioProject(NOW);
    first.nodes.pop();

    expect(createLoFiAIStudioProject(NOW).nodes.length).toBeGreaterThan(first.nodes.length);
  });
});
