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

/**
 * 100% Authentic Windows 11 SVG Icons (Win11-icon-theme) +
 * Official Microsoft Fluent UI System Color SVGs (@iconify-json/fluent-color, MIT)
 */
const APP_ICON_PATHS: Record<string, string> = {
  kiyovn: '/os-icons/win11-start.svg',
  dashboard: '/os-icons/app-dashboard.svg',
  files: '/os-icons/win11-explorer.svg',
  finance: '/os-icons/app-finance.svg',
  hr: '/os-icons/app-hr.svg',
  insurance: '/os-icons/app-insurance.svg',
  attendance: '/os-icons/app-attendance.svg',
  crm: '/os-icons/app-crm.svg',
  assets: '/os-icons/app-assets.svg',
  plans: '/os-icons/app-plans.svg',
  workflows: '/os-icons/app-workflows.svg',
  operations: '/os-icons/app-operations.svg',
  documents: '/os-icons/app-documents.svg',
  business: '/os-icons/app-business.svg',
  digisig: '/os-icons/app-digisig.svg',
  chat: '/os-icons/app-chat.svg',
  ai: '/os-icons/app-ai.svg',
  reports: '/os-icons/app-reports.svg',
  admin: '/os-icons/app-admin.svg',
  notifications: '/os-icons/app-notifications.svg',
  settings: '/os-icons/win11-settings.svg',
  'meeting-rooms': '/os-icons/app-operations.svg',
  services: '/os-icons/app-operations.svg',
  tickets: '/os-icons/app-operations.svg',
  'emp-home': '/os-icons/app-emp-home.svg',
  'emp-profile': '/os-icons/app-emp-profile.svg',
  'emp-payslip': '/os-icons/app-emp-payslip.svg',
  'emp-contracts': '/os-icons/app-emp-contracts.svg',
  'emp-leaves': '/os-icons/app-attendance.svg',
  'emp-overtime': '/os-icons/app-attendance.svg',
  'emp-proposals': '/os-icons/app-workflows.svg',
};

const FILE_ICON_PATHS: Record<OsFileIconKind, string> = {
  'this-pc': '/os-icons/win11-this-pc.svg',
  'quick-access': '/os-icons/app-quick-access.svg',
  drive: '/os-icons/win11-drive.svg',
  'drive-shared': '/os-icons/win11-folder-cloud.svg',
  folder: '/os-icons/win11-folder.svg',
  'folder-system': '/os-icons/win11-folder-blue.svg',
  'folder-docs': '/os-icons/win11-folder-docs.svg',
  'folder-media': '/os-icons/win11-folder-media.svg',
  'folder-sheets': '/os-icons/win11-folder-sheets.svg',
  pdf: '/os-icons/win11-pdf.svg',
  word: '/os-icons/win11-word.svg',
  excel: '/os-icons/win11-excel.svg',
  image: '/os-icons/win11-image.svg',
  video: '/os-icons/win11-video.svg',
  zip: '/os-icons/win11-zip.svg',
  code: '/os-icons/win11-code.svg',
  file: '/os-icons/win11-file.svg',
};

interface AppIconProps {
  iconId: OsAppIconId | string;
  size?: number;
  className?: string;
  style?: React.CSSProperties;
}

export const OsAppIcon: React.FC<AppIconProps> = ({ iconId, size = 40, className, style }) => {
  const src = APP_ICON_PATHS[iconId] || '/os-icons/app-settings.svg';
  return (
    <img
      src={src}
      alt=""
      width={size}
      height={size}
      draggable={false}
      className={className}
      style={{
        width: size,
        height: size,
        objectFit: 'contain',
        display: 'block',
        flexShrink: 0,
        userSelect: 'none',
        ...style,
      }}
    />
  );
};

export const OsFileIcon: React.FC<{ kind: OsFileIconKind; size?: number; style?: React.CSSProperties }> = ({
  kind,
  size = 36,
  style,
}) => {
  const src = FILE_ICON_PATHS[kind] || FILE_ICON_PATHS.file;
  return (
    <img
      src={src}
      alt=""
      width={size}
      height={size}
      draggable={false}
      style={{
        width: size,
        height: size,
        objectFit: 'contain',
        display: 'block',
        flexShrink: 0,
        userSelect: 'none',
        ...style,
      }}
    />
  );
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
