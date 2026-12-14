const publicAsset = (p: string): string => {
  const b = String((import.meta as any).env?.BASE_URL || '/').replace(/\/+$/, '');
  return b ? `${b}${p}` : p;
};

export interface OsWallpaperPreset {
  id: string;
  name: string;
  description: string;
  tone: 'light' | 'dark';
  background: string;
  backgroundImage: string;
}

export const OS_WALLPAPER_PRESETS: OsWallpaperPreset[] = [
  {
    id: 'kiyovn-bloom-light',
    name: 'Windows 11 Bloom Sáng',
    description: 'Hình nền mặc định Windows 11 Bloom tông sáng sắc nét',
    tone: 'light',
    background: '#DCE8F5',
    backgroundImage: `url("${publicAsset('/os-wallpapers/win11-bloom-light.jpg')}")`,
  },
  {
    id: 'kiyovn-bloom-dark',
    name: 'Windows 11 Bloom Tối',
    description: 'Hình nền mặc định Windows 11 Bloom chế độ tối',
    tone: 'dark',
    background: '#050D1E',
    backgroundImage: `url("${publicAsset('/os-wallpapers/win11-bloom-dark.jpg')}")`,
  },
  {
    id: 'emerald-dawn',
    name: 'Windows 11 Bình minh',
    description: 'Phong cảnh núi đồi bình minh Windows 11 Sunrise',
    tone: 'dark',
    background: '#1C2230',
    backgroundImage: `url("${publicAsset('/os-wallpapers/win11-theme-c.jpg')}")`,
  },
  {
    id: 'midnight-aurora',
    name: 'Windows 11 Ánh sáng đêm',
    description: 'Hình nền Windows 11 Glow nền tối dịu mắt',
    tone: 'dark',
    background: '#0B1020',
    backgroundImage: `url("${publicAsset('/os-wallpapers/win11-theme-b.jpg')}")`,
  },
  {
    id: 'ocean-flow',
    name: 'Windows 11 Dòng chảy',
    description: 'Hình nền Windows 11 Flow mềm mại hiện đại',
    tone: 'light',
    background: '#E8EEF5',
    backgroundImage: `url("${publicAsset('/os-wallpapers/win11-theme-a.jpg')}")`,
  },
  {
    id: 'warm-sand',
    name: 'Windows 11 Chuyển động',
    description: 'Hình nền Windows 11 Captured Motion sống động',
    tone: 'dark',
    background: '#161C2C',
    backgroundImage: `url("${publicAsset('/os-wallpapers/win11-theme-d.jpg')}")`,
  },
  {
    id: 'slate-minimal',
    name: 'Windows 11 Lụa Xanh',
    description: 'Biến thể Windows 11 Flow sáng dịu nhẹ cho văn phòng',
    tone: 'light',
    background: '#E4ECF5',
    backgroundImage: `url("${publicAsset('/os-wallpapers/win11-theme-a2.jpg')}")`,
  },
  {
    id: 'obsidian-pro',
    name: 'Windows 11 Đỉnh Núi',
    description: 'Biến thể Windows 11 Sunrise sắc nét độ phân giải cao',
    tone: 'dark',
    background: '#111827',
    backgroundImage: `url("${publicAsset('/os-wallpapers/win11-theme-c2.jpg')}")`,
  },
];

export const OS_ACCENT_PRESETS = [
  { id: 'teal', name: 'Ngọc KIYOVN (Mặc định)', color: '#009688', hover: '#0D9488' },
  { id: 'win11', name: 'Xanh Windows 11', color: '#0067C0', hover: '#005FB8' },
  { id: 'emerald', name: 'Lục bảo', color: '#059669', hover: '#047857' },
  { id: 'cyan', name: 'Xanh dương ngọc', color: '#0284C7', hover: '#0369A1' },
  { id: 'indigo', name: 'Chàm hiện đại', color: '#4F46E5', hover: '#4338CA' },
  { id: 'slate', name: 'Xám thép', color: '#475569', hover: '#334155' },
] as const;

export function getWallpaperPreset(id: string): OsWallpaperPreset {
  return OS_WALLPAPER_PRESETS.find((p) => p.id === id) || OS_WALLPAPER_PRESETS[0];
}
