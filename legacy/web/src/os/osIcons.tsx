import React from 'react';

export type OsAppIconId =
  | 'kiyovn'
  | 'dashboard'
  | 'files'
  | 'finance'
  | 'hr'
  | 'attendance'
  | 'crm'
  | 'assets'
  | 'plans'
  | 'workflows'
  | 'operations'
  | 'documents'
  | 'chat'
  | 'ai'
  | 'reports'
  | 'admin'
  | 'settings'
  | 'business'
  | 'insurance'
  | 'meeting-rooms'
  | 'services'
  | 'tickets'
  | 'digisig'
  | 'notifications'
  | 'emp-home'
  | 'emp-profile'
  | 'emp-payslip'
  | 'emp-contracts'
  | 'emp-leaves'
  | 'emp-overtime'
  | 'emp-proposals';

export type OsFileIconKind =
  | 'this-pc'
  | 'quick-access'
  | 'drive'
  | 'drive-shared'
  | 'folder'
  | 'folder-system'
  | 'folder-docs'
  | 'folder-media'
  | 'folder-sheets'
  | 'pdf'
  | 'word'
  | 'excel'
  | 'image'
  | 'video'
  | 'zip'
  | 'code'
  | 'file';

interface AppIconProps {
  iconId: OsAppIconId | string;
  size?: number;
  className?: string;
  style?: React.CSSProperties;
}

/**
 * Fluent Design 2 / macOS-grade squircle base with top specular rim & soft gloss
 */
const SquirclePlate: React.FC<{
  gradId: string;
  c1: string;
  c2: string;
  c3?: string;
  glossId: string;
}> = ({ gradId, c1, c2, c3, glossId }) => (
  <>
    <defs>
      <linearGradient id={gradId} x1="4" y1="3" x2="44" y2="45" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor={c1} />
        {c3 ? (
          <>
            <stop offset="52%" stopColor={c2} />
            <stop offset="100%" stopColor={c3} />
          </>
        ) : (
          <stop offset="100%" stopColor={c2} />
        )}
      </linearGradient>
      <linearGradient id={glossId} x1="24" y1="3" x2="24" y2="26" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.34" />
        <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
      </linearGradient>
    </defs>
    <rect x="3" y="3" width="42" height="42" rx="12" fill={`url(#${gradId})`} />
    <rect x="3.75" y="3.75" width="40.5" height="40.5" rx="11.25" stroke="#FFFFFF" strokeOpacity="0.28" strokeWidth="1.5" />
    <path d="M15 4H33C39 4 44 9 44 15V20C36 24 12 24 4 20V15C4 9 9 4 15 4Z" fill={`url(#${glossId})`} />
  </>
);

export const OsAppIcon: React.FC<AppIconProps> = ({ iconId, size = 40, className, style }) => {
  const reactUid = React.useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const uid = (prefix: string) => `os_ico_${prefix}_${reactUid}`;
  const baseProps = {
    width: size,
    height: size,
    viewBox: '0 0 48 48',
    fill: 'none',
    xmlns: 'http://www.w3.org/2000/svg',
    className,
    style: {
      display: 'block',
      flexShrink: 0,
      filter: 'drop-shadow(0 3px 6px rgba(15, 23, 42, 0.16))',
      ...style,
    },
    'aria-hidden': true as const,
  };

  switch (iconId) {
    case 'kiyovn':
      return (
        <svg {...baseProps}>
          <defs>
            <linearGradient id={uid('k1')} x1="4" y1="4" x2="22" y2="22" gradientUnits="userSpaceOnUse">
              <stop stopColor="#5EEAD4" />
              <stop offset="1" stopColor="#0D9488" />
            </linearGradient>
            <linearGradient id={uid('k2')} x1="26" y1="4" x2="44" y2="22" gradientUnits="userSpaceOnUse">
              <stop stopColor="#38BDF8" />
              <stop offset="1" stopColor="#0284C7" />
            </linearGradient>
            <linearGradient id={uid('k3')} x1="4" y1="26" x2="22" y2="44" gradientUnits="userSpaceOnUse">
              <stop stopColor="#14B8A6" />
              <stop offset="1" stopColor="#0F766E" />
            </linearGradient>
            <linearGradient id={uid('k4')} x1="26" y1="26" x2="44" y2="44" gradientUnits="userSpaceOnUse">
              <stop stopColor="#2DD4BF" />
              <stop offset="1" stopColor="#0369A1" />
            </linearGradient>
          </defs>
          <rect x="4" y="4" width="18.5" height="18.5" rx="5" fill={`url(#${uid('k1')})`} />
          <rect x="25.5" y="4" width="18.5" height="18.5" rx="5" fill={`url(#${uid('k2')})`} />
          <rect x="4" y="25.5" width="18.5" height="18.5" rx="5" fill={`url(#${uid('k3')})`} />
          <rect x="25.5" y="25.5" width="18.5" height="18.5" rx="5" fill={`url(#${uid('k4')})`} />
          <rect x="4.6" y="4.6" width="17.3" height="17.3" rx="4.4" stroke="#FFFFFF" strokeOpacity="0.32" strokeWidth="1.2" />
          <rect x="26.1" y="4.6" width="17.3" height="17.3" rx="4.4" stroke="#FFFFFF" strokeOpacity="0.32" strokeWidth="1.2" />
        </svg>
      );

    case 'files':
      return (
        <svg {...baseProps}>
          <defs>
            <linearGradient id={uid('fb')} x1="6" y1="7" x2="40" y2="38" gradientUnits="userSpaceOnUse">
              <stop stopColor="#F59E0B" />
              <stop offset="1" stopColor="#B45309" />
            </linearGradient>
            <linearGradient id={uid('ff')} x1="4" y1="15" x2="44" y2="43" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#FDE68A" />
              <stop offset="35%" stopColor="#FBBF24" />
              <stop offset="100%" stopColor="#D97706" />
            </linearGradient>
            <linearGradient id={uid('fp')} x1="12" y1="11" x2="36" y2="23" gradientUnits="userSpaceOnUse">
              <stop stopColor="#FFFFFF" />
              <stop offset="1" stopColor="#E2E8F0" />
            </linearGradient>
          </defs>
          <path d="M5 13.5C5 10.4624 7.46243 8 10.5 8H18.2C19.7 8 21.1 8.7 22 9.9L24.2 12.7H37.5C40.5376 12.7 43 15.1624 43 18.2V36C43 39.0376 40.5376 41.5 37.5 41.5H10.5C7.46243 41.5 5 39.0376 5 36V13.5Z" fill={`url(#${uid('fb')})`} />
          <rect x="9.5" y="12.5" width="29" height="13" rx="3" fill={`url(#${uid('fp')})`} />
          <rect x="13" y="15.5" width="12" height="2" rx="1" fill="#009688" fillOpacity="0.65" />
          <rect x="3.5" y="17.5" width="41" height="24.5" rx="5.5" fill={`url(#${uid('ff')})`} />
          <rect x="4.25" y="18.25" width="39.5" height="23" rx="4.75" stroke="#FFFFFF" strokeOpacity="0.4" strokeWidth="1.4" />
          <rect x="16" y="27" width="16" height="3.2" rx="1.6" fill="#FFFFFF" fillOpacity="0.88" />
          <rect x="19.5" y="33" width="9" height="2.4" rx="1.2" fill="#92400E" fillOpacity="0.35" />
        </svg>
      );

    case 'dashboard':
    case 'emp-home':
      return (
        <svg {...baseProps}>
          <SquirclePlate gradId={uid('db')} glossId={uid('dbg')} c1="#2DD4BF" c2="#009688" c3="#0F766E" />
          <rect x="10.5" y="11" width="11.5" height="11" rx="3.2" fill="#FFFFFF" fillOpacity="0.96" />
          <rect x="25.5" y="11" width="12" height="16.5" rx="3.2" fill="#CCFBF1" fillOpacity="0.92" />
          <rect x="10.5" y="25.5" width="11.5" height="11.5" rx="3.2" fill="#99F6E4" fillOpacity="0.88" />
          <rect x="25.5" y="30.8" width="12" height="6.2" rx="2.6" fill="#FFFFFF" fillOpacity="0.96" />
        </svg>
      );

    case 'finance':
    case 'emp-payslip':
      return (
        <svg {...baseProps}>
          <SquirclePlate gradId={uid('fin')} glossId={uid('fing')} c1="#34D399" c2="#059669" c3="#065F46" />
          <rect x="9.5" y="13" width="29" height="21" rx="4.5" fill="#FFFFFF" fillOpacity="0.2" stroke="#FFFFFF" strokeOpacity="0.45" strokeWidth="1.3" />
          <rect x="9.5" y="18" width="29" height="4.2" fill="#064E3B" fillOpacity="0.35" />
          <rect x="13" y="26.5" width="10" height="3" rx="1.5" fill="#D1FAE5" />
          <circle cx="33.5" cy="31" r="8.5" fill="#FDE047" stroke="#FFFFFF" strokeWidth="1.8" />
          <path d="M33.5 26.2V35.8M35.8 28.6C35.8 27.6 34.7 27.1 33.5 27.1C32.2 27.1 31.3 27.7 31.3 28.6C31.3 29.7 32.3 30.1 33.6 30.4C35 30.8 36 31.3 36 32.5C36 33.7 34.9 34.5 33.4 34.5C32 34.5 31.1 33.8 31 32.8" stroke="#92400E" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
      );

    case 'hr':
    case 'emp-profile':
      return (
        <svg {...baseProps}>
          <SquirclePlate gradId={uid('hr')} glossId={uid('hrg')} c1="#38BDF8" c2="#0284C7" c3="#0369A1" />
          <circle cx="20.5" cy="18.5" r="5.4" fill="#FFFFFF" />
          <path d="M11 35C11.4 29.8 15.2 26.8 20.5 26.8C25.8 26.8 29.6 29.8 30 35" fill="#FFFFFF" fillOpacity="0.95" />
          <circle cx="31.5" cy="20" r="3.9" fill="#BAE6FD" />
          <path d="M30.5 27C34.5 27.3 37.3 29.6 37.8 34H31.5" stroke="#BAE6FD" strokeWidth="2.8" strokeLinecap="round" />
        </svg>
      );

    case 'insurance':
      return (
        <svg {...baseProps}>
          <SquirclePlate gradId={uid('ins')} glossId={uid('insg')} c1="#34D399" c2="#0D9488" c3="#0F766E" />
          <path d="M24 10.5L35.5 14.8V23.8C35.5 31 30.7 36.2 24 38.5C17.3 36.2 12.5 31 12.5 23.8V14.8L24 10.5Z" fill="#FFFFFF" fillOpacity="0.95" />
          <path d="M24 18.5V29.5M18.5 24H29.5" stroke="#009688" strokeWidth="3.2" strokeLinecap="round" />
        </svg>
      );

    case 'attendance':
    case 'emp-leaves':
    case 'emp-overtime':
      return (
        <svg {...baseProps}>
          <SquirclePlate gradId={uid('att')} glossId={uid('attg')} c1="#2DD4BF" c2="#0D9488" c3="#115E59" />
          <circle cx="24" cy="24" r="13.5" fill="#FFFFFF" fillOpacity="0.96" />
          <path d="M24 15.5V24L30 27.5" stroke="#0F766E" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="24" cy="24" r="2.2" fill="#009688" />
        </svg>
      );

    case 'crm':
      return (
        <svg {...baseProps}>
          <SquirclePlate gradId={uid('crm')} glossId={uid('crmg')} c1="#FB923C" c2="#F97316" c3="#C2410C" />
          <rect x="10.5" y="13.5" width="27" height="21" rx="5" fill="#FFFFFF" fillOpacity="0.22" />
          <circle cx="18.5" cy="20" r="3.8" fill="#FFFFFF" />
          <circle cx="29.5" cy="20" r="3.8" fill="#FFEDD5" />
          <path d="M12.8 32.5C13.8 28.2 17.8 26.2 24 26.2C30.2 26.2 34.2 28.2 35.2 32.5" stroke="#FFFFFF" strokeWidth="3" strokeLinecap="round" />
        </svg>
      );

    case 'assets':
      return (
        <svg {...baseProps}>
          <SquirclePlate gradId={uid('ast')} glossId={uid('astg')} c1="#64748B" c2="#334155" c3="#1E293B" />
          <rect x="11" y="12.5" width="26" height="17" rx="3.2" fill="#14B8A6" stroke="#FFFFFF" strokeWidth="2" />
          <path d="M15 24L20.5 19L25.5 22.5L32.5 16.5" stroke="#CCFBF1" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          <rect x="20.5" y="29.5" width="7" height="4" fill="#CBD5E1" />
          <path d="M12 35H36" stroke="#F1F5F9" strokeWidth="3" strokeLinecap="round" />
        </svg>
      );

    case 'plans':
      return (
        <svg {...baseProps}>
          <SquirclePlate gradId={uid('pln')} glossId={uid('plng')} c1="#60A5FA" c2="#2563EB" c3="#1D4ED8" />
          <rect x="10.5" y="13" width="27" height="24" rx="4.5" fill="#FFFFFF" fillOpacity="0.96" />
          <path d="M10.5 17.5C10.5 15 12.5 13 15 13H33C35.5 13 37.5 15 37.5 17.5V20H10.5V17.5Z" fill="#1D4ED8" fillOpacity="0.22" />
          <rect x="16" y="9.5" width="3.2" height="6.5" rx="1.6" fill="#FFFFFF" />
          <rect x="28.8" y="9.5" width="3.2" height="6.5" rx="1.6" fill="#FFFFFF" />
          <path d="M17.5 28L22 32.2L31 23.5" stroke="#009688" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );

    case 'workflows':
    case 'emp-proposals':
      return (
        <svg {...baseProps}>
          <SquirclePlate gradId={uid('wf')} glossId={uid('wfg')} c1="#A78BFA" c2="#7C3AED" c3="#5B21B6" />
          <path d="M16 17H32M16 17L24 32M32 17L24 32" stroke="#EDE9FE" strokeWidth="2.4" strokeLinecap="round" />
          <circle cx="16" cy="17" r="4.4" fill="#FFFFFF" />
          <circle cx="32" cy="17" r="4.4" fill="#DDD6FE" />
          <circle cx="24" cy="32" r="4.6" fill="#FFFFFF" />
        </svg>
      );

    case 'operations':
    case 'meeting-rooms':
    case 'services':
    case 'tickets':
      return (
        <svg {...baseProps}>
          <SquirclePlate gradId={uid('ops')} glossId={uid('opsg')} c1="#FBBF24" c2="#F59E0B" c3="#B45309" />
          <path d="M14.5 24.5V22C14.5 16.8 18.8 12.5 24 12.5C29.2 12.5 33.5 16.8 33.5 22V24.5" stroke="#FFFFFF" strokeWidth="3" strokeLinecap="round" />
          <rect x="11.5" y="22.5" width="5.8" height="10" rx="2.9" fill="#FFFFFF" />
          <rect x="30.7" y="22.5" width="5.8" height="10" rx="2.9" fill="#FEF3C7" />
          <path d="M33.5 32.5C33.5 35 31 36.5 27 36.5H24" stroke="#FFFFFF" strokeWidth="2.4" strokeLinecap="round" />
        </svg>
      );

    case 'documents':
    case 'business':
    case 'digisig':
    case 'emp-contracts':
      return (
        <svg {...baseProps}>
          <SquirclePlate gradId={uid('doc')} glossId={uid('docg')} c1="#38BDF8" c2="#0284C7" c3="#075985" />
          <path d="M13.5 10.5C13.5 9.4 14.4 8.5 15.5 8.5H27.5L35 16V37C35 38.1 34.1 39 33 39H15.5C14.4 39 13.5 38.1 13.5 37V10.5Z" fill="#FFFFFF" fillOpacity="0.96" />
          <path d="M27.5 8.5V16H35" fill="#BAE6FD" />
          <rect x="17.5" y="20" width="13" height="2.4" rx="1.2" fill="#0284C7" fillOpacity="0.6" />
          <rect x="17.5" y="25.5" width="9.5" height="2.4" rx="1.2" fill="#94A3B8" />
          <circle cx="33.5" cy="33.5" r="7.2" fill="#F59E0B" stroke="#FFFFFF" strokeWidth="1.8" />
          <path d="M30.8 33.5L32.8 35.5L36.5 31.8" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );

    case 'chat':
      return (
        <svg {...baseProps}>
          <SquirclePlate gradId={uid('cht')} glossId={uid('chtg')} c1="#2DD4BF" c2="#06B6D4" c3="#0284C7" />
          <path d="M12 18C12 14.9 14.5 12.5 17.5 12.5H30.5C33.5 12.5 36 14.9 36 18V26C36 29.1 33.5 31.5 30.5 31.5H22L15.5 36.5V31.5H17.5C14.5 31.5 12 29.1 12 26V18Z" fill="#FFFFFF" fillOpacity="0.97" />
          <circle cx="19" cy="22" r="2.1" fill="#009688" />
          <circle cx="24" cy="22" r="2.1" fill="#06B6D4" />
          <circle cx="29" cy="22" r="2.1" fill="#0284C7" />
        </svg>
      );

    case 'ai':
      return (
        <svg {...baseProps}>
          <SquirclePlate gradId={uid('ai')} glossId={uid('aig')} c1="#0F766E" c2="#009688" c3="#06B6D4" />
          <path d="M24 10L27.6 20.4L38 24L27.6 27.6L24 38L20.4 27.6L10 24L20.4 20.4L24 10Z" fill="#FFFFFF" />
          <circle cx="34.5" cy="13.5" r="2.4" fill="#99F6E4" />
          <circle cx="13.5" cy="34.5" r="1.9" fill="#CCFBF1" />
        </svg>
      );

    case 'reports':
      return (
        <svg {...baseProps}>
          <SquirclePlate gradId={uid('rpt')} glossId={uid('rptg')} c1="#14B8A6" c2="#0F766E" c3="#134E4A" />
          <rect x="11.5" y="24" width="6" height="12.5" rx="2.2" fill="#99F6E4" />
          <rect x="21" y="17.5" width="6" height="19" rx="2.2" fill="#FDE047" />
          <rect x="30.5" y="12" width="6" height="24.5" rx="2.2" fill="#FFFFFF" />
        </svg>
      );

    case 'admin':
      return (
        <svg {...baseProps}>
          <SquirclePlate gradId={uid('adm')} glossId={uid('admg')} c1="#475569" c2="#334155" c3="#0F172A" />
          <path d="M24 10.5L35 14.8V23.5C35 30.2 30.4 35.6 24 37.8C17.6 35.6 13 30.2 13 23.5V14.8L24 10.5Z" fill="#14B8A6" />
          <path d="M19.5 23.8L22.5 26.8L29 20.3" stroke="#FFFFFF" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );

    case 'notifications':
      return (
        <svg {...baseProps}>
          <SquirclePlate gradId={uid('ntf')} glossId={uid('ntfg')} c1="#FB923C" c2="#EF4444" c3="#B91C1C" />
          <path d="M24 12C19.6 12 16 15.6 16 20V25.5L13.5 29.5H34.5L32 25.5V20C32 15.6 28.4 12 24 12Z" fill="#FFFFFF" />
          <path d="M21 32.5C21.6 34.1 22.7 35 24 35C25.3 35 26.4 34.1 27 32.5" stroke="#FEF3C7" strokeWidth="2.6" strokeLinecap="round" />
        </svg>
      );

    case 'settings':
    default:
      return (
        <svg {...baseProps}>
          <SquirclePlate gradId={uid('stg')} glossId={uid('stgg')} c1="#64748B" c2="#334155" c3="#0F766E" />
          <circle cx="24" cy="24" r="9.5" stroke="#FFFFFF" strokeWidth="4.2" />
          <circle cx="24" cy="24" r="3.4" fill="#99F6E4" />
          <rect x="22" y="9" width="4" height="4.8" rx="1.5" fill="#FFFFFF" />
          <rect x="22" y="34.2" width="4" height="4.8" rx="1.5" fill="#FFFFFF" />
          <rect x="9" y="22" width="4.8" height="4" rx="1.5" fill="#FFFFFF" />
          <rect x="34.2" y="22" width="4.8" height="4" rx="1.5" fill="#FFFFFF" />
          <rect x="13" y="13" width="4.4" height="4.4" rx="1.4" transform="rotate(45 15.2 15.2)" fill="#CCFBF1" />
          <rect x="30.6" y="30.6" width="4.4" height="4.4" rx="1.4" transform="rotate(45 32.8 32.8)" fill="#CCFBF1" />
          <rect x="30.6" y="13" width="4.4" height="4.4" rx="1.4" transform="rotate(45 32.8 15.2)" fill="#CCFBF1" />
          <rect x="13" y="30.6" width="4.4" height="4.4" rx="1.4" transform="rotate(45 15.2 32.8)" fill="#CCFBF1" />
        </svg>
      );
  }
};

export const OsFileIcon: React.FC<{ kind: OsFileIconKind; size?: number; style?: React.CSSProperties }> = ({
  kind,
  size = 36,
  style,
}) => {
  const reactUid = React.useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const uid = (p: string) => `os_fi_${p}_${reactUid}`;
  const baseProps = {
    width: size,
    height: size,
    viewBox: '0 0 48 48',
    fill: 'none',
    xmlns: 'http://www.w3.org/2000/svg',
    style: {
      display: 'block',
      flexShrink: 0,
      filter: 'drop-shadow(0 2px 4px rgba(15, 23, 42, 0.14))',
      ...style,
    },
    'aria-hidden': true as const,
  };

  switch (kind) {
    case 'this-pc':
      return (
        <svg {...baseProps}>
          <defs>
            <linearGradient id={uid('pc')} x1="6" y1="8" x2="42" y2="33" gradientUnits="userSpaceOnUse">
              <stop stopColor="#2DD4BF" />
              <stop offset="1" stopColor="#0284C7" />
            </linearGradient>
          </defs>
          <rect x="4.5" y="7" width="39" height="27" rx="4.5" fill="#1E293B" />
          <rect x="7" y="9.5" width="34" height="22" rx="2.5" fill={`url(#${uid('pc')})`} />
          <path d="M7 26L18 18L26 23.5L35 15L41 21V31.5H7V26Z" fill="#0F766E" fillOpacity="0.45" />
          <rect x="20" y="34" width="8" height="4" fill="#64748B" />
          <rect x="13" y="38" width="22" height="3" rx="1.5" fill="#475569" />
        </svg>
      );

    case 'quick-access':
      return (
        <svg {...baseProps}>
          <path d="M24 6L29.1 16.4L40.6 18.1L32.3 26.2L34.2 37.6L24 32.2L13.8 37.6L15.7 26.2L7.4 18.1L18.9 16.4L24 6Z" fill="#FBBF24" stroke="#D97706" strokeWidth="1.5" strokeLinejoin="round" />
        </svg>
      );

    case 'drive':
    case 'drive-shared':
      return (
        <svg {...baseProps}>
          <defs>
            <linearGradient id={uid('dr')} x1="6" y1="12" x2="42" y2="38" gradientUnits="userSpaceOnUse">
              <stop stopColor={kind === 'drive-shared' ? '#38BDF8' : '#64748B'} />
              <stop offset="1" stopColor={kind === 'drive-shared' ? '#0369A1' : '#1E293B'} />
            </linearGradient>
          </defs>
          <rect x="5" y="13" width="38" height="24" rx="5.5" fill={`url(#${uid('dr')})`} />
          <rect x="5" y="25" width="38" height="12" rx="4.5" fill="#0F172A" fillOpacity="0.42" />
          <rect x="10" y="17.5" width="16" height="2.8" rx="1.4" fill="#CBD5E1" fillOpacity="0.8" />
          <circle cx="36" cy="31" r="2.6" fill="#2DD4BF" />
          <rect x="10" y="29.8" width="15" height="2.4" rx="1.2" fill="#94A3B8" fillOpacity="0.7" />
        </svg>
      );

    case 'folder':
    case 'folder-docs':
    case 'folder-media':
    case 'folder-sheets':
    case 'folder-system': {
      const palette =
        kind === 'folder-system'
          ? { back: '#0F766E', f1: '#5EEAD4', f2: '#0D9488', bar: '#CCFBF1' }
          : kind === 'folder-docs'
            ? { back: '#0369A1', f1: '#7DD3FC', f2: '#0284C7', bar: '#E0F2FE' }
            : kind === 'folder-media'
              ? { back: '#6D28D9', f1: '#C4B5FD', f2: '#7C3AED', bar: '#EDE9FE' }
              : kind === 'folder-sheets'
                ? { back: '#15803D', f1: '#86EFAC', f2: '#16A34A', bar: '#DCFCE7' }
                : { back: '#B45309', f1: '#FDE68A', f2: '#F59E0B', bar: '#FEF3C7' };
      return (
        <svg {...baseProps}>
          <defs>
            <linearGradient id={uid('fg')} x1="4" y1="16" x2="44" y2="41" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor={palette.f1} />
              <stop offset="100%" stopColor={palette.f2} />
            </linearGradient>
          </defs>
          <path d="M5 13C5 10.5 7 8.5 9.5 8.5H18.2C19.5 8.5 20.8 9.1 21.6 10.2L23.6 12.6H38.5C41 12.6 43 14.6 43 17.1V35.5C43 38 41 40 38.5 40H9.5C7 40 5 38 5 35.5V13Z" fill={palette.back} />
          <rect x="9.5" y="13" width="29" height="9.5" rx="2.5" fill="#FFFFFF" fillOpacity="0.92" />
          <rect x="4" y="17" width="40" height="23.5" rx="4.5" fill={`url(#${uid('fg')})`} />
          <rect x="4.6" y="17.6" width="38.8" height="22.3" rx="4" stroke="#FFFFFF" strokeOpacity="0.35" strokeWidth="1.2" />
          <rect x="15" y="26.5" width="18" height="2.8" rx="1.4" fill={palette.bar} fillOpacity="0.9" />
        </svg>
      );
    }

    case 'pdf':
      return (
        <svg {...baseProps}>
          <path d="M9.5 6C9.5 4.9 10.4 4 11.5 4H29L38.5 13.5V42C38.5 43.1 37.6 44 36.5 44H11.5C10.4 44 9.5 43.1 9.5 42V6Z" fill="#E11D48" />
          <path d="M29 4V13.5H38.5" fill="#FDA4AF" />
          <rect x="13.5" y="25" width="21" height="10" rx="2.5" fill="#FFFFFF" />
          <text x="24" y="33" textAnchor="middle" fill="#BE123C" fontSize="8.5" fontFamily="sans-serif">PDF</text>
        </svg>
      );

    case 'word':
      return (
        <svg {...baseProps}>
          <path d="M9.5 6C9.5 4.9 10.4 4 11.5 4H29L38.5 13.5V42C38.5 43.1 37.6 44 36.5 44H11.5C10.4 44 9.5 43.1 9.5 42V6Z" fill="#2563EB" />
          <path d="M29 4V13.5H38.5" fill="#93C5FD" />
          <rect x="14" y="19" width="20" height="2.4" rx="1.2" fill="#FFFFFF" />
          <rect x="14" y="25" width="16" height="2.4" rx="1.2" fill="#DBEAFE" />
          <rect x="14" y="31" width="18" height="2.4" rx="1.2" fill="#DBEAFE" />
        </svg>
      );

    case 'excel':
      return (
        <svg {...baseProps}>
          <path d="M9.5 6C9.5 4.9 10.4 4 11.5 4H29L38.5 13.5V42C38.5 43.1 37.6 44 36.5 44H11.5C10.4 44 9.5 43.1 9.5 42V6Z" fill="#16A34A" />
          <path d="M29 4V13.5H38.5" fill="#86EFAC" />
          <rect x="14" y="20" width="20" height="15" rx="2" fill="#FFFFFF" fillOpacity="0.96" />
          <path d="M14 25H34M14 30H34M22 20V35" stroke="#16A34A" strokeWidth="1.8" />
        </svg>
      );

    case 'image':
      return (
        <svg {...baseProps}>
          <rect x="6" y="8" width="36" height="32" rx="6.5" fill="#7C3AED" />
          <circle cx="17" cy="18" r="3.5" fill="#FDE047" />
          <path d="M10 35L19 25L26 31L32 24L38 35H10Z" fill="#DDD6FE" />
        </svg>
      );

    case 'video':
      return (
        <svg {...baseProps}>
          <rect x="6" y="8" width="36" height="32" rx="6.5" fill="#0D9488" />
          <path d="M20 17L32 24L20 31V17Z" fill="#FFFFFF" />
        </svg>
      );

    case 'zip':
      return (
        <svg {...baseProps}>
          <path d="M9.5 6C9.5 4.9 10.4 4 11.5 4H29L38.5 13.5V42C38.5 43.1 37.6 44 36.5 44H11.5C10.4 44 9.5 43.1 9.5 42V6Z" fill="#D97706" />
          <path d="M29 4V13.5H38.5" fill="#FDE68A" />
          <rect x="21" y="14" width="6" height="22" rx="2" fill="#FEF3C7" />
          <rect x="22.5" y="18" width="3" height="3" fill="#B45309" />
          <rect x="22.5" y="24" width="3" height="3" fill="#B45309" />
          <rect x="22.5" y="30" width="3" height="3" fill="#B45309" />
        </svg>
      );

    case 'code':
      return (
        <svg {...baseProps}>
          <path d="M9.5 6C9.5 4.9 10.4 4 11.5 4H29L38.5 13.5V42C38.5 43.1 37.6 44 36.5 44H11.5C10.4 44 9.5 43.1 9.5 42V6Z" fill="#0F766E" />
          <path d="M29 4V13.5H38.5" fill="#99F6E4" />
          <path d="M19 23L15 27L19 31M29 23L33 27L29 31M25.5 21.5L22.5 32.5" stroke="#FFFFFF" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );

    case 'file':
    default:
      return (
        <svg {...baseProps}>
          <path d="M9.5 6C9.5 4.9 10.4 4 11.5 4H29L38.5 13.5V42C38.5 43.1 37.6 44 36.5 44H11.5C10.4 44 9.5 43.1 9.5 42V6Z" fill="#64748B" />
          <path d="M29 4V13.5H38.5" fill="#CBD5E1" />
          <rect x="15" y="20" width="18" height="2.4" rx="1.2" fill="#FFFFFF" />
          <rect x="15" y="26" width="14" height="2.4" rx="1.2" fill="#E2E8F0" />
          <rect x="15" y="32" width="16" height="2.4" rx="1.2" fill="#E2E8F0" />
        </svg>
      );
  }
};

export function inferOsFileIconKind(name: string, type: 'dir' | 'file', isSystem?: boolean): OsFileIconKind {
  if (type === 'dir') {
    return isSystem ? 'folder-system' : 'folder';
  }
  const ext = (name || '').split('.').pop()?.toLowerCase() || '';
  if (ext === 'pdf') return 'pdf';
  if (['doc', 'docx', 'rtf'].includes(ext)) return 'word';
  if (['xls', 'xlsx', 'csv'].includes(ext)) return 'excel';
  if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp'].includes(ext)) return 'image';
  if (['mp4', 'webm', 'mov', 'avi', 'mkv'].includes(ext)) return 'video';
  if (['zip', 'rar', '7z', 'tar', 'gz'].includes(ext)) return 'zip';
  if (['json', 'xml', 'yml', 'yaml', 'ts', 'tsx', 'js', 'jsx', 'html', 'css', 'md', 'txt', 'log', 'sql'].includes(ext)) return 'code';
  return 'file';
}
