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
    style: { display: 'block', flexShrink: 0, ...style },
    'aria-hidden': true as const,
  };

  switch (iconId) {
    case 'kiyovn':
      return (
        <svg {...baseProps}>
          <defs>
            <linearGradient id={uid('k1')} x1="4" y1="4" x2="22" y2="22" gradientUnits="userSpaceOnUse">
              <stop stopColor="#2DD4BF" />
              <stop offset="1" stopColor="#009688" />
            </linearGradient>
            <linearGradient id={uid('k2')} x1="26" y1="4" x2="44" y2="22" gradientUnits="userSpaceOnUse">
              <stop stopColor="#38BDF8" />
              <stop offset="1" stopColor="#0284C7" />
            </linearGradient>
            <linearGradient id={uid('k3')} x1="4" y1="26" x2="22" y2="44" gradientUnits="userSpaceOnUse">
              <stop stopColor="#0D9488" />
              <stop offset="1" stopColor="#0F766E" />
            </linearGradient>
            <linearGradient id={uid('k4')} x1="26" y1="26" x2="44" y2="44" gradientUnits="userSpaceOnUse">
              <stop stopColor="#14B8A6" />
              <stop offset="1" stopColor="#0369A1" />
            </linearGradient>
          </defs>
          <rect x="5" y="5" width="17" height="17" rx="4" fill={`url(#${uid('k1')})`} />
          <rect x="26" y="5" width="17" height="17" rx="4" fill={`url(#${uid('k2')})`} />
          <rect x="5" y="26" width="17" height="17" rx="4" fill={`url(#${uid('k3')})`} />
          <rect x="26" y="26" width="17" height="17" rx="4" fill={`url(#${uid('k4')})`} />
        </svg>
      );

    case 'files':
      return (
        <svg {...baseProps}>
          <defs>
            <linearGradient id={uid('fl_back')} x1="6" y1="8" x2="40" y2="38" gradientUnits="userSpaceOnUse">
              <stop stopColor="#FBBF24" />
              <stop offset="1" stopColor="#D97706" />
            </linearGradient>
            <linearGradient id={uid('fl_front')} x1="6" y1="16" x2="42" y2="42" gradientUnits="userSpaceOnUse">
              <stop stopColor="#FDE047" />
              <stop offset="0.55" stopColor="#F59E0B" />
              <stop offset="1" stopColor="#D97706" />
            </linearGradient>
            <linearGradient id={uid('fl_paper')} x1="12" y1="12" x2="36" y2="24" gradientUnits="userSpaceOnUse">
              <stop stopColor="#FFFFFF" />
              <stop offset="1" stopColor="#E0F2F1" />
            </linearGradient>
          </defs>
          <path d="M5 13C5 10.2386 7.23858 8 10 8H18.4C19.8 8 21.1 8.65 22 9.75L24.2 12.4H38C40.7614 12.4 43 14.6386 43 17.4V35C43 37.7614 40.7614 40 38 40H10C7.23858 40 5 37.7614 5 35V13Z" fill={`url(#${uid('fl_back')})`} />
          <rect x="10" y="13.5" width="28" height="12" rx="2.5" fill={`url(#${uid('fl_paper')})`} />
          <rect x="4" y="17.5" width="40" height="23.5" rx="4.5" fill={`url(#${uid('fl_front')})`} />
          <rect x="16" y="25.5" width="16" height="3.2" rx="1.6" fill="#FFFFFF" fillOpacity="0.88" />
          <rect x="19" y="31.5" width="10" height="2.4" rx="1.2" fill="#0F766E" fillOpacity="0.65" />
        </svg>
      );

    case 'dashboard':
    case 'emp-home':
      return (
        <svg {...baseProps}>
          <defs>
            <linearGradient id={uid('db')} x1="4" y1="4" x2="44" y2="44" gradientUnits="userSpaceOnUse">
              <stop stopColor="#2DD4BF" />
              <stop offset="1" stopColor="#0F766E" />
            </linearGradient>
          </defs>
          <rect x="4" y="4" width="40" height="40" rx="11" fill={`url(#${uid('db')})`} />
          <rect x="11" y="12" width="11" height="10" rx="2.5" fill="#FFFFFF" fillOpacity="0.92" />
          <rect x="26" y="12" width="11" height="15" rx="2.5" fill="#CCFBF1" />
          <rect x="11" y="26" width="11" height="10" rx="2.5" fill="#99F6E4" />
          <rect x="26" y="31" width="11" height="5" rx="2" fill="#FFFFFF" fillOpacity="0.92" />
        </svg>
      );

    case 'finance':
    case 'emp-payslip':
      return (
        <svg {...baseProps}>
          <defs>
            <linearGradient id={uid('fin')} x1="4" y1="4" x2="44" y2="44" gradientUnits="userSpaceOnUse">
              <stop stopColor="#10B981" />
              <stop offset="1" stopColor="#047857" />
            </linearGradient>
            <linearGradient id={uid('coin')} x1="25" y1="22" x2="41" y2="39" gradientUnits="userSpaceOnUse">
              <stop stopColor="#FDE047" />
              <stop offset="1" stopColor="#F59E0B" />
            </linearGradient>
          </defs>
          <rect x="4" y="8" width="36" height="28" rx="7" fill={`url(#${uid('fin')})`} />
          <rect x="4" y="15" width="36" height="5.5" fill="#065F46" fillOpacity="0.55" />
          <rect x="10" y="25" width="12" height="3.5" rx="1.75" fill="#A7F3D0" />
          <circle cx="34" cy="31" r="10" fill={`url(#${uid('coin')})`} stroke="#FFFFFF" strokeWidth="2" />
          <path d="M34 25.5V36.5M36.8 28.4C36.8 27.1 35.5 26.5 34 26.5C32.4 26.5 31.3 27.2 31.3 28.4C31.3 29.7 32.5 30.2 34.1 30.6C35.8 31 37 31.6 37 33.1C37 34.5 35.7 35.4 33.9 35.4C32.2 35.4 31.1 34.6 31 33.4" stroke="#92400E" strokeWidth="2" strokeLinecap="round" />
        </svg>
      );

    case 'hr':
    case 'emp-profile':
      return (
        <svg {...baseProps}>
          <defs>
            <linearGradient id={uid('hr')} x1="4" y1="4" x2="44" y2="44" gradientUnits="userSpaceOnUse">
              <stop stopColor="#38BDF8" />
              <stop offset="1" stopColor="#0284C7" />
            </linearGradient>
          </defs>
          <rect x="4" y="4" width="40" height="40" rx="11" fill={`url(#${uid('hr')})`} />
          <circle cx="20" cy="18.5" r="5.5" fill="#FFFFFF" />
          <path d="M10.5 34.5C10.5 29.8 14.5 26.5 20 26.5C25.5 26.5 29.5 29.8 29.5 34.5" stroke="#FFFFFF" strokeWidth="3.2" strokeLinecap="round" />
          <circle cx="31.5" cy="19.5" r="4" fill="#BAE6FD" />
          <path d="M31.5 26.5C35 26.8 37.8 29.1 38.2 33" stroke="#BAE6FD" strokeWidth="2.8" strokeLinecap="round" />
        </svg>
      );

    case 'insurance':
      return (
        <svg {...baseProps}>
          <defs>
            <linearGradient id={uid('ins')} x1="8" y1="4" x2="40" y2="44" gradientUnits="userSpaceOnUse">
              <stop stopColor="#34D399" />
              <stop offset="1" stopColor="#059669" />
            </linearGradient>
          </defs>
          <path d="M24 5L39 10.8V22.8C39 32.8 32.6 40.3 24 43.5C15.4 40.3 9 32.8 9 22.8V10.8L24 5Z" fill={`url(#${uid('ins')})`} />
          <path d="M24 16V30M17 23H31" stroke="#FFFFFF" strokeWidth="3.6" strokeLinecap="round" />
        </svg>
      );

    case 'attendance':
    case 'emp-leaves':
    case 'emp-overtime':
      return (
        <svg {...baseProps}>
          <defs>
            <linearGradient id={uid('att')} x1="4" y1="4" x2="44" y2="44" gradientUnits="userSpaceOnUse">
              <stop stopColor="#14B8A6" />
              <stop offset="1" stopColor="#0F766E" />
            </linearGradient>
          </defs>
          <circle cx="24" cy="24" r="20" fill={`url(#${uid('att')})`} />
          <circle cx="24" cy="24" r="14.5" fill="#FFFFFF" fillOpacity="0.95" />
          <path d="M24 14.5V24L30.5 27.5" stroke="#0F766E" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="24" cy="24" r="2.2" fill="#009688" />
        </svg>
      );

    case 'crm':
      return (
        <svg {...baseProps}>
          <defs>
            <linearGradient id={uid('crm')} x1="4" y1="4" x2="44" y2="44" gradientUnits="userSpaceOnUse">
              <stop stopColor="#FB923C" />
              <stop offset="1" stopColor="#EA580C" />
            </linearGradient>
          </defs>
          <rect x="4" y="4" width="40" height="40" rx="11" fill={`url(#${uid('crm')})`} />
          <circle cx="24" cy="24" r="11" fill="#FFFFFF" fillOpacity="0.22" />
          <circle cx="17" cy="19" r="3.8" fill="#FFFFFF" />
          <circle cx="31" cy="19" r="3.8" fill="#FFEDD5" />
          <path d="M12.5 32C13.5 27.5 18 25.5 24 25.5C30 25.5 34.5 27.5 35.5 32" stroke="#FFFFFF" strokeWidth="3.2" strokeLinecap="round" />
        </svg>
      );

    case 'assets':
      return (
        <svg {...baseProps}>
          <defs>
            <linearGradient id={uid('ast1')} x1="6" y1="6" x2="42" y2="42" gradientUnits="userSpaceOnUse">
              <stop stopColor="#64748B" />
              <stop offset="1" stopColor="#334155" />
            </linearGradient>
            <linearGradient id={uid('ast2')} x1="12" y1="14" x2="36" y2="30" gradientUnits="userSpaceOnUse">
              <stop stopColor="#2DD4BF" />
              <stop offset="1" stopColor="#0D9488" />
            </linearGradient>
          </defs>
          <rect x="4" y="4" width="40" height="40" rx="11" fill={`url(#${uid('ast1')})`} />
          <rect x="11" y="12" width="26" height="17" rx="3" fill={`url(#${uid('ast2')})`} stroke="#FFFFFF" strokeWidth="2" />
          <path d="M8 34.5H40" stroke="#E2E8F0" strokeWidth="3.2" strokeLinecap="round" />
          <rect x="20" y="29" width="8" height="4" fill="#CBD5E1" />
        </svg>
      );

    case 'plans':
      return (
        <svg {...baseProps}>
          <defs>
            <linearGradient id={uid('pln')} x1="4" y1="4" x2="44" y2="44" gradientUnits="userSpaceOnUse">
              <stop stopColor="#60A5FA" />
              <stop offset="1" stopColor="#2563EB" />
            </linearGradient>
          </defs>
          <rect x="4" y="6" width="40" height="38" rx="10" fill={`url(#${uid('pln')})`} />
          <rect x="4" y="6" width="40" height="11" rx="10" fill="#1D4ED8" fillOpacity="0.45" />
          <rect x="14" y="3.5" width="3.5" height="8" rx="1.75" fill="#FFFFFF" />
          <rect x="30.5" y="3.5" width="3.5" height="8" rx="1.75" fill="#FFFFFF" />
          <path d="M16 28.5L21.5 34L32.5 22.5" stroke="#FFFFFF" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );

    case 'workflows':
    case 'emp-proposals':
      return (
        <svg {...baseProps}>
          <defs>
            <linearGradient id={uid('wf')} x1="4" y1="4" x2="44" y2="44" gradientUnits="userSpaceOnUse">
              <stop stopColor="#A78BFA" />
              <stop offset="1" stopColor="#7C3AED" />
            </linearGradient>
          </defs>
          <rect x="4" y="4" width="40" height="40" rx="11" fill={`url(#${uid('wf')})`} />
          <circle cx="15" cy="15" r="4.5" fill="#FFFFFF" />
          <circle cx="33" cy="15" r="4.5" fill="#DDD6FE" />
          <circle cx="24" cy="33" r="4.5" fill="#FFFFFF" />
          <path d="M19.5 15H28.5M16.8 19.2L22.2 28.8M31.2 19.2L25.8 28.8" stroke="#FFFFFF" strokeWidth="2.4" strokeLinecap="round" />
        </svg>
      );

    case 'operations':
    case 'meeting-rooms':
    case 'services':
    case 'tickets':
      return (
        <svg {...baseProps}>
          <defs>
            <linearGradient id={uid('ops')} x1="4" y1="4" x2="44" y2="44" gradientUnits="userSpaceOnUse">
              <stop stopColor="#F59E0B" />
              <stop offset="1" stopColor="#D97706" />
            </linearGradient>
          </defs>
          <rect x="4" y="4" width="40" height="40" rx="11" fill={`url(#${uid('ops')})`} />
          <path d="M14 25V22C14 16.4772 18.4772 12 24 12C29.5228 12 34 16.4772 34 22V25" stroke="#FFFFFF" strokeWidth="3" strokeLinecap="round" />
          <rect x="11" y="23" width="6" height="10" rx="3" fill="#FFFFFF" />
          <rect x="31" y="23" width="6" height="10" rx="3" fill="#FEF3C7" />
          <path d="M34 33C34 35.5 31.5 37 27.5 37H24" stroke="#FFFFFF" strokeWidth="2.5" strokeLinecap="round" />
        </svg>
      );

    case 'documents':
    case 'business':
    case 'digisig':
    case 'emp-contracts':
      return (
        <svg {...baseProps}>
          <defs>
            <linearGradient id={uid('doc')} x1="8" y1="4" x2="38" y2="44" gradientUnits="userSpaceOnUse">
              <stop stopColor="#38BDF8" />
              <stop offset="1" stopColor="#0369A1" />
            </linearGradient>
            <linearGradient id={uid('seal')} x1="27" y1="27" x2="41" y2="41" gradientUnits="userSpaceOnUse">
              <stop stopColor="#FDE047" />
              <stop offset="1" stopColor="#EA580C" />
            </linearGradient>
          </defs>
          <path d="M10 6C10 4.89543 10.8954 4 12 4H29L39 14V40C39 41.1046 38.1046 42 37 42H12C10.8954 42 10 41.1046 10 40V6Z" fill={`url(#${uid('doc')})`} />
          <path d="M29 4V14H39" fill="#BAE6FD" />
          <rect x="15" y="18" width="16" height="2.8" rx="1.4" fill="#FFFFFF" />
          <rect x="15" y="24" width="12" height="2.8" rx="1.4" fill="#E0F2FE" />
          <rect x="15" y="30" width="9" height="2.8" rx="1.4" fill="#E0F2FE" />
          <circle cx="34" cy="34" r="8" fill={`url(#${uid('seal')})`} stroke="#FFFFFF" strokeWidth="2" />
          <path d="M30.8 34L33 36.2L37.4 31.8" stroke="#FFFFFF" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );

    case 'chat':
      return (
        <svg {...baseProps}>
          <defs>
            <linearGradient id={uid('cht')} x1="4" y1="4" x2="44" y2="44" gradientUnits="userSpaceOnUse">
              <stop stopColor="#2DD4BF" />
              <stop offset="1" stopColor="#0284C7" />
            </linearGradient>
          </defs>
          <rect x="4" y="4" width="40" height="40" rx="11" fill={`url(#${uid('cht')})`} />
          <path d="M12 17C12 14.2 14.2 12 17 12H31C33.8 12 36 14.2 36 17V26C36 28.8 33.8 31 31 31H21.5L15 36V31H17C14.2 31 12 28.8 12 26V17Z" fill="#FFFFFF" />
          <circle cx="19" cy="21.5" r="2" fill="#009688" />
          <circle cx="24" cy="21.5" r="2" fill="#009688" />
          <circle cx="29" cy="21.5" r="2" fill="#0284C7" />
        </svg>
      );

    case 'ai':
      return (
        <svg {...baseProps}>
          <defs>
            <linearGradient id={uid('ai_bg')} x1="4" y1="4" x2="44" y2="44" gradientUnits="userSpaceOnUse">
              <stop stopColor="#0F766E" />
              <stop offset="0.5" stopColor="#009688" />
              <stop offset="1" stopColor="#06B6D4" />
            </linearGradient>
          </defs>
          <rect x="4" y="4" width="40" height="40" rx="11" fill={`url(#${uid('ai_bg')})`} />
          <path d="M24 10L27.5 20.5L38 24L27.5 27.5L24 38L20.5 27.5L10 24L20.5 20.5L24 10Z" fill="#FFFFFF" />
          <circle cx="35" cy="13" r="2.5" fill="#99F6E4" />
          <circle cx="13" cy="35" r="2" fill="#CCFBF1" />
        </svg>
      );

    case 'reports':
      return (
        <svg {...baseProps}>
          <defs>
            <linearGradient id={uid('rpt')} x1="4" y1="4" x2="44" y2="44" gradientUnits="userSpaceOnUse">
              <stop stopColor="#0D9488" />
              <stop offset="1" stopColor="#115E59" />
            </linearGradient>
          </defs>
          <rect x="4" y="4" width="40" height="40" rx="11" fill={`url(#${uid('rpt')})`} />
          <rect x="12" y="24" width="5.5" height="12" rx="2" fill="#99F6E4" />
          <rect x="21.25" y="17" width="5.5" height="19" rx="2" fill="#FDE047" />
          <rect x="30.5" y="12" width="5.5" height="24" rx="2" fill="#FFFFFF" />
        </svg>
      );

    case 'admin':
      return (
        <svg {...baseProps}>
          <defs>
            <linearGradient id={uid('adm')} x1="4" y1="4" x2="44" y2="44" gradientUnits="userSpaceOnUse">
              <stop stopColor="#475569" />
              <stop offset="1" stopColor="#1E293B" />
            </linearGradient>
          </defs>
          <rect x="4" y="4" width="40" height="40" rx="11" fill={`url(#${uid('adm')})`} />
          <path d="M24 10L35 14.5V23.2C35 30.2 30.4 35.8 24 38C17.6 35.8 13 30.2 13 23.2V14.5L24 10Z" fill="#009688" />
          <path d="M19.5 23.8L22.5 26.8L29 20.3" stroke="#FFFFFF" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );

    case 'notifications':
      return (
        <svg {...baseProps}>
          <defs>
            <linearGradient id={uid('ntf')} x1="4" y1="4" x2="44" y2="44" gradientUnits="userSpaceOnUse">
              <stop stopColor="#F59E0B" />
              <stop offset="1" stopColor="#DC2626" />
            </linearGradient>
          </defs>
          <rect x="4" y="4" width="40" height="40" rx="11" fill={`url(#${uid('ntf')})`} />
          <path d="M24 12C19.6 12 16 15.6 16 20V25.5L13.5 29.5H34.5L32 25.5V20C32 15.6 28.4 12 24 12Z" fill="#FFFFFF" />
          <path d="M21 32.5C21.6 34.1 22.7 35 24 35C25.3 35 26.4 34.1 27 32.5" stroke="#FEF3C7" strokeWidth="2.6" strokeLinecap="round" />
        </svg>
      );

    case 'settings':
    default:
      return (
        <svg {...baseProps}>
          <defs>
            <linearGradient id={uid('stg')} x1="4" y1="4" x2="44" y2="44" gradientUnits="userSpaceOnUse">
              <stop stopColor="#94A3B8" />
              <stop offset="0.5" stopColor="#475569" />
              <stop offset="1" stopColor="#0F766E" />
            </linearGradient>
          </defs>
          <rect x="4" y="4" width="40" height="40" rx="11" fill={`url(#${uid('stg')})`} />
          <path d="M24 14.5C18.75 14.5 14.5 18.75 14.5 24C14.5 29.25 18.75 33.5 24 33.5C29.25 33.5 33.5 29.25 33.5 24C33.5 18.75 29.25 14.5 24 14.5ZM24 28.5C21.5 28.5 19.5 26.5 19.5 24C19.5 21.5 21.5 19.5 24 19.5C26.5 19.5 28.5 21.5 28.5 24C28.5 26.5 26.5 28.5 24 28.5Z" fill="#FFFFFF" />
          <rect x="22" y="9" width="4" height="5" rx="1.5" fill="#FFFFFF" />
          <rect x="22" y="34" width="4" height="5" rx="1.5" fill="#FFFFFF" />
          <rect x="9" y="22" width="5" height="4" rx="1.5" fill="#FFFFFF" />
          <rect x="34" y="22" width="5" height="4" rx="1.5" fill="#FFFFFF" />
          <rect x="13" y="13" width="4.5" height="4.5" rx="1.5" transform="rotate(45 15.25 15.25)" fill="#CCFBF1" />
          <rect x="30.5" y="30.5" width="4.5" height="4.5" rx="1.5" transform="rotate(45 32.75 32.75)" fill="#CCFBF1" />
          <rect x="30.5" y="13" width="4.5" height="4.5" rx="1.5" transform="rotate(45 32.75 15.25)" fill="#CCFBF1" />
          <rect x="13" y="30.5" width="4.5" height="4.5" rx="1.5" transform="rotate(45 15.25 32.75)" fill="#CCFBF1" />
        </svg>
      );
  }
};

export const OsFileIcon: React.FC<{ kind: OsFileIconKind; size?: number; style?: React.CSSProperties }> = ({
  kind,
  size = 36,
  style,
}) => {
  const baseProps = {
    width: size,
    height: size,
    viewBox: '0 0 48 48',
    fill: 'none',
    xmlns: 'http://www.w3.org/2000/svg',
    style: { display: 'block', flexShrink: 0, ...style },
    'aria-hidden': true as const,
  };

  switch (kind) {
    case 'this-pc':
      return (
        <svg {...baseProps}>
          <rect x="5" y="8" width="38" height="25" rx="4" fill="#0F766E" />
          <rect x="8" y="11" width="32" height="19" rx="2" fill="#2DD4BF" />
          <path d="M8 25L18 18L26 23L34 15L40 20V30H8V25Z" fill="#0D9488" fillOpacity="0.6" />
          <rect x="20" y="33" width="8" height="4" fill="#64748B" />
          <rect x="14" y="37" width="20" height="3" rx="1.5" fill="#475569" />
        </svg>
      );

    case 'quick-access':
      return (
        <svg {...baseProps}>
          <path d="M24 6L29.1 16.4L40.6 18.1L32.3 26.2L34.2 37.6L24 32.2L13.8 37.6L15.7 26.2L7.4 18.1L18.9 16.4L24 6Z" fill="#F59E0B" stroke="#D97706" strokeWidth="1.5" strokeLinejoin="round" />
        </svg>
      );

    case 'drive':
    case 'drive-shared':
      return (
        <svg {...baseProps}>
          <rect x="6" y="14" width="36" height="22" rx="5" fill={kind === 'drive-shared' ? '#0284C7' : '#334155'} />
          <rect x="6" y="24" width="36" height="12" rx="4" fill={kind === 'drive-shared' ? '#0369A1' : '#1E293B'} />
          <rect x="11" y="18" width="16" height="3" rx="1.5" fill="#94A3B8" />
          <circle cx="35" cy="30" r="2.5" fill="#2DD4BF" />
          <rect x="11" y="29" width="14" height="2.4" rx="1.2" fill="#64748B" />
        </svg>
      );

    case 'folder':
    case 'folder-docs':
    case 'folder-media':
    case 'folder-sheets':
    case 'folder-system': {
      const palette =
        kind === 'folder-system'
          ? { back: '#0F766E', front: '#14B8A6', bar: '#CCFBF1' }
          : kind === 'folder-docs'
            ? { back: '#0284C7', front: '#38BDF8', bar: '#E0F2FE' }
            : kind === 'folder-media'
              ? { back: '#7C3AED', front: '#A78BFA', bar: '#EDE9FE' }
              : kind === 'folder-sheets'
                ? { back: '#15803D', front: '#22C55E', bar: '#DCFCE7' }
                : { back: '#D97706', front: '#FBBF24', bar: '#FEF3C7' };
      return (
        <svg {...baseProps}>
          <path d="M5 13C5 10.5 7 8.5 9.5 8.5H18.2C19.5 8.5 20.8 9.1 21.6 10.2L23.6 12.6H38.5C41 12.6 43 14.6 43 17.1V35.5C43 38 41 40 38.5 40H9.5C7 40 5 38 5 35.5V13Z" fill={palette.back} />
          <rect x="9.5" y="13.5" width="29" height="9" rx="2" fill="#FFFFFF" fillOpacity="0.9" />
          <rect x="4" y="17" width="40" height="23.5" rx="4" fill={palette.front} />
          <rect x="15" y="26" width="18" height="3" rx="1.5" fill={palette.bar} />
        </svg>
      );
    }

    case 'pdf':
      return (
        <svg {...baseProps}>
          <path d="M10 6C10 4.9 10.9 4 12 4H29L38 13V42C38 43.1 37.1 44 36 44H12C10.9 44 10 43.1 10 42V6Z" fill="#E11D48" />
          <path d="M29 4V13H38" fill="#FDA4AF" />
          <rect x="14" y="25" width="20" height="10" rx="2.5" fill="#FFFFFF" />
          <text x="24" y="33" textAnchor="middle" fill="#BE123C" fontSize="8.5" fontFamily="sans-serif">PDF</text>
        </svg>
      );

    case 'word':
      return (
        <svg {...baseProps}>
          <path d="M10 6C10 4.9 10.9 4 12 4H29L38 13V42C38 43.1 37.1 44 36 44H12C10.9 44 10 43.1 10 42V6Z" fill="#2563EB" />
          <path d="M29 4V13H38" fill="#93C5FD" />
          <rect x="14" y="19" width="20" height="2.4" rx="1.2" fill="#FFFFFF" />
          <rect x="14" y="25" width="16" height="2.4" rx="1.2" fill="#DBEAFE" />
          <rect x="14" y="31" width="18" height="2.4" rx="1.2" fill="#DBEAFE" />
        </svg>
      );

    case 'excel':
      return (
        <svg {...baseProps}>
          <path d="M10 6C10 4.9 10.9 4 12 4H29L38 13V42C38 43.1 37.1 44 36 44H12C10.9 44 10 43.1 10 42V6Z" fill="#16A34A" />
          <path d="M29 4V13H38" fill="#86EFAC" />
          <rect x="14" y="20" width="20" height="15" rx="2" fill="#FFFFFF" fillOpacity="0.95" />
          <path d="M14 25H34M14 30H34M22 20V35" stroke="#16A34A" strokeWidth="1.8" />
        </svg>
      );

    case 'image':
      return (
        <svg {...baseProps}>
          <rect x="6" y="8" width="36" height="32" rx="6" fill="#7C3AED" />
          <circle cx="17" cy="18" r="3.5" fill="#FDE047" />
          <path d="M10 35L19 25L26 31L32 24L38 35H10Z" fill="#DDD6FE" />
        </svg>
      );

    case 'video':
      return (
        <svg {...baseProps}>
          <rect x="6" y="8" width="36" height="32" rx="6" fill="#0D9488" />
          <path d="M20 17L32 24L20 31V17Z" fill="#FFFFFF" />
        </svg>
      );

    case 'zip':
      return (
        <svg {...baseProps}>
          <path d="M10 6C10 4.9 10.9 4 12 4H29L38 13V42C38 43.1 37.1 44 36 44H12C10.9 44 10 43.1 10 42V6Z" fill="#D97706" />
          <path d="M29 4V13H38" fill="#FDE68A" />
          <rect x="21" y="14" width="6" height="22" rx="2" fill="#FEF3C7" />
          <rect x="22.5" y="18" width="3" height="3" fill="#B45309" />
          <rect x="22.5" y="24" width="3" height="3" fill="#B45309" />
          <rect x="22.5" y="30" width="3" height="3" fill="#B45309" />
        </svg>
      );

    case 'code':
      return (
        <svg {...baseProps}>
          <path d="M10 6C10 4.9 10.9 4 12 4H29L38 13V42C38 43.1 37.1 44 36 44H12C10.9 44 10 43.1 10 42V6Z" fill="#0F766E" />
          <path d="M29 4V13H38" fill="#99F6E4" />
          <path d="M19 23L15 27L19 31M29 23L33 27L29 31M25.5 21.5L22.5 32.5" stroke="#FFFFFF" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );

    case 'file':
    default:
      return (
        <svg {...baseProps}>
          <path d="M10 6C10 4.9 10.9 4 12 4H29L38 13V42C38 43.1 37.1 44 36 44H12C10.9 44 10 43.1 10 42V6Z" fill="#64748B" />
          <path d="M29 4V13H38" fill="#CBD5E1" />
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
