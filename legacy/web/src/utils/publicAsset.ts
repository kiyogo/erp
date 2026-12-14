export function publicAsset(assetPath: string): string {
  if (!assetPath) return assetPath;
  if (/^(https?:|data:|blob:)/i.test(assetPath)) return assetPath;
  const base = String((import.meta as any).env?.BASE_URL || '/').replace(/\/+$/, '');
  const clean = assetPath.startsWith('/') ? assetPath : `/${assetPath}`;
  return base ? `${base}${clean}` : clean;
}
