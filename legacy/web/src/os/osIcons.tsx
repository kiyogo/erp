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
 * 100% Authentic Windows 11 Official Fluent App Icons (win11React + Win11-icon-theme)
 */
const APP_ICON_PATHS: Record<string, string> = {
  kiyovn: '/os-icons/win11-start.png',
  dashboard: '/os-icons/win11-widgets.png',
  files: '/os-icons/win11-explorer.png',
  finance: '/os-icons/win11-finance.png',
  hr: '/os-icons/win11-people.png',
  insurance: '/os-icons/win11-shield.png',
  attendance: '/os-icons/win11-clock.png',
  crm: '/os-icons/win11-crm.png',
  assets: '/os-icons/win11-thispc.png',
  plans: '/os-icons/win11-calendar.png',
  workflows: '/os-icons/win11-workflows.png',
  operations: '/os-icons/win11-operations.png',
  documents: '/os-icons/win11-documents.png',
  business: '/os-icons/win11-business.png',
  digisig: '/os-icons/win11-shield.png',
  chat: '/os-icons/win11-chat.png',
  ai: '/os-icons/win11-copilot.svg',
  reports: '/os-icons/win11-reports.png',
  admin: '/os-icons/win11-admin.png',
  notifications: '/os-icons/win11-notifications.png',
  settings: '/os-icons/win11-settings.png',
  'meeting-rooms': '/os-icons/win11-operations.png',
  services: '/os-icons/win11-operations.png',
  tickets: '/os-icons/win11-operations.png',
  'emp-home': '/os-icons/win11-emp-home.png',
  'emp-profile': '/os-icons/win11-emp-profile.png',
  'emp-payslip': '/os-icons/win11-finance.png',
  'emp-contracts': '/os-icons/win11-folder-docs.png',
  'emp-leaves': '/os-icons/win11-clock.png',
  'emp-overtime': '/os-icons/win11-clock.png',
  'emp-proposals': '/os-icons/win11-todo.png',
};

const FILE_ICON_PATHS: Record<OsFileIconKind, string> = {
  'this-pc': '/os-icons/win11-thispc.png',
  'quick-access': '/os-icons/win11-quick-access.png',
  drive: '/os-icons/win11-drive.png',
  'drive-shared': '/os-icons/win11-drive-cloud.png',
  folder: '/os-icons/win11-folder.png',
  'folder-system': '/os-icons/win11-folder-system.png',
  'folder-docs': '/os-icons/win11-folder-docs.png',
  'folder-media': '/os-icons/win11-folder-media.png',
  'folder-sheets': '/os-icons/win11-folder-sheets.png',
  pdf: '/os-icons/win11-pdf.svg',
  word: '/os-icons/win11-word.png',
  excel: '/os-icons/win11-excel.png',
  image: '/os-icons/win11-image.png',
  video: '/os-icons/win11-video.png',
  zip: '/os-icons/win11-zip.svg',
  code: '/os-icons/win11-code.svg',
  file: '/os-icons/win11-file.png',
};

interface AppIconProps {
  iconId: OsAppIconId | string;
  size?: number;
  className?: string;
  style?: React.CSSProperties;
}

export const OsAppIcon: React.FC<AppIconProps> = ({ iconId, size = 40, className, style }) => {
  const src = APP_ICON_PATHS[iconId] || '/os-icons/win11-settings.png';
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
