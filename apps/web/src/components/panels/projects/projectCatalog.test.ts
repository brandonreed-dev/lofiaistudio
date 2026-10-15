import { describe, expect, it } from 'vitest';
import type { ProjectNodeType } from '@lofiaistudio/shared';
import {
  PROJECT_NODE_CATEGORY_META,
  PROJECT_NODE_CATEGORY_ORDER,
  PROJECT_NODE_ENVIRONMENT_META,
  PROJECT_NODE_TYPE_META,
  PROJECT_PALETTE_ENTRIES,
  REFERENCE_PROJECT_ID,
  environmentFromNodeType,
  filterProjectPaletteEntries,
  groupProjectPaletteEntries,
  isProjectNodeType,
  projectNodeCategory,
  projectNodeColor,
  projectNodeTypeLabel,
} from './projectCatalog';

const ALL_TYPES = Object.keys(PROJECT_NODE_TYPE_META) as ProjectNodeType[];

describe('projectCatalog', () => {
  it('gives every node type a category that exists in the category table', () => {
    for (const type of ALL_TYPES) {
      expect(PROJECT_NODE_CATEGORY_ORDER).toContain(PROJECT_NODE_TYPE_META[type].category);
      expect(PROJECT_NODE_TYPE_META[type].label).not.toBe('');
    }
  });

  it('orders every category in the category table', () => {
    expect([...PROJECT_NODE_CATEGORY_ORDER].sort()).toEqual(Object.keys(PROJECT_NODE_CATEGORY_META).sort());
  });

  it('derives the palette from the type table rather than a second list', () => {
    expect(PROJECT_PALETTE_ENTRIES.map((entry) => entry.type)).toEqual(ALL_TYPES);
    for (const entry of PROJECT_PALETTE_ENTRIES) {
      expect(entry.label).toBe(PROJECT_NODE_TYPE_META[entry.type].label);
      expect(entry.category).toBe(PROJECT_NODE_TYPE_META[entry.type].category);
    }
  });

  it('falls back for unknown types instead of throwing', () => {
    expect(projectNodeCategory('mystery.node')).toBe('resource');
    expect(projectNodeTypeLabel('mystery.node')).toBe('mystery.node');
    expect(projectNodeColor('mystery.node')).toBe(PROJECT_NODE_CATEGORY_META.resource.color);
    expect(isProjectNodeType('mystery.node')).toBe(false);
    expect(isProjectNodeType('service')).toBe(true);
  });

  it('resolves a node type colour through its category', () => {
    expect(projectNodeColor('environment.dev')).toBe(PROJECT_NODE_CATEGORY_META.environment.color);
    expect(projectNodeColor('endpoint')).toBe(PROJECT_NODE_CATEGORY_META.network.color);
  });

  describe('environmentFromNodeType', () => {
    it('reads the suffix of an environment type', () => {
      expect(environmentFromNodeType('environment.dev')).toBe('dev');
      expect(environmentFromNodeType('environment.staging')).toBe('staging');
      expect(environmentFromNodeType('environment.prod')).toBe('prod');
    });

    it('returns null for non-environment types and unknown suffixes', () => {
      expect(environmentFromNodeType('service')).toBeNull();
      expect(environmentFromNodeType('environment.qa')).toBeNull();
    });

    it('has a badge for each environment it can return', () => {
      expect(Object.keys(PROJECT_NODE_ENVIRONMENT_META).sort()).toEqual(['dev', 'prod', 'staging']);
    });
  });

  describe('filterProjectPaletteEntries', () => {
    it('matches on label or type, case-insensitively', () => {
      expect(filterProjectPaletteEntries(PROJECT_PALETTE_ENTRIES, 'vector').map((e) => e.type)).toEqual([
        'vector.store',
      ]);
      expect(filterProjectPaletteEntries(PROJECT_PALETTE_ENTRIES, 'ENDPOINT').map((e) => e.type)).toEqual(['endpoint']);
      expect(filterProjectPaletteEntries(PROJECT_PALETTE_ENTRIES, 'container.').map((e) => e.type)).toEqual([
        'container.data',
        'container.compute',
      ]);
    });

    it('returns everything for a blank query', () => {
      expect(filterProjectPaletteEntries(PROJECT_PALETTE_ENTRIES, '   ')).toHaveLength(ALL_TYPES.length);
    });
  });

  describe('groupProjectPaletteEntries', () => {
    it('groups in category order and drops empty sections', () => {
      const groups = groupProjectPaletteEntries(PROJECT_PALETTE_ENTRIES);
      expect(groups.map((group) => group.category)).toEqual(PROJECT_NODE_CATEGORY_ORDER);
      for (const group of groups) {
        expect(group.items.length).toBeGreaterThan(0);
        expect(group.color).toBe(PROJECT_NODE_CATEGORY_META[group.category].color);
      }
    });

    it('drops a category whose entries were all filtered out', () => {
      const groups = groupProjectPaletteEntries(
        PROJECT_PALETTE_ENTRIES.filter((entry) => entry.category === 'network'),
      );
      expect(groups.map((group) => group.category)).toEqual(['network']);
    });
  });

  it('names the reference project once', () => {
    expect(REFERENCE_PROJECT_ID).toBe('project-lofiaistudio');
  });
});
