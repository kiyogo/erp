import React from 'react';

const BANK_LOGO_MAP: Array<[RegExp, string]> = [
  [/\bmb\b|mbbank|quan doi/i, '/brand-logos/banks/mb.png'],
  [/vietcombank|\bvcb\b|ngoai thuong/i, '/brand-logos/banks/vcb.png'],
  [/vietinbank|\bicb\b|cong thuong/i, '/brand-logos/banks/icb.png'],
  [/\bbidv\b|dau tu va phat trien/i, '/brand-logos/banks/bidv.png'],
  [/agribank|\bvba\b|nong nghiep/i, '/brand-logos/banks/vba.png'],
  [/techcombank|\btcb\b|ky thuong/i, '/brand-logos/banks/tcb.png'],
  [/\bacb\b|a chau/i, '/brand-logos/banks/acb.png'],
  [/cake/i, '/brand-logos/banks/cake.png'],
  [/ubank/i, '/brand-logos/banks/ubank.png'],
  [/vpbank|\bvpb\b|viet nam thinh vuong/i, '/brand-logos/banks/vpb.png'],
  [/tpbank|\btpb\b|tien phong/i, '/brand-logos/banks/tpb.png'],
  [/sacombank|\bstb\b|sai gon thuong tin/i, '/brand-logos/banks/stb.png'],
  [/hdbank|\bhdb\b/i, '/brand-logos/banks/hdb.png'],
  [/\bvib\b|quoc te/i, '/brand-logos/banks/vib.png'],
  [/\bmsb\b|hang hai|tnex/i, '/brand-logos/banks/msb.png'],
  [/\bocb\b|phuong dong|liobank/i, '/brand-logos/banks/ocb.png'],
  [/\bshb\b|sai gon ha noi/i, '/brand-logos/banks/shb.png'],
  [/seabank|\bseab\b|dong nam a/i, '/brand-logos/banks/seab.png'],
  [/eximbank|\beib\b|xuat nhap khau/i, '/brand-logos/banks/eib.png'],
  [/lpbank|lienviet|\blpb\b|loc phat/i, '/brand-logos/banks/lpb.png'],
  [/nam a|\bnab\b/i, '/brand-logos/banks/nab.png'],
  [/bac a|\bbab\b/i, '/brand-logos/banks/bab.png'],
  [/abbank|\babb\b|an binh/i, '/brand-logos/banks/abb.png'],
  [/pvcombank|\bpvcb\b/i, '/brand-logos/banks/pvcb.png'],
  [/\bncb\b|quoc dan/i, '/brand-logos/banks/ncb.png'],
  [/kienlong|\bklb\b/i, '/brand-logos/banks/klb.png'],
  [/vietabank|\bvab\b|viet a/i, '/brand-logos/banks/vab.png'],
  [/vietbank|\bvbb\b/i, '/brand-logos/banks/vbb.png'],
  [/timo/i, '/brand-logos/banks/timo.png'],
  [/bvbank|ban viet|\bvccb\b/i, '/brand-logos/banks/vccb.png'],
  [/baoviet|\bbvb\b/i, '/brand-logos/banks/bvb.png'],
  [/pgbank|\bpgb\b|petrolimex/i, '/brand-logos/banks/pgb.png'],
  [/saigonbank|\bsgb\b/i, '/brand-logos/banks/sgb.png'],
  [/\bscb\b/i, '/brand-logos/banks/scb.png'],
  [/gpbank|\bgpb\b/i, '/brand-logos/banks/gpb.png'],
  [/cbbank|vcbneo|\bcbb\b/i, '/brand-logos/banks/cbb.png'],
  [/shinhan|\bshbvn\b/i, '/brand-logos/banks/shbvn.png'],
  [/public bank|\bpbvn\b/i, '/brand-logos/banks/pbvn.png'],
  [/cimb/i, '/brand-logos/banks/cimb.png'],
  [/viettel\s*money|vtlmoney/i, '/brand-logos/banks/vtlmoney.png'],
  [/vnpt\s*money|vnptmoney/i, '/brand-logos/banks/vnptmoney.png'],
  [/momo/i, '/brand-logos/brands/momo.svg'],
  [/zalopay/i, '/brand-logos/brands/zalopay.ico'],
  [/vnpay/i, '/brand-logos/brands/vnpay.ico'],
  [/sepay/i, '/brand-logos/brands/sepay.ico'],
];

const BRAND_LOGO_MAP: Array<[RegExp, string]> = [
  [/google\s*auth|authenticator/i, '/brand-logos/brands/googleauthenticator.svg'],
  [/gemini|antigravity/i, '/brand-logos/brands/gemini.svg'],
  [/chrome/i, '/brand-logos/brands/chrome-color.svg'],
  [/gmail/i, '/brand-logos/brands/gmail-color.ico'],
  [/drive/i, '/brand-logos/brands/googledrive.svg'],
  [/google/i, '/brand-logos/brands/google-color.png'],
  [/copilot/i, '/brand-logos/brands/githubcopilot.svg'],
  [/github/i, '/brand-logos/brands/github.svg'],
  [/claude/i, '/brand-logos/brands/claude.svg'],
  [/anthropic/i, '/brand-logos/brands/anthropic.svg'],
  [/openai|codex|chatgpt|gpt/i, '/brand-logos/brands/openai.svg'],
  [/deepseek/i, '/brand-logos/brands/deepseek.svg'],
  [/mistral/i, '/brand-logos/brands/mistral.svg'],
  [/openrouter/i, '/brand-logos/brands/openrouter.svg'],
  [/ollama/i, '/brand-logos/brands/ollama.svg'],
  [/sepay/i, '/brand-logos/brands/sepay.ico'],
  [/misa/i, '/brand-logos/brands/misa.ico'],
  [/viettel/i, '/brand-logos/brands/viettel.ico'],
  [/zalo/i, '/brand-logos/brands/zalo.svg'],
  [/telegram/i, '/brand-logos/brands/telegram.svg'],
];

export function getBankLogoUrl(nameOrCode?: string | null): string | null {
  const clean = String(nameOrCode || '').trim();
  if (!clean) return null;
  for (const [pattern, url] of BANK_LOGO_MAP) {
    if (pattern.test(clean)) return url;
  }
  return null;
}

export function getBrandLogoUrl(brandKey?: string | null): string | null {
  const clean = String(brandKey || '').trim();
  if (!clean) return null;
  for (const [pattern, url] of BRAND_LOGO_MAP) {
    if (pattern.test(clean)) return url;
  }
  return null;
}

export const BankLogoBadge: React.FC<{
  name?: string | null;
  width?: number;
  height?: number;
}> = ({ name, width = 36, height = 22 }) => {
  const url = getBankLogoUrl(name);
  if (!url) return null;
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        width,
        height,
        borderRadius: 4,
        background: '#FFFFFF',
        border: '1px solid rgba(15, 23, 42, 0.08)',
        padding: '2px 4px',
        boxSizing: 'border-box',
        flexShrink: 0,
        overflow: 'hidden',
      }}
    >
      <img
        src={url}
        alt={name || ''}
        loading="lazy"
        style={{
          maxWidth: '100%',
          maxHeight: '100%',
          width: 'auto',
          height: 'auto',
          objectFit: 'contain',
          display: 'block',
        }}
      />
    </span>
  );
};

export const BankOptionLabel: React.FC<{ name: string; extra?: string }> = ({ name, extra }) => (
  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
    <BankLogoBadge name={name} />
    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
      {name}
      {extra ? ` ${extra}` : ''}
    </span>
  </span>
);

export const BrandLogoBadge: React.FC<{
  brand?: string | null;
  size?: number;
}> = ({ brand, size = 20 }) => {
  const url = getBrandLogoUrl(brand);
  if (!url) return null;
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        width: size,
        height: size,
        borderRadius: 4,
        background: '#FFFFFF',
        border: '1px solid rgba(15, 23, 42, 0.08)',
        padding: 2,
        boxSizing: 'border-box',
        flexShrink: 0,
        overflow: 'hidden',
      }}
    >
      <img
        src={url}
        alt={brand || ''}
        loading="lazy"
        style={{
          width: '100%',
          height: '100%',
          objectFit: 'contain',
          display: 'block',
        }}
      />
    </span>
  );
};
