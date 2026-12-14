import React, { useState } from 'react';
import { publicAsset } from '../utils/publicAsset';

const BANK_LOGO_MAP: Array<[RegExp, string]> = [
  // Vietnam major & commercial banks (100% verified VietQR & official web logos)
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
  [/tnex/i, '/brand-logos/banks/tnex.png'],
  [/\bmsb\b|hang hai/i, '/brand-logos/banks/msb.png'],
  [/liobank/i, '/brand-logos/banks/liobank.png'],
  [/\bocb\b|phuong dong/i, '/brand-logos/banks/ocb.png'],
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
  [/vietbank|\bvbb\b/i, '/brand-logos/banks/vietbank.png'],
  [/timo/i, '/brand-logos/banks/timo.png'],
  [/bvbank|ban viet|\bvccb\b/i, '/brand-logos/banks/vccb.png'],
  [/baoviet|\bbvb\b/i, '/brand-logos/banks/bvb.png'],
  [/pgbank|\bpgb\b|petrolimex/i, '/brand-logos/banks/pgb.png'],
  [/saigonbank|\bsgb\b|\bsgicb\b/i, '/brand-logos/banks/sgicb.png'],
  [/\bscb\b/i, '/brand-logos/banks/scb.png'],
  [/vikki|dong a|đông á/i, '/brand-logos/banks/vikki.png'],
  [/mbv|oceanbank/i, '/brand-logos/banks/mbv.png'],
  [/gpbank|\bgpb\b/i, '/brand-logos/banks/gpb.png'],
  [/cbbank|vcbneo|\bcbb\b/i, '/brand-logos/banks/cbb.png'],
  [/co-opbank|coopbank/i, '/brand-logos/banks/coopbank.png'],
  [/vbsp|chinh sach|chính sách/i, '/brand-logos/banks/vbsp.png'],
  // Foreign & JV banks in Vietnam
  [/shinhan|\bshbvn\b/i, '/brand-logos/banks/shbvn.png'],
  [/hsbc/i, '/brand-logos/banks/hsbc.png'],
  [/standard chartered/i, '/brand-logos/banks/scvn.png'],
  [/woori/i, '/brand-logos/banks/wvn.png'],
  [/\buob\b/i, '/brand-logos/banks/uob.png'],
  [/public bank|\bpbvn\b/i, '/brand-logos/banks/pbvn.png'],
  [/cimb/i, '/brand-logos/banks/cimb.png'],
  [/hong leong|hlbvn/i, '/brand-logos/banks/hlbvn.png'],
  [/\banz\b/i, '/brand-logos/banks/anz.png'],
  [/citibank/i, '/brand-logos/banks/citibank.jpg'],
  [/indovina|\bivb\b/i, '/brand-logos/banks/ivb.png'],
  [/\bvrb\b|viet.*nga|việt.*nga/i, '/brand-logos/banks/vrb.png'],
  [/kbank|kasikorn/i, '/brand-logos/banks/kbank.png'],
  [/\bdbs\b/i, '/brand-logos/banks/dbs.png'],
  [/nonghyup/i, '/brand-logos/banks/nhbhn.png'],
  [/\bibk\b|industrial bank of korea/i, '/brand-logos/banks/ibkhn.png'],
  [/kookmin/i, '/brand-logos/banks/kbhn.png'],
  [/keb\s*hana|hana\s*bank/i, '/brand-logos/banks/kebhanahn.png'],
  // Payment intermediaries & e-wallets
  [/thesieure/i, '/brand-logos/banks/thesieure.png'],
  [/gachthe1s/i, '/brand-logos/banks/gachthe1s.png'],
  [/momo/i, '/brand-logos/banks/momo.png'],
  [/zalopay/i, '/brand-logos/banks/zalopay.png'],
  [/vnpay/i, '/brand-logos/brands/vnpay.ico'],
  [/viettel\s*money|vtlmoney/i, '/brand-logos/banks/vtlmoney.png'],
  [/vnpt\s*money|vnptmoney/i, '/brand-logos/banks/vnptmoney.png'],
  [/shopeepay/i, '/brand-logos/banks/shopeepay.png'],
  [/payoo/i, '/brand-logos/banks/payoo.png'],
  [/baokim/i, '/brand-logos/banks/baokim.png'],
  [/onepay/i, '/brand-logos/banks/onepay.png'],
  [/nganluong/i, '/brand-logos/banks/nganluong.jpg'],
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
  [/openai|codex|chatgpt|gpt/i, '/brand-logos/brands/openai.png'],
  [/deepseek/i, '/brand-logos/brands/deepseek.svg'],
  [/mistral/i, '/brand-logos/brands/mistral.svg'],
  [/openrouter/i, '/brand-logos/brands/openrouter.svg'],
  [/ollama/i, '/brand-logos/brands/ollama.svg'],
  [/sepay/i, '/brand-logos/brands/sepay.png'],
  [/pay2s/i, '/brand-logos/brands/pay2s.png'],
  [/misa/i, '/brand-logos/brands/misa.png'],
  [/viettel/i, '/brand-logos/brands/viettel.png'],
  [/vnpt/i, '/brand-logos/brands/vnpt.png'],
  [/bkav/i, '/brand-logos/brands/bkav.png'],
  [/easyinvoice/i, '/brand-logos/brands/easyinvoice.png'],
  [/wikipedia/i, '/brand-logos/brands/wikipedia.png'],
  [/bing/i, '/brand-logos/brands/bing.png'],
  [/chat\.kiyo\.vn|kiyo\s*chat/i, '/brand-logos/brands/kiyochat.png'],
  [/youtube/i, '/brand-logos/brands/youtube.png'],
  [/facebook/i, '/brand-logos/brands/facebook.png'],
  [/zalo/i, '/brand-logos/brands/zalo.svg'],
  [/telegram/i, '/brand-logos/brands/telegram.svg'],
  [/apple|macbook|iphone|ipad|imac/i, '/brand-logos/brands/apple.png'],
  [/\bdell\b|latitude|optiplex|poweredge/i, '/brand-logos/brands/dell.png'],
  [/\bhp\b|probook|elitebook|laserjet/i, '/brand-logos/brands/hp.png'],
  [/lenovo|thinkpad|ideapad/i, '/brand-logos/brands/lenovo.png'],
  [/asus|zenbook|rog/i, '/brand-logos/brands/asus.png'],
  [/acer|aspire|nitro/i, '/brand-logos/brands/acer.png'],
  [/samsung|galaxy/i, '/brand-logos/brands/samsung.png'],
  [/\blg\b/i, '/brand-logos/brands/lg.png'],
  [/microsoft|windows|office\s*365|azure|teams/i, '/brand-logos/brands/microsoft.png'],
  [/outlook|hotmail|office365/i, '/brand-logos/brands/outlook.png'],
  [/adobe|photoshop|illustrator|acrobat/i, '/brand-logos/brands/adobe.png'],
  [/figma/i, '/brand-logos/brands/figma.png'],
  [/slack/i, '/brand-logos/brands/slack.png'],
  [/zoom/i, '/brand-logos/brands/zoom.png'],
  [/notion/i, '/brand-logos/brands/notion.png'],
  [/cloudflare/i, '/brand-logos/brands/cloudflare.png'],
  [/\baws\b|amazon/i, '/brand-logos/brands/aws.png'],
  [/cisco/i, '/brand-logos/brands/cisco.png'],
  [/canon/i, '/brand-logos/brands/canon.png'],
  [/jetbrains|intellij|webstorm|pycharm/i, '/brand-logos/brands/jetbrains.png'],
  [/shopee/i, '/brand-logos/brands/shopee.png'],
  [/tiktok/i, '/brand-logos/brands/tiktok.png'],
  [/lazada/i, '/brand-logos/brands/lazada.png'],
  [/\bfpt\b/i, '/brand-logos/brands/fpt.png'],
  [/thuế|thuedientu|gdt|cơ quan thuế|tổng cục thuế/i, '/brand-logos/brands/gdt.png'],
  [/zoho/i, '/brand-logos/brands/zoho.png'],
  [/sendgrid/i, '/brand-logos/brands/sendgrid.png'],
  [/vnpost|bưu điện/i, '/brand-logos/brands/vnpost.png'],
  [/\bghn\b|giao hàng nhanh/i, '/brand-logos/brands/ghn.png'],
  [/\bghtk\b|giao hàng tiết kiệm/i, '/brand-logos/brands/ghtk.png'],
];

export function getBankLogoUrl(nameOrCode?: string | null): string | null {
  const clean = String(nameOrCode || '').trim();
  if (!clean) return null;
  for (const [pattern, url] of BANK_LOGO_MAP) {
    if (pattern.test(clean)) return publicAsset(url);
  }
  return null;
}

export function getBrandLogoUrl(brandKey?: string | null): string | null {
  const clean = String(brandKey || '').trim();
  if (!clean) return null;
  for (const [pattern, url] of BRAND_LOGO_MAP) {
    if (pattern.test(clean)) return publicAsset(url);
  }
  return null;
}

/** Borderless, clean bank/wallet logo image with automatic error guard (never shows broken img icon) */
export const BankLogoBadge: React.FC<{
  name?: string | null;
  width?: number;
  height?: number;
}> = ({ name, width = 34, height = 22 }) => {
  const [failed, setFailed] = useState(false);
  const url = getBankLogoUrl(name);
  if (!url || failed) return null;
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        width,
        height,
        flexShrink: 0,
        overflow: 'hidden',
      }}
    >
      <img
        src={url}
        alt=""
        loading="lazy"
        onError={() => setFailed(true)}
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

/** Borderless, clean brand logo image with automatic error guard */
export const BrandLogoBadge: React.FC<{
  brand?: string | null;
  size?: number;
}> = ({ brand, size = 18 }) => {
  const [failed, setFailed] = useState(false);
  const url = getBrandLogoUrl(brand);
  if (!url || failed) return null;
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        width: size,
        height: size,
        flexShrink: 0,
        overflow: 'hidden',
      }}
    >
      <img
        src={url}
        alt=""
        loading="lazy"
        onError={() => setFailed(true)}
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

export function getAnyLogoUrl(text?: string | null): string | null {
  return getBankLogoUrl(text) || getBrandLogoUrl(text);
}

/** Auto-detects ANY bank, payment gateway, e-invoice/CA, AI, tech/SaaS, or social logo from text */
export const AutoBrandBadge: React.FC<{
  text?: string | null;
  size?: number;
}> = ({ text, size = 18 }) => {
  const [failed, setFailed] = useState(false);
  const bankUrl = getBankLogoUrl(text);
  const brandUrl = bankUrl ? null : getBrandLogoUrl(text);
  const url = bankUrl || brandUrl;
  if (!url || failed) return null;
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        width: bankUrl ? Math.round(size * 1.45) : size,
        height: size,
        flexShrink: 0,
        overflow: 'hidden',
      }}
    >
      <img
        src={url}
        alt=""
        loading="lazy"
        onError={() => setFailed(true)}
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

/** Real website logo badge for bookmarks, quick-dial tiles, and integrations */
export const SiteFaviconBadge: React.FC<{
  url: string;
  size?: number;
  fallback?: React.ReactNode;
}> = ({ url, size = 20, fallback }) => {
  const [failed, setFailed] = useState(false);
  const localMatch = getBrandLogoUrl(url);
  let hostname = '';
  try {
    hostname = new URL(url).hostname;
  } catch {
    hostname = '';
  }
  const src = localMatch || (hostname ? `https://www.google.com/s2/favicons?domain=${encodeURIComponent(hostname)}&sz=64` : '');
  if (!src || failed) {
    return <>{fallback || null}</>;
  }
  return (
    <img
      src={src}
      alt=""
      width={size}
      height={size}
      loading="lazy"
      onError={() => setFailed(true)}
      style={{
        width: size,
        height: size,
        objectFit: 'contain',
        display: 'block',
        flexShrink: 0,
        borderRadius: 4,
      }}
    />
  );
};
