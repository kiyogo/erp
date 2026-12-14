import React from 'react';
import { publicAsset } from '../utils/publicAsset';

export type OsAppIconId =
  | 'kiyovn'
  | 'dashboard'
  | 'files'
  | 'office'
  | 'word'
  | 'excel'
  | 'slides'
  | 'browser'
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
  | 'folder-desktop'
  | 'folder-system'
  | 'folder-docs'
  | 'folder-media'
  | 'folder-sheets'
  | 'pdf'
  | 'word'
  | 'excel'
  | 'ppt'
  | 'image'
  | 'video'
  | 'zip'
  | 'code'
  | 'file';

/**
 * 100% Original Custom-Crafted KIYOVN Fluent 3D Vector SVG Icons
 * Zero copied proprietary OS bitmaps, zero black outlines.
 */
const APP_ICON_PATHS: Record<string, string> = {
  kiyovn: '/os-icons/kiyo-start.svg',
  dashboard: '/os-icons/kiyo-dashboard.svg',
  files: '/os-icons/kiyo-files.svg',
  office: '/os-icons/kiyo-office.svg',
  word: '/os-icons/kiyo-word.svg',
  excel: '/os-icons/kiyo-excel.svg',
  slides: '/os-icons/kiyo-slides.svg',
  browser: '/os-icons/kiyo-browser.svg',
  finance: '/os-icons/kiyo-finance.svg',
  hr: '/os-icons/kiyo-hr.svg',
  insurance: '/os-icons/kiyo-insurance.svg',
  attendance: '/os-icons/kiyo-attendance.svg',
  crm: '/os-icons/kiyo-crm.svg',
  assets: '/os-icons/kiyo-assets.svg',
  plans: '/os-icons/kiyo-plans.svg',
  workflows: '/os-icons/kiyo-workflows.svg',
  operations: '/os-icons/kiyo-operations.svg',
  documents: '/os-icons/kiyo-documents.svg',
  business: '/os-icons/kiyo-business.svg',
  digisig: '/os-icons/kiyo-insurance.svg',
  chat: '/os-icons/kiyo-chat.svg',
  ai: '/os-icons/kiyo-ai.svg',
  reports: '/os-icons/kiyo-reports.svg',
  admin: '/os-icons/kiyo-admin.svg',
  notifications: '/os-icons/kiyo-notifications.svg',
  settings: '/os-icons/kiyo-settings.svg',
  'meeting-rooms': '/os-icons/kiyo-operations.svg',
  services: '/os-icons/kiyo-operations.svg',
  tickets: '/os-icons/kiyo-operations.svg',
  'emp-home': '/os-icons/kiyo-emp-home.svg',
  'emp-profile': '/os-icons/kiyo-emp-profile.svg',
  'emp-payslip': '/os-icons/kiyo-finance.svg',
  'emp-contracts': '/os-icons/kiyo-folder-docs.svg',
  'emp-leaves': '/os-icons/kiyo-attendance.svg',
  'emp-overtime': '/os-icons/kiyo-attendance.svg',
  'emp-proposals': '/os-icons/kiyo-todo.svg',
};

const FILE_ICON_PATHS: Record<OsFileIconKind, string> = {
  'this-pc': '/os-icons/kiyo-thispc.svg',
  'quick-access': '/os-icons/kiyo-quick-access.svg',
  drive: '/os-icons/kiyo-drive.svg',
  'drive-shared': '/os-icons/kiyo-drive-cloud.svg',
  folder: '/os-icons/kiyo-folder.svg',
  'folder-desktop': '/os-icons/kiyo-folder-desktop.svg',
  'folder-system': '/os-icons/kiyo-folder-system.svg',
  'folder-docs': '/os-icons/kiyo-folder-docs.svg',
  'folder-media': '/os-icons/kiyo-folder-media.svg',
  'folder-sheets': '/os-icons/kiyo-folder-sheets.svg',
  pdf: '/os-icons/kiyo-file-pdf.svg',
  word: '/os-icons/kiyo-word.svg',
  excel: '/os-icons/kiyo-excel.svg',
  ppt: '/os-icons/kiyo-slides.svg',
  image: '/os-icons/kiyo-file-image.svg',
  video: '/os-icons/kiyo-file-video.svg',
  zip: '/os-icons/kiyo-file-zip.svg',
  code: '/os-icons/kiyo-file-code.svg',
  file: '/os-icons/kiyo-file-generic.svg',
};

interface AppIconProps {
  iconId: OsAppIconId | string;
  size?: number;
  className?: string;
  style?: React.CSSProperties;
}

export const OsAppIcon: React.FC<AppIconProps> = ({ iconId, size = 40, className, style }) => {
  const src = publicAsset(APP_ICON_PATHS[iconId] || '/os-icons/kiyo-settings.svg');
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
  const src = publicAsset(FILE_ICON_PATHS[kind] || FILE_ICON_PATHS.file);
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
    if (name.toLowerCase() === 'desktop') return 'folder-desktop';
    return isSystem ? 'folder-system' : 'folder';
  }
  const ext = (name || '').split('.').pop()?.toLowerCase() || '';
  if (ext === 'pdf') return 'pdf';
  if (['doc', 'docx', 'rtf', 'odt'].includes(ext)) return 'word';
  if (['xls', 'xlsx', 'csv', 'ods'].includes(ext)) return 'excel';
  if (['ppt', 'pptx', 'odp'].includes(ext)) return 'ppt';
  if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp'].includes(ext)) return 'image';
  if (['mp4', 'webm', 'mov', 'avi', 'mkv'].includes(ext)) return 'video';
  if (['zip', 'rar', '7z', 'tar', 'gz'].includes(ext)) return 'zip';
  if (['json', 'xml', 'yml', 'yaml', 'ts', 'tsx', 'js', 'jsx', 'html', 'css', 'md', 'txt', 'log', 'sql'].includes(ext)) return 'code';
  return 'file';
}
