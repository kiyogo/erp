export interface OsWallpaperPreset {
  id: string;
  name: string;
  description: string;
  tone: 'light' | 'dark';
  background: string;
  backgroundImage?: string;
}

const svgDataUri = (svg: string) =>
  `url("data:image/svg+xml,${encodeURIComponent(svg.replace(/\s+/g, ' ').trim())}")`;

const WALLPAPER_SVGS = {
  bloomLight: svgDataUri(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1920 1080" preserveAspectRatio="xMidYMid slice">
      <defs>
        <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#E6F4F7"/>
          <stop offset="48%" stop-color="#EFF8FA"/>
          <stop offset="100%" stop-color="#DCECF5"/>
        </linearGradient>
        <radialGradient id="glow1" cx="54%" cy="52%" r="48%">
          <stop offset="0%" stop-color="#2DD4BF" stop-opacity="0.45"/>
          <stop offset="55%" stop-color="#0EA5E9" stop-opacity="0.18"/>
          <stop offset="100%" stop-color="#0EA5E9" stop-opacity="0"/>
        </radialGradient>
        <linearGradient id="p1" x1="0.1" y1="0.1" x2="0.9" y2="0.9">
          <stop offset="0%" stop-color="#99F6E4"/>
          <stop offset="45%" stop-color="#14B8A6"/>
          <stop offset="100%" stop-color="#0369A1"/>
        </linearGradient>
        <linearGradient id="p2" x1="0.8" y1="0.1" x2="0.2" y2="0.9">
          <stop offset="0%" stop-color="#E0F2FE"/>
          <stop offset="40%" stop-color="#38BDF8"/>
          <stop offset="100%" stop-color="#0F766E"/>
        </linearGradient>
        <linearGradient id="p3" x1="0.2" y1="0" x2="0.8" y2="1">
          <stop offset="0%" stop-color="#CCFBF1"/>
          <stop offset="55%" stop-color="#2DD4BF"/>
          <stop offset="100%" stop-color="#0284C7"/>
        </linearGradient>
        <linearGradient id="p4" x1="0" y1="0.2" x2="1" y2="0.8">
          <stop offset="0%" stop-color="#FFFFFF" stop-opacity="0.85"/>
          <stop offset="50%" stop-color="#5EEAD4" stop-opacity="0.72"/>
          <stop offset="100%" stop-color="#0D9488" stop-opacity="0.88"/>
        </linearGradient>
        <filter id="soft" x="-20%" y="-20%" width="140%" height="140%">
          <feGaussianBlur stdDeviation="24"/>
        </filter>
      </defs>
      <rect width="1920" height="1080" fill="url(#bg)"/>
      <rect width="1920" height="1080" fill="url(#glow1)"/>
      <ellipse cx="1010" cy="610" rx="520" ry="260" fill="#0F766E" opacity="0.12" filter="url(#soft)"/>
      <path d="M520 710 C 600 320, 960 150, 1290 250 C 1480 310, 1460 560, 1180 650 C 900 740, 620 820, 520 710 Z" fill="url(#p2)" opacity="0.92"/>
      <path d="M620 770 C 570 480, 780 220, 1120 260 C 1410 295, 1520 530, 1340 720 C 1170 895, 760 885, 620 770 Z" fill="url(#p1)" opacity="0.86"/>
      <path d="M760 820 C 690 560, 920 340, 1240 370 C 1490 395, 1560 610, 1360 770 C 1170 920, 860 910, 760 820 Z" fill="url(#p3)" opacity="0.82"/>
      <path d="M880 790 C 830 580, 1020 420, 1270 460 C 1430 486, 1450 650, 1260 770 C 1090 875, 920 865, 880 790 Z" fill="url(#p4)" opacity="0.9"/>
      <path d="M520 710 C 680 510, 1060 390, 1380 460" stroke="#FFFFFF" stroke-opacity="0.5" stroke-width="3" fill="none"/>
      <path d="M640 780 C 850 610, 1140 520, 1410 580" stroke="#FFFFFF" stroke-opacity="0.38" stroke-width="2" fill="none"/>
    </svg>
  `),

  bloomDark: svgDataUri(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1920 1080" preserveAspectRatio="xMidYMid slice">
      <defs>
        <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#050B14"/>
          <stop offset="50%" stop-color="#081523"/>
          <stop offset="100%" stop-color="#071C24"/>
        </linearGradient>
        <radialGradient id="halo" cx="55%" cy="50%" r="46%">
          <stop offset="0%" stop-color="#14B8A6" stop-opacity="0.48"/>
          <stop offset="55%" stop-color="#0284C7" stop-opacity="0.22"/>
          <stop offset="100%" stop-color="#0284C7" stop-opacity="0"/>
        </radialGradient>
        <linearGradient id="d1" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#0D9488"/>
          <stop offset="50%" stop-color="#0369A1"/>
          <stop offset="100%" stop-color="#0F172A"/>
        </linearGradient>
        <linearGradient id="d2" x1="0.8" y1="0" x2="0.1" y2="1">
          <stop offset="0%" stop-color="#2DD4BF"/>
          <stop offset="48%" stop-color="#009688"/>
          <stop offset="100%" stop-color="#082F49"/>
        </linearGradient>
        <linearGradient id="d3" x1="0.1" y1="0.2" x2="0.9" y2="0.9">
          <stop offset="0%" stop-color="#5EEAD4" stop-opacity="0.88"/>
          <stop offset="45%" stop-color="#0EA5E9" stop-opacity="0.72"/>
          <stop offset="100%" stop-color="#0F766E" stop-opacity="0.9"/>
        </linearGradient>
        <filter id="blur" x="-20%" y="-20%" width="140%" height="140%">
          <feGaussianBlur stdDeviation="32"/>
        </filter>
      </defs>
      <rect width="1920" height="1080" fill="url(#bg)"/>
      <rect width="1920" height="1080" fill="url(#halo)"/>
      <ellipse cx="990" cy="560" rx="560" ry="300" fill="#14B8A6" opacity="0.16" filter="url(#blur)"/>
      <path d="M480 730 C 570 300, 960 120, 1340 240 C 1550 310, 1520 590, 1210 690 C 890 790, 590 850, 480 730 Z" fill="url(#d1)" opacity="0.95"/>
      <path d="M610 790 C 560 470, 810 210, 1170 255 C 1460 290, 1560 550, 1360 740 C 1170 920, 750 910, 610 790 Z" fill="url(#d2)" opacity="0.86"/>
      <path d="M770 830 C 710 560, 950 340, 1280 390 C 1510 425, 1550 640, 1330 790 C 1130 925, 860 915, 770 830 Z" fill="url(#d3)" opacity="0.78"/>
      <path d="M510 720 C 720 480, 1080 360, 1440 440" stroke="#99F6E4" stroke-opacity="0.42" stroke-width="2.5" fill="none"/>
      <path d="M680 810 C 880 610, 1160 520, 1450 580" stroke="#38BDF8" stroke-opacity="0.34" stroke-width="2" fill="none"/>
    </svg>
  `),

  alpineDawn: svgDataUri(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1920 1080" preserveAspectRatio="xMidYMid slice">
      <defs>
        <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#D6F0F5"/>
          <stop offset="48%" stop-color="#FDEEE0"/>
          <stop offset="100%" stop-color="#F8D8C2"/>
        </linearGradient>
        <radialGradient id="sun" cx="72%" cy="32%" r="28%">
          <stop offset="0%" stop-color="#FFFBEB" stop-opacity="0.95"/>
          <stop offset="50%" stop-color="#FDE68A" stop-opacity="0.45"/>
          <stop offset="100%" stop-color="#FDE68A" stop-opacity="0"/>
        </radialGradient>
        <linearGradient id="m1" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#5B8C9E"/>
          <stop offset="100%" stop-color="#28586B"/>
        </linearGradient>
        <linearGradient id="m2" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#1E6B72"/>
          <stop offset="100%" stop-color="#0D3E46"/>
        </linearGradient>
        <linearGradient id="m3" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#0F5257"/>
          <stop offset="100%" stop-color="#07282D"/>
        </linearGradient>
      </defs>
      <rect width="1920" height="1080" fill="url(#sky)"/>
      <rect width="1920" height="1080" fill="url(#sun)"/>
      <path d="M0 710 Q 260 560 540 640 T 1120 590 T 1650 530 L 1920 610 L 1920 1080 L 0 1080 Z" fill="url(#m1)" opacity="0.65"/>
      <path d="M0 780 Q 340 610 740 700 T 1420 650 T 1920 680 L 1920 1080 L 0 1080 Z" fill="url(#m2)" opacity="0.88"/>
      <path d="M0 890 Q 420 750 860 830 T 1600 770 L 1920 820 L 1920 1080 L 0 1080 Z" fill="url(#m3)"/>
    </svg>
  `),

  midnightAurora: svgDataUri(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1920 1080" preserveAspectRatio="xMidYMid slice">
      <defs>
        <linearGradient id="night" x1="0" y1="0" x2="0.4" y2="1">
          <stop offset="0%" stop-color="#040814"/>
          <stop offset="60%" stop-color="#0A1428"/>
          <stop offset="100%" stop-color="#071B24"/>
        </linearGradient>
        <linearGradient id="aur1" x1="0" y1="0" x2="1" y2="0.6">
          <stop offset="0%" stop-color="#14B8A6" stop-opacity="0"/>
          <stop offset="35%" stop-color="#2DD4BF" stop-opacity="0.58"/>
          <stop offset="65%" stop-color="#38BDF8" stop-opacity="0.42"/>
          <stop offset="100%" stop-color="#818CF8" stop-opacity="0"/>
        </linearGradient>
        <linearGradient id="aur2" x1="0.1" y1="0.2" x2="0.9" y2="0.8">
          <stop offset="0%" stop-color="#6366F1" stop-opacity="0"/>
          <stop offset="45%" stop-color="#009688" stop-opacity="0.5"/>
          <stop offset="80%" stop-color="#22D3EE" stop-opacity="0.32"/>
          <stop offset="100%" stop-color="#0EA5E9" stop-opacity="0"/>
        </linearGradient>
        <filter id="aBlur" x="-20%" y="-20%" width="140%" height="140%">
          <feGaussianBlur stdDeviation="36"/>
        </filter>
      </defs>
      <rect width="1920" height="1080" fill="url(#night)"/>
      <path d="M-80 440 C 320 160, 760 540, 1240 240 C 1540 60, 1780 280, 2020 180 L 2020 520 C 1660 640, 1320 420, 960 640 C 540 880, 180 620, -80 760 Z" fill="url(#aur1)" filter="url(#aBlur)"/>
      <path d="M-60 660 C 380 420, 820 720, 1360 440 C 1660 280, 1860 460, 2040 380 L 2040 820 L -60 820 Z" fill="url(#aur2)" filter="url(#aBlur)"/>
      <path d="M0 910 Q 480 810 980 880 T 1920 840 L 1920 1080 L 0 1080 Z" fill="#050C16" opacity="0.92"/>
    </svg>
  `),

  silkWaves: svgDataUri(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1920 1080" preserveAspectRatio="xMidYMid slice">
      <defs>
        <linearGradient id="sb" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#07222B"/>
          <stop offset="50%" stop-color="#0B3B49"/>
          <stop offset="100%" stop-color="#0E4F5C"/>
        </linearGradient>
        <linearGradient id="sw1" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#2DD4BF" stop-opacity="0.55"/>
          <stop offset="100%" stop-color="#0284C7" stop-opacity="0.15"/>
        </linearGradient>
        <linearGradient id="sw2" x1="1" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#5EEAD4" stop-opacity="0.45"/>
          <stop offset="100%" stop-color="#0F766E" stop-opacity="0.12"/>
        </linearGradient>
      </defs>
      <rect width="1920" height="1080" fill="url(#sb)"/>
      <path d="M0 240 C 440 420, 780 60, 1280 280 C 1620 430, 1790 250, 1920 200 L 1920 1080 L 0 1080 Z" fill="url(#sw1)"/>
      <path d="M0 520 C 420 340, 920 680, 1400 440 C 1680 300, 1820 420, 1920 480 L 1920 1080 L 0 1080 Z" fill="url(#sw2)"/>
      <path d="M0 780 C 480 620, 1040 880, 1520 690 C 1740 600, 1860 660, 1920 700 L 1920 1080 L 0 1080 Z" fill="#041820" opacity="0.55"/>
    </svg>
  `),

  warmMinimal: svgDataUri(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1920 1080" preserveAspectRatio="xMidYMid slice">
      <defs>
        <linearGradient id="wb" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#FBF8F3"/>
          <stop offset="50%" stop-color="#F5F3EE"/>
          <stop offset="100%" stop-color="#E8F3F1"/>
        </linearGradient>
        <radialGradient id="w1" cx="24%" cy="22%" r="44%">
          <stop offset="0%" stop-color="#FDE68A" stop-opacity="0.42"/>
          <stop offset="100%" stop-color="#FDE68A" stop-opacity="0"/>
        </radialGradient>
        <radialGradient id="w2" cx="78%" cy="74%" r="46%">
          <stop offset="0%" stop-color="#5EEAD4" stop-opacity="0.34"/>
          <stop offset="100%" stop-color="#5EEAD4" stop-opacity="0"/>
        </radialGradient>
      </defs>
      <rect width="1920" height="1080" fill="url(#wb)"/>
      <rect width="1920" height="1080" fill="url(#w1)"/>
      <rect width="1920" height="1080" fill="url(#w2)"/>
      <path d="M0 840 C 460 720, 1020 960, 1920 740 L 1920 1080 L 0 1080 Z" fill="#009688" opacity="0.06"/>
    </svg>
  `),

  glassStudio: svgDataUri(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1920 1080" preserveAspectRatio="xMidYMid slice">
      <defs>
        <linearGradient id="gb" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#F1F5F9"/>
          <stop offset="55%" stop-color="#E6F2F4"/>
          <stop offset="100%" stop-color="#DCE9F2"/>
        </linearGradient>
        <linearGradient id="gp" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#FFFFFF" stop-opacity="0.72"/>
          <stop offset="100%" stop-color="#FFFFFF" stop-opacity="0.16"/>
        </linearGradient>
      </defs>
      <rect width="1920" height="1080" fill="url(#gb)"/>
      <circle cx="1420" cy="300" r="340" fill="#14B8A6" opacity="0.14"/>
      <circle cx="480" cy="820" r="380" fill="#0284C7" opacity="0.12"/>
      <rect x="640" y="140" width="680" height="800" rx="48" transform="rotate(-14 980 540)" fill="url(#gp)" stroke="#FFFFFF" stroke-opacity="0.65" stroke-width="2"/>
      <rect x="920" y="220" width="520" height="620" rx="40" transform="rotate(11 1180 530)" fill="url(#gp)" stroke="#FFFFFF" stroke-opacity="0.55" stroke-width="2"/>
    </svg>
  `),

  obsidianGlass: svgDataUri(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1920 1080" preserveAspectRatio="xMidYMid slice">
      <defs>
        <linearGradient id="ob" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#0B0F17"/>
          <stop offset="50%" stop-color="#111827"/>
          <stop offset="100%" stop-color="#0A1B20"/>
        </linearGradient>
        <linearGradient id="op" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#FFFFFF" stop-opacity="0.09"/>
          <stop offset="100%" stop-color="#FFFFFF" stop-opacity="0.01"/>
        </linearGradient>
      </defs>
      <rect width="1920" height="1080" fill="url(#ob)"/>
      <circle cx="1360" cy="340" r="380" fill="#009688" opacity="0.16"/>
      <circle cx="520" cy="780" r="360" fill="#0284C7" opacity="0.12"/>
      <rect x="660" y="150" width="660" height="780" rx="48" transform="rotate(-14 990 540)" fill="url(#op)" stroke="#FFFFFF" stroke-opacity="0.08" stroke-width="2"/>
      <rect x="940" y="230" width="500" height="600" rx="40" transform="rotate(11 1190 530)" fill="url(#op)" stroke="#2DD4BF" stroke-opacity="0.14" stroke-width="2"/>
    </svg>
  `),
};

export const OS_WALLPAPER_PRESETS: OsWallpaperPreset[] = [
  {
    id: 'kiyovn-bloom-light',
    name: 'KIYOVN Bloom Sáng',
    description: 'Cánh hoa ánh sáng ngọc lục bảo 3D chuẩn Windows 11',
    tone: 'light',
    background: '#E6F4F7',
    backgroundImage: WALLPAPER_SVGS.bloomLight,
  },
  {
    id: 'kiyovn-bloom-dark',
    name: 'KIYOVN Bloom Tối',
    description: 'Cánh hoa phát sáng trên nền đêm sâu sang trọng',
    tone: 'dark',
    background: '#050B14',
    backgroundImage: WALLPAPER_SVGS.bloomDark,
  },
  {
    id: 'emerald-dawn',
    name: 'Bình minh Núi Ngọc',
    description: 'Dãy núi sương sớm kết hợp ánh nắng dịu mắt',
    tone: 'light',
    background: '#D6F0F5',
    backgroundImage: WALLPAPER_SVGS.alpineDawn,
  },
  {
    id: 'midnight-aurora',
    name: 'Cực quang Đêm',
    description: 'Dải cực quang xanh ngọc dịu mắt khi làm việc buổi tối',
    tone: 'dark',
    background: '#040814',
    backgroundImage: WALLPAPER_SVGS.midnightAurora,
  },
  {
    id: 'ocean-flow',
    name: 'Sóng Lụa Đại Dương',
    description: 'Những lớp sóng lụa chuyển sắc xanh ngọc sâu lắng',
    tone: 'dark',
    background: '#07222B',
    backgroundImage: WALLPAPER_SVGS.silkWaves,
  },
  {
    id: 'warm-sand',
    name: 'Lụa Kem Tối Giản',
    description: 'Nền kem ấm tối giản, tôn rõ biểu tượng ứng dụng',
    tone: 'light',
    background: '#FBF8F3',
    backgroundImage: WALLPAPER_SVGS.warmMinimal,
  },
  {
    id: 'slate-minimal',
    name: 'Kính Studio Sáng',
    description: 'Tấm kính mờ kiến trúc hiện đại đồng bộ giao diện ERP',
    tone: 'light',
    background: '#F1F5F9',
    backgroundImage: WALLPAPER_SVGS.glassStudio,
  },
  {
    id: 'obsidian-pro',
    name: 'Kính Obsidian Tối',
    description: 'Không gian tối cao cấp với đường viền ánh ngọc tinh tế',
    tone: 'dark',
    background: '#0B0F17',
    backgroundImage: WALLPAPER_SVGS.obsidianGlass,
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
