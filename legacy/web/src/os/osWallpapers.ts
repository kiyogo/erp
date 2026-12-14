export interface OsWallpaperPreset {
  id: string;
  name: string;
  description: string;
  tone: 'light' | 'dark';
  background: string;
  overlayGradient?: string;
}

export const OS_WALLPAPER_PRESETS: OsWallpaperPreset[] = [
  {
    id: 'kiyovn-bloom-light',
    name: 'KIYOVN Bloom Sáng',
    description: 'Sóng ánh sáng xanh ngọc hiện đại chuẩn Windows 11',
    tone: 'light',
    background:
      'radial-gradient(circle at 18% 22%, rgba(45, 212, 191, 0.55) 0%, transparent 45%), radial-gradient(circle at 82% 28%, rgba(56, 189, 248, 0.42) 0%, transparent 48%), radial-gradient(circle at 52% 85%, rgba(0, 150, 136, 0.35) 0%, transparent 52%), linear-gradient(135deg, #E6FFFA 0%, #ECFEFF 42%, #E0F2FE 76%, #F0FDFA 100%)',
  },
  {
    id: 'kiyovn-bloom-dark',
    name: 'KIYOVN Bloom Tối',
    description: 'Ánh sáng ngọc lục bảo trên nền đêm sang trọng',
    tone: 'dark',
    background:
      'radial-gradient(circle at 22% 25%, rgba(0, 150, 136, 0.52) 0%, transparent 46%), radial-gradient(circle at 78% 70%, rgba(14, 165, 233, 0.36) 0%, transparent 50%), radial-gradient(circle at 60% 18%, rgba(20, 184, 166, 0.28) 0%, transparent 44%), linear-gradient(140deg, #06131A 0%, #0B1926 48%, #0F2329 100%)',
  },
  {
    id: 'emerald-dawn',
    name: 'Bình minh Ngọc Lục Bảo',
    description: 'Chuyển sắc xanh ngọc và vàng nắng dịu mắt',
    tone: 'light',
    background:
      'radial-gradient(circle at 80% 18%, rgba(251, 191, 36, 0.28) 0%, transparent 42%), radial-gradient(circle at 18% 82%, rgba(16, 185, 129, 0.45) 0%, transparent 50%), linear-gradient(135deg, #ECFDF5 0%, #D1FAE5 45%, #E0F2FE 100%)',
  },
  {
    id: 'midnight-aurora',
    name: 'Cực quang Đêm',
    description: 'Nền tối sâu giảm mỏi mắt khi làm việc ban đêm',
    tone: 'dark',
    background:
      'radial-gradient(circle at 25% 15%, rgba(45, 212, 191, 0.36) 0%, transparent 42%), radial-gradient(circle at 82% 35%, rgba(99, 102, 241, 0.32) 0%, transparent 48%), radial-gradient(circle at 50% 90%, rgba(15, 118, 110, 0.4) 0%, transparent 52%), linear-gradient(160deg, #090D16 0%, #0F172A 55%, #0C1E26 100%)',
  },
  {
    id: 'ocean-flow',
    name: 'Đại dương Sâu',
    description: 'Sắc xanh dương và xanh ngọc dịu nhẹ cho văn phòng',
    tone: 'dark',
    background:
      'radial-gradient(circle at 15% 75%, rgba(6, 182, 212, 0.45) 0%, transparent 48%), radial-gradient(circle at 85% 20%, rgba(2, 132, 199, 0.42) 0%, transparent 45%), linear-gradient(135deg, #0C2D48 0%, #0F4C5C 52%, #083344 100%)',
  },
  {
    id: 'warm-sand',
    name: 'Cát ấm Tối giản',
    description: 'Tông trung tính sáng sạch, nổi bật biểu tượng ứng dụng',
    tone: 'light',
    background:
      'radial-gradient(circle at 25% 20%, rgba(254, 215, 170, 0.5) 0%, transparent 48%), radial-gradient(circle at 80% 78%, rgba(153, 246, 228, 0.42) 0%, transparent 52%), linear-gradient(135deg, #FFFBEB 0%, #F8FAFC 55%, #F0FDFA 100%)',
  },
  {
    id: 'slate-minimal',
    name: 'Xám trắng Chuyên nghiệp',
    description: 'Nền phẳng tối giản đồng bộ tuyệt đối với giao diện ERP',
    tone: 'light',
    background: 'linear-gradient(145deg, #F1F5F9 0%, #E2E8F0 52%, #E6F4F1 100%)',
  },
  {
    id: 'obsidian-pro',
    name: 'Đen Obsidian Tối giản',
    description: 'Nền tối phẳng tinh gọn cho môi trường quản trị',
    tone: 'dark',
    background: 'linear-gradient(145deg, #0D1117 0%, #161B22 60%, #112224 100%)',
  },
];

export const OS_ACCENT_PRESETS = [
  { id: 'teal', name: 'Ngọc KIYOVN (Mặc định)', color: '#009688', hover: '#0D9488' },
  { id: 'emerald', name: 'Lục bảo', color: '#059669', hover: '#047857' },
  { id: 'cyan', name: 'Xanh dương ngọc', color: '#0284C7', hover: '#0369A1' },
  { id: 'indigo', name: 'Chàm hiện đại', color: '#4F46E5', hover: '#4338CA' },
  { id: 'amber', name: 'Hổ phách', color: '#D97706', hover: '#B45309' },
  { id: 'slate', name: 'Xám thép', color: '#475569', hover: '#334155' },
] as const;

export function getWallpaperPreset(id: string): OsWallpaperPreset {
  return OS_WALLPAPER_PRESETS.find((p) => p.id === id) || OS_WALLPAPER_PRESETS[0];
}
