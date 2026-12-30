import rawEntries from './navigationMapV2.json' with { type: 'json' };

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
