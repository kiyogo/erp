import terms from '../../data/menuSearchTerms.json' with { type: 'json' };
import { getNavigationV2AliasesForPath } from '../../data/navigationMapV2.ts';

export function normalizeVietnameseSearch(text: string) {
  return String(text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

const aliases = new Map(Object.entries(terms).map(([path, list]) =>
  [path, list.split(',').map(normalizeVietnameseSearch)] as const,
));

// Search only the menu entries already available to this user. Terms never create a route.
export function searchMenu<T extends { path: string; title: string; group?: string; subtitle?: string; breadcrumb?: string }>(
  items: T[], query: string,
): T[] {
  const q = normalizeVietnameseSearch(query);
  if (!q) return query.trim() ? [] : items;
  const words = q.split(' ');
  return items.map(item => {
    const title = normalizeVietnameseSearch(item.title);
    const extra = [
      ...(aliases.get(item.path) || []),
      ...getNavigationV2AliasesForPath(item.path).map(normalizeVietnameseSearch),
    ];
    const context = [item.group, item.subtitle, item.breadcrumb, item.path].filter(Boolean).join(' ');
    const text = [title, ...extra, normalizeVietnameseSearch(context)].join(' ');
    const rank = title === q ? 0 : title.startsWith(q) ? 1 : extra.includes(q) ? 2
      : title.includes(q) ? 3 : text.includes(q) ? 4 : words.every(word => text.includes(word)) ? 5 : -1;
    return { item, rank };
  }).filter(row => row.rank >= 0).sort((a, b) => a.rank - b.rank).map(row => row.item);
}
