import rawEntries from './navigationMapV2.json' with { type: 'json' };
import type { MenuItem } from '../types/menu';

export interface NavigationV2Entry {
  code: string;
  oldTitle: string;
  oldId: string;
  oldPath: string;
  isGroup: boolean;
  v2Group: string;
  v2Section: string;
}

export const NAVIGATION_V2_BUSINESS_GROUPS = [
  'Hôm nay',
  'Kinh doanh',
  'Tiền và sổ',
  'Thuế và hóa đơn',
  'Kho và tài sản',
  'Nhân sự',
  'Cộng tác',
  'Hệ thống',
] as const;

export const NAVIGATION_V2_EMPLOYEE_GROUP = 'Của tôi' as const;

export const NAVIGATION_V2_ENTRIES: NavigationV2Entry[] = rawEntries as NavigationV2Entry[];

const byPath = new Map<string, NavigationV2Entry[]>();
for (const entry of NAVIGATION_V2_ENTRIES) {
  if (!entry.oldPath) continue;
  const list = byPath.get(entry.oldPath) || [];
  list.push(entry);
  byPath.set(entry.oldPath, list);
}

/**
 * Returns V2 search metadata (old title, M-code, old id, V2 group & section) for a route path.
 * Never creates or unlocks routes outside the caller's permission-filtered menu items.
 */
export function getNavigationV2EntriesForPath(path: string): NavigationV2Entry[] {
  const clean = String(path || '').split('?')[0].split('#')[0];
  return byPath.get(clean) || byPath.get(path) || [];
}

export function getNavigationV2AliasesForPath(path: string): string[] {
  const matches = getNavigationV2EntriesForPath(path);
  const terms: string[] = [];
  for (const m of matches) {
    terms.push(m.code, m.oldId, m.oldTitle, m.v2Group, m.v2Section);
  }
  return terms.filter(Boolean);
}

export function getNavigationV2Breadcrumb(path: string): string {
  const first = getNavigationV2EntriesForPath(path).find((e) => !e.isGroup) || getNavigationV2EntriesForPath(path)[0];
  if (!first) return '';
  return first.v2Section ? `${first.v2Group} / ${first.v2Section}` : first.v2Group;
}

/**
 * Single-child group shortcut: avoids forcing users to click through a 1-item folder.
 */
export function collapseSingleChildGroup<T extends { children?: T[] }>(items: T[]): T[] {
  return items.map((item) => {
    if (!item.children || item.children.length === 0) return item;
    const collapsedChildren = collapseSingleChildGroup(item.children);
    if (collapsedChildren.length === 1) {
      return collapsedChildren[0];
    }
    return { ...item, children: collapsedChildren };
  });
}

function flattenPermittedLeaves(items: MenuItem[], out: MenuItem[] = []): MenuItem[] {
  for (const item of items) {
    if (item.children && item.children.length > 0) {
      flattenPermittedLeaves(item.children, out);
    } else if (item.path) {
      out.push(item);
    }
  }
  return out;
}

/**
 * Transforms any permission-filtered MenuItem[] into the 8-group KiyoERP V2 sidebar tree.
 * - Preserves every original path and id (zero broken bookmarks or permissions).
 * - Hides empty groups and sections with no permitted leaves.
 * - Applies single-child shortcut so users never click through redundant 1-item folders.
 * - Places any unmapped dynamic leaf under "Hệ thống / Khác" so nothing disappears.
 */
export function buildV2MenuTree(permittedItems: MenuItem[]): MenuItem[] {
  const leaves = flattenPermittedLeaves(permittedItems);
  const iconByGroup = new Map<string, MenuItem['icon']>();
  const topGroups = new Map<string, Map<string, MenuItem[]>>();
  for (const g of NAVIGATION_V2_BUSINESS_GROUPS) {
    topGroups.set(g, new Map());
  }

  for (const leaf of leaves) {
    const cleanPath = String(leaf.path || '');
    const entry = getNavigationV2EntriesForPath(cleanPath).find((e) => !e.isGroup)
      || getNavigationV2EntriesForPath(cleanPath)[0];
    const gName = entry && (NAVIGATION_V2_BUSINESS_GROUPS as readonly string[]).includes(entry.v2Group)
      ? entry.v2Group
      : 'Hệ thống';
    const secName = entry?.v2Section || 'Khác';
    if (!iconByGroup.has(gName) && leaf.icon) iconByGroup.set(gName, leaf.icon);
    const sections = topGroups.get(gName)!;
    const list = sections.get(secName) || [];
    if (!list.some((x) => x.path === leaf.path)) {
      list.push({ ...leaf, children: undefined });
    }
    sections.set(secName, list);
  }

  const rootIcons = new Map<string, MenuItem['icon']>();
  for (const item of permittedItems) {
    if (item.id === 'dashboard' && item.icon) rootIcons.set('Hôm nay', item.icon);
    if (item.id === 'crm' && item.icon) rootIcons.set('Kinh doanh', item.icon);
    if (item.id === 'finance' && item.icon) rootIcons.set('Tiền và sổ', item.icon);
    if (item.id === 'digisig' && item.icon) rootIcons.set('Thuế và hóa đơn', item.icon);
    if (item.id === 'assets' && item.icon) rootIcons.set('Kho và tài sản', item.icon);
    if (item.id === 'hr' && item.icon) rootIcons.set('Nhân sự', item.icon);
    if (item.id === 'chat' && item.icon) rootIcons.set('Cộng tác', item.icon);
    if (item.id === 'settings' && item.icon) rootIcons.set('Hệ thống', item.icon);
  }

  const result: MenuItem[] = [];
  for (const gName of NAVIGATION_V2_BUSINESS_GROUPS) {
    const sections = topGroups.get(gName);
    if (!sections || sections.size === 0) continue;
    const children: MenuItem[] = [];
    for (const [secName, secLeaves] of sections.entries()) {
      if (!secLeaves.length) continue;
      if (secLeaves.length === 1) {
        children.push({ ...secLeaves[0], title: secLeaves[0].title || secName });
      } else {
        children.push({
          id: `v2-${gName}-${secName}`.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
          title: secName,
          children: secLeaves,
        });
      }
    }
    if (!children.length) continue;
    result.push({
      id: `v2-group-${gName}`.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
      title: gName,
      icon: rootIcons.get(gName) || iconByGroup.get(gName),
      children,
    });
  }
  return result;
}
