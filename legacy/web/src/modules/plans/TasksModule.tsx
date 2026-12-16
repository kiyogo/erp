import React, { useEffect, useMemo, useState } from 'react';
import { ContextualAlertBanner } from '../../components/ContextualAlertBanner';
import { useLocation } from 'react-router-dom';
import {
  BarChartOutlined,
  CheckCircleOutlined,
  CheckSquareOutlined,
  ClockCircleOutlined,
  CommentOutlined,
  DownloadOutlined,
  EditOutlined,
  EyeOutlined,
  FileExcelOutlined,
  FileTextOutlined,
  PaperClipOutlined,
  PlusOutlined,
  ReloadOutlined,
  SearchOutlined,
  SendOutlined,
  UploadOutlined,
  UserOutlined,
} from '@ant-design/icons';
import { KTable } from '../../components/KTable';
import { DepartmentSelect } from '../finance/FinanceMasterSelects';
import { Button, Form, Input, Modal, Progress, Select, Spin, Tag, Upload, message } from '../../custom-ui';
import { HelpGuideButton } from '../../components/common/HelpGuideButton';
import { EnterpriseTask, TaskAssignee, TaskPriority, TaskReportAttachment, tasksApi, filesApi, collectionsApi, employeesApi } from '../../api/endpoints';
import { useAuth } from '../../context/AuthContext';
import { dataService } from '../../services/dataService';
import { formatFileSize, getFileBlob } from '../../utils/fileStorage';
import { buildEisenhowerMatrix, vietnamCalendarDate, type EisenhowerQuadrantKey } from './taskEisenhowerRules';
import { buildTaskReport, TASK_REPORT_OPTIONS, taskReportExportRows, type TaskReportKind } from './taskReportRules';
import { downloadFile, generateValidXlsxBlob } from '../../utils/fileExporter';
import { EmployeeSelect } from '../hr/EmployeeSelect';

const priorityColor = (priority: TaskPriority) => (
  priority === 'Khẩn cấp' ? 'error' : priority === 'Cao' ? 'warning' : priority === 'Trung bình' ? 'processing' : 'default'
);

const statusColor = (status: EnterpriseTask['status']) => (
  status === 'Hoàn thành' ? 'success' : status === 'Chờ nghiệm thu' ? 'warning' : status === 'Đang thực hiện' ? 'processing' : status === 'Tạm dừng' ? 'error' : 'default'
);

const eisenhowerColors: Record<EisenhowerQuadrantKey, { background: string; border: string; accent: string }> = {
  'do-now': { background: '#FFF7F7', border: '#FECACA', accent: '#B91C1C' },
  schedule: { background: '#F5F8FF', border: '#BFDBFE', accent: '#1D4ED8' },
  delegate: { background: '#FFFBF0', border: '#FDE68A', accent: '#B45309' },
  'low-priority': { background: 'var(--bg-subtle, #F8FAFC)', border: '#CBD5E1', accent: '#475569' },
};

const cleanDashes = (value?: string): string => {
  if (!value) return '';
  return String(value).replace(/[-–]/g, '').trim();
};

const renderTime = (value?: string): string => {
  if (!value) return '';
  const str = String(value).trim();
  if (!str || str === '-' || str === '–' || str === '-' || str.includes('-') || str.includes('–')) return '';
  const date = new Date(str);
  if (!isNaN(date.getTime())) {
    const yyyy = date.getFullYear();
    const mm = String(date.getMonth() + 1).padStart(2, '0');
    const dd = String(date.getDate()).padStart(2, '0');
    const hh = String(date.getHours()).padStart(2, '0');
    const min = String(date.getMinutes()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd} ${hh}:${min}`;
  }
  if (/^\d{4}-\d{2}-\d{2}/.test(str)) {
    return str.replace('T', ' ').slice(0, 16);
  }
  return '';
};

const getReportAttachments = (report: any): TaskReportAttachment[] => {
  if (!report) return [];
  let atts: any = report.attachments;
  if (typeof atts === 'string') {
    try {
      atts = JSON.parse(atts);
    } catch {
      atts = [];
    }
  }
  if (!Array.isArray(atts) || atts.length === 0) {
    if (report.attachmentsJson) {
      try {
        const parsed = JSON.parse(report.attachmentsJson);
        if (Array.isArray(parsed)) atts = parsed;
      } catch {}
    } else if (Array.isArray(report.files)) {
      atts = report.files;
    } else if (report.file) {
      atts = [report.file];
    }
  }
  if (!Array.isArray(atts)) return [];
  return atts.map((item: any, idx: number) => ({
    id: String(item.id || item.key || `att-${idx}`),
    key: String(item.key || item.id || `att-${idx}`),
    name: String(item.name || item.fileName || item.filename || item.title || `Tệp đính kèm ${idx + 1}`),
    size: Number(item.size || item.sizeBytes || 0),
    type: String(item.type || item.mimeType || 'application/octet-stream'),
  }));
};
const normalizeName = (value?: any) => (typeof value === 'string' ? value : String(value || '')).toLocaleLowerCase('vi-VN').replace(/\([^)]*\)/g, '').trim();

type TaskOrgUnit = {
  key?: string;
  departmentId?: string;
  code?: string;
  name: string;
  parentUnit?: string;
  parentUnitId?: string;
  manager?: string;
  managerId?: string;
  managerIds?: string[];
  status?: string;
};

const resolveCanonicalEmployeeId = (emp: any): string => {
  const id = String(emp?.id || emp?.userId || '').trim();
  return id;
};

const getEmpDeptIds = (emp: any): string[] => {
  if (!emp) return [];
  const raw = emp.departmentIds || emp.details?.departmentIds || (emp.departmentId ? [emp.departmentId] : []);
  if (Array.isArray(raw)) return raw.map((v) => String(v || '').trim()).filter(Boolean);
  return [];
};

const getEmpDepts = (emp: any): string[] => {
  if (!emp) return [];
  const raw = emp.department || emp.orgUnit || emp.departmentName || '';
  if (Array.isArray(raw)) return raw.map(String).map((s) => s.trim()).filter(Boolean);
  if (typeof raw === 'string') {
    return raw.split(',').map((s) => s.trim()).filter(Boolean);
  }
  return [];
};

const isEmpInUnit = (emp: any, unit: TaskOrgUnit): boolean => {
  if (!emp || !unit) return false;
  const canonicalUnitId = String(unit.departmentId || unit.key || '').trim();
  const empDeptIds = getEmpDeptIds(emp);
  if (canonicalUnitId && empDeptIds.length > 0) {
    return empDeptIds.includes(canonicalUnitId);
  }

  const depts = getEmpDepts(emp).map(normalizeName);
  const uName = normalizeName(unit.name);
  const uCode = normalizeName(unit.code || '');
  const uKey = normalizeName(unit.key || '');

  return depts.some((d) => {
    return (
      d === uName ||
      (uCode && d === uCode) ||
      (uKey && d === uKey) ||
      (uName && (d.includes(uName) || uName.includes(d))) ||
      (uCode && (d.includes(uCode) || uCode.includes(d)))
    );
  });
};

export const TasksModule: React.FC<{ mode?: 'admin' | 'employee' }> = ({ mode = 'admin' }) => {
  const location = useLocation();
  const isEmployee = mode === 'employee' || location.pathname.startsWith('/employee');
  const { user } = useAuth();
  const [tasks, setTasks] = useState<EnterpriseTask[]>([]);
  const [assignees, setAssignees] = useState<TaskAssignee[]>([]);
  const [loading, setLoading] = useState(true);
  const [taskDataSource, setTaskDataSource] = useState<'loading' | 'server' | 'cache'>('loading');
  const [searchText, setSearchText] = useState('');
  const [filterTab, setFilterTab] = useState('all');
  const [viewMode, setViewMode] = useState<'list' | 'eisenhower' | 'reports'>('list');
  const [taskReportKind, setTaskReportKind] = useState<TaskReportKind>('status');
  const [modalOpen, setModalOpen] = useState(false);
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [commentModalOpen, setCommentModalOpen] = useState(false);
  const [reportModalOpen, setReportModalOpen] = useState(false);
  const [allReportsModalOpen, setAllReportsModalOpen] = useState(false);
  const [selectedTask, setSelectedTask] = useState<EnterpriseTask | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [comment, setComment] = useState('');
  const [reportContent, setReportContent] = useState('');
  const [reportFiles, setReportFiles] = useState<File[]>([]);
  const [reportProgress, setReportProgress] = useState('0');
  const [reportStatus, setReportStatus] = useState<EnterpriseTask['status']>('Chưa bắt đầu');
  const [previewAttachment, setPreviewAttachment] = useState<TaskReportAttachment | null>(null);
  const [previewBlobUrl, setPreviewBlobUrl] = useState<string | null>(null);
  const [selectedUnit, setSelectedUnit] = useState<string | undefined>();
  const [orgUnits, setOrgUnits] = useState<TaskOrgUnit[]>([]);
  const [localEmployees, setLocalEmployees] = useState<any[]>([]);
  const [form] = Form.useForm();
  const [editForm] = Form.useForm();

  // 1. Các đơn vị mà tài khoản hiện tại trực tiếp làm Trưởng đơn vị
  const directManagedUnits = useMemo(() => {
    const currentName = normalizeName(user?.name || '');
    const currentCode = String((user as any)?.employeeCode || (user as any)?.code || '').trim().toLowerCase();
    const currentId = String(user?.id || '').trim();
    const userDept = normalizeName((user as any)?.department || '');

    return orgUnits.filter((unit) => {
      // Ưu tiên đối chiếu theo canonical managerIds / managerId
      const canonicalManagerIds = Array.isArray(unit.managerIds) && unit.managerIds.length > 0
        ? unit.managerIds
        : unit.managerId
          ? [unit.managerId]
          : [];
      if (canonicalManagerIds.length > 0) {
        if (currentId && canonicalManagerIds.includes(currentId)) return true;
      } else {
        // Đọc tương thích ngược cho dữ liệu cũ chỉ lưu tên manager dạng chuỗi
        const mgr = normalizeName(unit.manager);
        const isMgr = mgr && mgr !== 'chưa phân công' && (
          mgr === currentName ||
          mgr.includes(currentName) ||
          currentName.includes(mgr) ||
          (currentCode && (mgr === currentCode || mgr.includes(currentCode))) ||
          (currentId && (mgr === currentId || mgr.includes(currentId)))
        );
        if (isMgr) return true;
      }

      // Nếu tên đơn vị trùng phòng ban của user và user có chức danh quản lý
      if (userDept && (normalizeName(unit.name) === userDept || normalizeName(unit.code || '') === userDept)) {
        const pos = normalizeName((user as any)?.position || '');
        if (pos.includes('trưởng') || pos.includes('giám đốc') || pos.includes('lead') || pos.includes('quản lý') || pos.includes('head')) {
          return true;
        }
      }

      return false;
    });
  }, [orgUnits, user]);

  // 2. Các đơn vị cấp dưới (Sub-units có parentUnitId hoặc parentUnit thuộc directManagedUnits)
  const childManagedUnits = useMemo(() => {
    if (directManagedUnits.length === 0) return [];
    const directIds = new Set(directManagedUnits.map((u) => String(u.departmentId || u.key || '').trim()).filter(Boolean));
    const directNames = new Set(directManagedUnits.map((u) => normalizeName(u.name)));
    const directCodes = new Set(directManagedUnits.map((u) => normalizeName(u.code || '')).filter(Boolean));
    return orgUnits.filter((unit) => {
      const unitId = String(unit.departmentId || unit.key || '').trim();
      if (unitId && directIds.has(unitId)) return false;
      if (directNames.has(normalizeName(unit.name))) return false;
      if (unit.parentUnitId && directIds.has(unit.parentUnitId)) return true;
      if (!unit.parentUnit) return false;
      const normParent = normalizeName(unit.parentUnit);
      return directNames.has(normParent) || directCodes.has(normParent);
    });
  }, [directManagedUnits, orgUnits]);

  // 3. Toàn bộ các đơn vị thuộc phạm vi quản lý của Trưởng đơn vị
  const allManagedUnits = useMemo(() => {
    const combined = [...directManagedUnits, ...childManagedUnits];
    const map = new Map<string, TaskOrgUnit>();
    combined.forEach((u) => map.set(u.name, u));
    return Array.from(map.values());
  }, [directManagedUnits, childManagedUnits]);

  const isUnitManager = directManagedUnits.length > 0;

  // 4. Các đơn vị khả dụng để chọn trong dropdown:
  // Khi ở employee/tasks: CHỈ HIỆN KHI CÓ ĐƠN VỊ DƯỚI CẤP (childManagedUnits)
  const availableUnits = useMemo(() => {
    if (!isEmployee) return orgUnits;
    if (childManagedUnits.length > 0) return childManagedUnits;

    const userDept = ((user as any)?.department || '').trim().toLowerCase();
    const isTopExecutive = userDept.includes('giám đốc') || userDept.includes('quản trị') || userDept.includes('ban điều hành');
    if (isTopExecutive && orgUnits.length > 0) {
      return orgUnits;
    }

    // Không có đơn vị cấp dưới -> không hiện ô chọn Đơn vị
    return [];
  }, [isEmployee, childManagedUnits, orgUnits, user]);

  const canCreateTask = true;

  const loadData = async () => {
    setLoading(true);
    setTaskDataSource('loading');
    let employeeRows: any[] = [];
    try {
      const employeeResponse = await employeesApi.getAll();
      employeeRows = Array.isArray(employeeResponse?.data?.data) ? employeeResponse.data.data : [];
    } catch {}

    if (!employeeRows || employeeRows.length === 0) {
      const cached = dataService.getGenericData('hr_employees');
      if (Array.isArray(cached) && cached.length > 0) {
        employeeRows = cached;
      } else {
        employeeRows = dataService.getEmployees();
      }
    }
    const activeEmployeeRows = employeeRows.filter(
      (employee) => Boolean(resolveCanonicalEmployeeId(employee)) && employee?.role !== 'ADMIN' && employee?.status !== 'Đã nghỉ việc',
    );
    setLocalEmployees(activeEmployeeRows);

    let savedUnits: any[] = [];
    try {
      const unitResponse = await collectionsApi.get<TaskOrgUnit>('business_org_units', { limit: 500, sort: 'name', order: 'asc' });
      savedUnits = Array.isArray(unitResponse?.data?.data) ? unitResponse.data.data : [];
    } catch {}

    if (!savedUnits || savedUnits.length === 0) {
      const fallback = dataService.getGenericData('business_org_units');
      if (Array.isArray(fallback) && fallback.length > 0) {
        savedUnits = fallback;
      }
    }
    if (!savedUnits || savedUnits.length === 0) {
      savedUnits = (dataService.getOrgUnits() as any[]) || [];
    }

    const unitNamesFromEmployees = activeEmployeeRows.map((employee) => String(employee.department || '').trim()).filter(Boolean);
    const unitsByName = new Map<string, TaskOrgUnit>();
    savedUnits.forEach((unit: any) => {
      const name = String(unit?.name || '').trim();
      if (name && unit?.status !== 'Tạm ngưng') {
        unitsByName.set(name, {
          key: unit.key || unit.id,
          departmentId: unit.departmentId || unit.key || unit.id,
          code: unit.code,
          name,
          parentUnit: unit.parentUnit ? String(unit.parentUnit).trim() : undefined,
          parentUnitId: unit.parentUnitId ? String(unit.parentUnitId).trim() : undefined,
          manager: unit.manager,
          managerId: unit.managerId ? String(unit.managerId).trim() : undefined,
          managerIds: Array.isArray(unit.managerIds) ? unit.managerIds.map(String).filter(Boolean) : undefined,
          status: unit.status || 'Đang hoạt động',
        });
      }
    });
    unitNamesFromEmployees.forEach((name) => {
      if (!unitsByName.has(name)) unitsByName.set(name, { name, status: 'Đang hoạt động' });
    });
    setOrgUnits(Array.from(unitsByName.values()).sort((left, right) => left.name.localeCompare(right.name, 'vi')));

    const allEmployees: TaskAssignee[] = activeEmployeeRows
      .map<TaskAssignee | null>((employee) => {
        const canonicalId = resolveCanonicalEmployeeId(employee);
        if (!canonicalId) return null;
        return {
          id: canonicalId,
          name: employee.name || employee.fullName || '',
          employeeCode: employee.employeeCode || employee.code || '',
          department: employee.department || '',
          position: employee.position || '',
          role: 'USER',
        };
      })
      .filter((item): item is TaskAssignee => Boolean(item && item.id && item.name));

    try {
      const taskResponse = await tasksApi.getAll();
      if (Array.isArray(taskResponse?.data?.data)) {
        setTasks(taskResponse.data.data);
        setTaskDataSource('server');
      } else {
        setTasks(dataService.getEnterpriseTasks());
        setTaskDataSource('cache');
      }
    } catch {
      setTasks(dataService.getEnterpriseTasks());
      setTaskDataSource('cache');
    }

    try {
      const assigneeResponse = await tasksApi.getAssignees();
      const apiList = Array.isArray(assigneeResponse?.data?.data)
        ? assigneeResponse.data.data.filter((person) => Boolean(person?.id) && person?.role !== 'ADMIN')
        : [];
      const combinedById = new Map<string, TaskAssignee>();
      apiList.forEach((person) => {
        const canonicalId = String(person.id || '').trim();
        if (canonicalId) combinedById.set(canonicalId, person);
      });
      allEmployees.forEach((employee) => {
        if (!employee.id) return;
        combinedById.set(employee.id, { ...combinedById.get(employee.id), ...employee });
      });
      const combined = Array.from(combinedById.values())
        .filter((person) => Boolean(person.id && person.name))
        .sort((left, right) => left.name.localeCompare(right.name, 'vi'));
      setAssignees(combined.length ? combined : allEmployees);
    } catch {
      setAssignees(allEmployees);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();

    const handleSync = () => {
      void loadData();
    };

    window.addEventListener('kiyovn_task_updated', handleSync);
    window.addEventListener('storage', handleSync);
    const unsub = dataService.subscribe(() => {
      void loadData();
    });

    return () => {
      window.removeEventListener('kiyovn_task_updated', handleSync);
      window.removeEventListener('storage', handleSync);
      unsub();
    };
  }, [isEmployee]);

  // Real-time polling via GET every 10 seconds for Trao đổi and Task updates
  useEffect(() => {
    if (!commentModalOpen && !drawerOpen) return;
    const taskId = selectedTask?.key || selectedTask?.id || selectedTask?.taskCode;
    if (!taskId) return;

    const pollTask = async () => {
      try {
        const response = await tasksApi.getOne(String(taskId));
        if (response?.data?.task) {
          const freshTask = response.data.task;
          setSelectedTask((current) => {
            if (!current) return freshTask;
            return { ...current, ...freshTask };
          });
          setTasks((current) =>
            current.map((item) =>
              item.key === freshTask.key || item.taskCode === freshTask.taskCode
                ? { ...item, ...freshTask }
                : item
            )
          );
        }
      } catch {
        const localTasks = dataService.getEnterpriseTasks();
        const found = localTasks.find((t) => t.key === taskId || t.taskCode === taskId);
        if (found) {
          setSelectedTask((current) => (current ? { ...current, ...found } : found));
        }
      }
    };

    const intervalId = setInterval(pollTask, 10000);
    return () => clearInterval(intervalId);
  }, [commentModalOpen, drawerOpen, selectedTask?.key, selectedTask?.id, selectedTask?.taskCode]);

  const allowedAssignees = useMemo(() => {
    if (!isEmployee) return assignees;

    // 1. Các đơn vị được quản lý (trực tiếp + cấp dưới)
    const myUnits = allManagedUnits.length > 0 ? allManagedUnits : directManagedUnits;
    const userDepts = getEmpDepts(user).map(normalizeName);
    const userName = normalizeName(user?.name || '');
    const userCode = String((user as any)?.employeeCode || (user as any)?.code || '').trim().toLowerCase();

    // Tập hợp tên và mã các đơn vị mà user quản lý hoặc thuộc về
    const userUnitNames = new Set<string>();
    myUnits.forEach((u) => {
      userUnitNames.add(normalizeName(u.name));
      if (u.code) userUnitNames.add(normalizeName(u.code));
    });
    userDepts.forEach((d) => userUnitNames.add(d));

    // 2. Lọc tất cả nhân sự thuộc các đơn vị được quản lý hoặc cùng phòng ban với user
    const unitEmployees = localEmployees.filter((emp) => {
      if (myUnits.some((u) => isEmpInUnit(emp, u))) return true;

      const empDepts = getEmpDepts(emp).map(normalizeName);
      if (empDepts.some((d) => userUnitNames.has(d) || userDepts.some((ud) => d === ud || d.includes(ud) || ud.includes(d)))) {
        return true;
      }

      const empName = normalizeName(emp.name || emp.fullName);
      const empCode = String(emp.employeeCode || emp.code || '').trim().toLowerCase();
      if (emp.id === user?.id || (userCode && empCode === userCode) || (userName && empName === userName)) {
        return true;
      }

      return false;
    });

    const mappedList: TaskAssignee[] = unitEmployees
      .map<TaskAssignee | null>((emp) => {
        const canonicalId = resolveCanonicalEmployeeId(emp);
        if (!canonicalId) return null;
        return {
          id: canonicalId,
          name: emp.name || emp.fullName || '',
          employeeCode: emp.employeeCode || emp.code || '',
          department: typeof emp.department === 'string' ? emp.department : Array.isArray(emp.department) ? emp.department.join(', ') : '',
          position: typeof emp.position === 'string' ? emp.position : Array.isArray(emp.position) ? emp.position.join(', ') : '',
          role: 'USER',
        };
      })
      .filter((item): item is TaskAssignee => Boolean(item && item.id && item.name));

    // Đảm bảo user hiện tại có định danh thực tế luôn có mặt
    const currentUserId = String(user?.id || '').trim();
    const hasSelf = currentUserId ? mappedList.some((p) => p.id === currentUserId) : false;
    if (!hasSelf && currentUserId && user) {
      mappedList.unshift({
        id: currentUserId,
        name: user.name || '',
        employeeCode: (user as any).employeeCode || (user as any).code || '',
        department: (user as any).department || '',
        position: (user as any).position || '',
        role: 'USER' as const,
      });
    }

    if (mappedList.length <= 1 && localEmployees.length > 0) {
      const fallbackEmps = localEmployees
        .filter((emp) => {
          if (!resolveCanonicalEmployeeId(emp)) return false;
          const empDepts = getEmpDepts(emp).map(normalizeName);
          return userDepts.some((ud) => empDepts.some((d) => d.includes(ud) || ud.includes(d)));
        })
        .map((emp) => ({
          id: resolveCanonicalEmployeeId(emp),
          name: emp.name || emp.fullName || '',
          employeeCode: emp.employeeCode || emp.code || '',
          department: typeof emp.department === 'string' ? emp.department : Array.isArray(emp.department) ? emp.department.join(', ') : '',
          position: typeof emp.position === 'string' ? emp.position : Array.isArray(emp.position) ? emp.position.join(', ') : '',
          role: 'USER' as const,
        }))
        .filter((item) => Boolean(item.id && item.name));
      if (fallbackEmps.length > 0) {
        return fallbackEmps;
      }
    }

    return mappedList.length > 0 ? mappedList : assignees;
  }, [isEmployee, allManagedUnits, directManagedUnits, localEmployees, assignees, user]);

  const getUnitManager = (unitName?: string): TaskAssignee | null => {
    if (!unitName) return null;
    const targetUnit = orgUnits.find((u) => normalizeName(u.name) === normalizeName(unitName) || u.name === unitName);

    // 1. Ưu tiên tra cứu trực tiếp theo canonical managerIds / managerId
    const canonicalManagerIds = targetUnit
      ? (Array.isArray(targetUnit.managerIds) && targetUnit.managerIds.length > 0
          ? targetUnit.managerIds
          : targetUnit.managerId
            ? [targetUnit.managerId]
            : [])
      : [];
    for (const mgrId of canonicalManagerIds) {
      const match =
        assignees.find((person) => person.id === mgrId) ||
        localEmployees.find((emp) => resolveCanonicalEmployeeId(emp) === mgrId);
      if (match) {
        const canonicalId = resolveCanonicalEmployeeId(match);
        if (canonicalId) {
          return {
            id: canonicalId,
            name: match.name || match.fullName || '',
            employeeCode: match.employeeCode || match.code || '',
            department: match.department || unitName,
            position: match.position || '',
            role: 'USER' as const,
          };
        }
      }
    }

    // 2. Đọc tương thích ngược nếu đơn vị cũ chỉ có chuỗi manager
    const rawManagerName = targetUnit?.manager ? String(targetUnit.manager).trim() : '';
    if (canonicalManagerIds.length === 0 && rawManagerName && rawManagerName !== 'Chưa phân công') {
      const match = assignees.find((person) =>
        normalizeName(person.name) === normalizeName(rawManagerName) ||
        person.employeeCode === rawManagerName ||
        person.id === rawManagerName
      ) || localEmployees.find((emp) =>
        normalizeName(emp.name || emp.fullName) === normalizeName(rawManagerName) ||
        emp.employeeCode === rawManagerName ||
        emp.code === rawManagerName ||
        resolveCanonicalEmployeeId(emp) === rawManagerName
      );

      if (match) {
        const canonicalId = resolveCanonicalEmployeeId(match);
        if (canonicalId) {
          return {
            id: canonicalId,
            name: match.name || match.fullName || '',
            employeeCode: match.employeeCode || match.code || '',
            department: match.department || unitName,
            position: match.position || '',
            role: 'USER' as const,
          };
        }
      }
    }

    // 3. Nếu đơn vị có nhân sự, tìm quản lý trực tiếp trong danh sách nhân sự thật có ID chuẩn
    const unitEmployees = localEmployees.filter(
      (employee) => Boolean(resolveCanonicalEmployeeId(employee)) && isEmpInUnit(employee, targetUnit || { name: unitName }),
    );

    if (unitEmployees.length > 0) {
      const top = unitEmployees.find((e) => {
        const pos = String(e.position || '').toLowerCase();
        return pos.includes('trưởng') || pos.includes('giám đốc') || pos.includes('head') || pos.includes('lead');
      }) || unitEmployees[0];

      const canonicalId = resolveCanonicalEmployeeId(top);
      if (canonicalId) {
        return {
          id: canonicalId,
          name: top.name || top.fullName || '',
          employeeCode: top.employeeCode || top.code || '',
          department: top.department || unitName,
          position: top.position || '',
          role: 'USER' as const,
        };
      }
    }

    return null;
  };

  const assigneesForUnit = (unitName?: string) => {
    const base = isEmployee ? allowedAssignees : assignees;
    if (!unitName) return base;

    // 1. Khi ở mode Admin: chỉ hiện Trưởng đơn vị của đơn vị đã chọn
    if (!isEmployee) {
      const manager = getUnitManager(unitName);
      if (manager && manager.id) {
        return [manager];
      }
      return [];
    }

    // 2. Khi ở mode Employee (Trưởng đơn vị giao việc):
    const isChildUnit = childManagedUnits.some((u) => normalizeName(u.name) === normalizeName(unitName));
    if (isChildUnit) {
      // Nếu là đơn vị cấp dưới: nếu có Trưởng đơn vị con riêng thì chỉ hiện Trưởng đơn vị con đó
      const childMgr = getUnitManager(unitName);
      if (childMgr && childMgr.id && childMgr.id !== user?.id && normalizeName(childMgr.name) !== normalizeName(user?.name)) {
        return [childMgr];
      }
    }

    // Lọc các nhân sự thuộc đơn vị đã chọn
    const targetUnit = orgUnits.find((u) => normalizeName(u.name) === normalizeName(unitName) || u.name === unitName);
    if (targetUnit) {
      const members = base.filter((p) => isEmpInUnit(p, targetUnit));
      if (members.length > 0) return members;
    }

    return base;
  };

  const unitAssignees = assigneesForUnit(selectedUnit);

  const updateTaskInState = (task: EnterpriseTask) => {
    setSelectedTask(task);
    setTasks((current) => current.map((item) => item.key === task.key ? { ...item, ...task } : item));
  };

  const openTask = async (taskId: string) => {
    setDrawerOpen(true);
    setDetailLoading(true);
    setComment('');
    try {
      const response = await tasksApi.getOne(taskId);
      if (response?.data?.task) {
        setSelectedTask(response.data.task);
        return;
      }
    } catch {
      // fallback to local dataService
    } finally {
      setDetailLoading(false);
    }
    const local = dataService.getEnterpriseTasks();
    const match = local.find((task: any) => task.key === taskId || task.taskCode === taskId || task.id === taskId);
    setSelectedTask(match || tasks.find((task) => task.key === taskId || task.taskCode === taskId) || null);
  };

  const openCreateTask = () => {
    form.resetFields();
    setSelectedUnit(undefined);
    const defaultDueDate = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
    form.setFieldsValue({
      priority: 'Trung bình',
      unitName: undefined,
      assigneeIds: [],
      collaboratorIds: [],
      dueDate: defaultDueDate,
    });
    setModalOpen(true);
  };

  const handleUnitChange = (unitName?: string) => {
    setSelectedUnit(unitName);
    if (unitName) {
      if (!isEmployee) {
        const manager = getUnitManager(unitName);
        if (manager && manager.id) {
          form.setFieldsValue({ assigneeIds: [manager.id] });
        } else {
          form.setFieldsValue({ assigneeIds: [] });
        }
      } else {
        const isChildUnit = childManagedUnits.some((u) => normalizeName(u.name) === normalizeName(unitName));
        if (isChildUnit) {
          const childMgr = getUnitManager(unitName);
          if (childMgr && childMgr.id && childMgr.id !== user?.id && normalizeName(childMgr.name) !== normalizeName(user?.name)) {
            form.setFieldsValue({ assigneeIds: [childMgr.id] });
            return;
          }
        }
        form.setFieldsValue({ assigneeIds: [] });
      }
    } else {
      form.setFieldsValue({ assigneeIds: [] });
    }
  };

  const handleCreate = async (values: any) => {
    const validIds = new Set((isEmployee ? allowedAssignees : assignees).map((p) => p.id).filter(Boolean));
    const assigneeIds = (Array.isArray(values.assigneeIds) ? values.assigneeIds : []).filter((id: string) => validIds.has(id));
    if (!assigneeIds.length) {
      message.error('Vui lòng chọn ít nhất một người thực hiện hợp lệ trong hệ thống.');
      return;
    }
    if (!values.taskTitle || !String(values.taskTitle).trim()) {
      message.error('Vui lòng nhập tên nhiệm vụ.');
      return;
    }
    const defaultDueDate = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
    const dueDate = values.dueDate ? String(values.dueDate).trim() : defaultDueDate;
    const validCollabIds = (Array.isArray(values.collaboratorIds) ? values.collaboratorIds : []).filter((id: string) => validIds.has(id));
    const payload = {
      taskCode: values.taskCode,
      taskTitle: String(values.taskTitle).trim(),
      description: values.description || '',
      projectName: values.unitName || '',
      priority: values.priority || 'Trung bình',
      dueDate,
      collaboratorIds: validCollabIds,
    };
    try {
      for (const assigneeId of assigneeIds) {
        await tasksApi.create({ ...payload, assigneeId, collaboratorIds: payload.collaboratorIds.filter((id: string) => id !== assigneeId) });
      }
      message.success(`Đã thêm nhiệm vụ cho ${assigneeIds.length} người thực hiện.`);
      setModalOpen(false);
      window.dispatchEvent(new Event('kiyovn_task_updated'));
      await loadData();
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không thể giao nhiệm vụ lên máy chủ. Vui lòng thử lại.');
    }
  };

  const completeTask = async (task: EnterpriseTask) => {
    try {
      const response = await tasksApi.update(task.key, { status: 'Hoàn thành', progress: 100 });
      if (response?.data?.task) {
        updateTaskInState(response.data.task);
      }
      window.dispatchEvent(new Event('kiyovn_task_updated'));
      message.success('Đã nghiệm thu và hoàn thành nhiệm vụ.');
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không thể cập nhật hoàn thành nhiệm vụ trên máy chủ.');
    }
  };

  const openEditTask = (task: EnterpriseTask) => {
    setSelectedTask(task);
    editForm.setFieldsValue({
      taskCode: task.taskCode,
      taskTitle: task.taskTitle,
      priority: task.priority || 'Trung bình',
      unitName: task.projectName || 'Không có đơn vị',
      assignee: task.assignee || '',
      dueDate: task.dueDate || new Date().toISOString().slice(0, 10),
      description: task.description || '',
      status: task.status || 'Đang thực hiện',
      progress: task.progress ?? 0,
    });
    setEditModalOpen(true);
  };

  const handleEdit = async (values: any) => {
    if (!selectedTask) return;
    if (!values.taskTitle || !String(values.taskTitle).trim()) {
      message.error('Vui lòng nhập tên nhiệm vụ.');
      return;
    }
    const payload: any = {
      taskTitle: String(values.taskTitle).trim(),
      description: values.description || '',
      priority: values.priority || 'Trung bình',
      dueDate: values.dueDate ? String(values.dueDate).trim() : selectedTask.dueDate,
      status: values.status || selectedTask.status,
      progress: typeof values.progress === 'number' ? values.progress : Number(values.progress) || 0,
    };

    try {
      const response = await tasksApi.update(selectedTask.key, payload);
      if (response?.data?.task) {
        updateTaskInState(response.data.task);
      } else {
        updateTaskInState({ ...selectedTask, ...payload });
      }
      message.success('Đã cập nhật nhiệm vụ thành công.');
      setEditModalOpen(false);
      window.dispatchEvent(new Event('kiyovn_task_updated'));
      await loadData();
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không thể cập nhật nhiệm vụ lên máy chủ. Vui lòng thử lại.');
    }
  };

  const deleteTask = (task: EnterpriseTask) => {
    Modal.confirm({
      title: 'Xác nhận xóa nhiệm vụ',
      content: `Bạn có chắc chắn muốn xóa nhiệm vụ "${task.taskTitle}" (${task.taskCode}) không?`,
      okText: 'Xóa nhiệm vụ',
      okType: 'danger',
      cancelText: 'Hủy',
      onOk: async () => {
        try {
          await tasksApi.remove(task.key);
          setTasks((prev) => prev.filter((t) => t.key !== task.key));
          window.dispatchEvent(new Event('kiyovn_task_updated'));
          message.success('Đã xóa nhiệm vụ thành công.');
        } catch (err: any) {
          message.error(err?.response?.data?.message || 'Không thể xóa nhiệm vụ trên máy chủ.');
        }
      },
    });
  };

  const addComment = async () => {
    if (!selectedTask || !comment.trim()) return;
    try {
      const response = await tasksApi.addComment(selectedTask.key, comment.trim());
      if (response?.data?.task) {
        updateTaskInState(response.data.task);
      }
      window.dispatchEvent(new Event('kiyovn_task_updated'));
      setComment('');
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không thể gửi bình luận lên máy chủ.');
    }
  };

  const [submittingReport, setSubmittingReport] = useState(false);

  const autoCalculateStatus = (prog: number): EnterpriseTask['status'] => {
    if (prog >= 100) return isEmployee ? 'Chờ nghiệm thu' : 'Hoàn thành';
    if (prog > 0) return 'Đang thực hiện';
    return 'Chưa bắt đầu';
  };

  const canReportTask = (task: EnterpriseTask) => task.status !== 'Hoàn thành';

  const openReport = (task: EnterpriseTask) => {
    setSelectedTask(task);
    setReportContent('');
    setReportFiles([]);
    setReportProgress(String(task.progress));
    setReportStatus(autoCalculateStatus(task.progress));
    setReportModalOpen(true);
  };

  const openAllReports = async () => {
    setAllReportsModalOpen(true);
    const taskId = selectedTask?.key || selectedTask?.id || selectedTask?.taskCode;
    if (!taskId) return;
    try {
      const response = await tasksApi.getOne(String(taskId));
      if (response?.data?.task) {
        setSelectedTask(response.data.task);
      }
    } catch {
      const localTasks = dataService.getEnterpriseTasks();
      const found = localTasks.find((t: any) => t.key === taskId || t.id === taskId || t.taskCode === taskId);
      if (found) {
        setSelectedTask((cur) => (cur ? { ...cur, ...found } : found));
      }
    }
  };

  const handleReportProgressChange = (val: string) => {
    setReportProgress(val);
    const num = Number(val) || 0;
    setReportStatus(autoCalculateStatus(num));
  };

  const handleOpenAttachment = async (attachment: TaskReportAttachment) => {
    try {
      let blob: Blob | null = null;
      try {
        const response = await filesApi.download(attachment.key);
        if (response?.data) {
          blob = response.data;
        }
      } catch {
        blob = await getFileBlob(attachment.key);
      }

      if (!blob) {
        message.error(`Không tìm thấy nội dung tệp ${attachment.name}.`);
        return;
      }

      const url = URL.createObjectURL(blob);
      setPreviewAttachment(attachment);
      setPreviewBlobUrl(url);
    } catch (error: any) {
      message.error(error?.response?.data?.message || `Không thể mở tệp ${attachment.name}.`);
      return;
    }
  };

  const closePreviewAttachment = () => {
    if (previewBlobUrl) {
      URL.revokeObjectURL(previewBlobUrl);
    }
    setPreviewAttachment(null);
    setPreviewBlobUrl(null);
  };

  const downloadAttachment = async (attachment: TaskReportAttachment) => {
    try {
      let blob: Blob | null = null;
      try {
        const response = await filesApi.download(attachment.key);
        if (response?.data) {
          blob = response.data;
        }
      } catch {
        blob = await getFileBlob(attachment.key);
      }

      if (!blob) {
        message.error(`Không tìm thấy nội dung tệp ${attachment.name}.`);
        return;
      }

      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = attachment.name;
      anchor.click();
      URL.revokeObjectURL(url);
    } catch (error: any) {
      message.error(error?.response?.data?.message || 'Không thể tải tệp đính kèm.');
      return;
    }
  };

  const submitReport = async () => {
    if (!selectedTask || submittingReport) return;
    const progress = Number(reportProgress);
    if (!Number.isInteger(progress) || progress < 0 || progress > 100) {
      message.error('Tiến độ phải là số nguyên từ 0 đến 100.');
      return;
    }
    if (!reportContent.trim() && !reportFiles.length) {
      message.error('Hãy nhập nội dung báo cáo hoặc đính kèm tệp.');
      return;
    }
    if (reportFiles.length > 10) {
      message.error('Mỗi báo cáo được đính kèm tối đa 10 tệp.');
      return;
    }

    setSubmittingReport(true);
    const uploadedFileIds: string[] = [];
    let reportSaved = false;
    try {
      const computedStatus = autoCalculateStatus(progress);
      const attachments: TaskReportAttachment[] = [];

      for (let index = 0; index < reportFiles.length; index++) {
        const fileObj = reportFiles[index];
        const rawFile: File = (fileObj as any).originFileObj || fileObj;
        if (!(rawFile instanceof Blob)) throw new Error(`Không đọc được tệp ${index + 1}. Vui lòng chọn lại tệp.`);
        if (rawFile.size > 50 * 1024 * 1024) throw new Error(`Tệp ${rawFile.name} vượt quá giới hạn 50 MB.`);
        const uploaded = await filesApi.upload(rawFile, rawFile.name || `tep-${index + 1}`, undefined, 'task-report');
        const file = uploaded?.data?.file;
        if (!file?.id || file.originModule !== 'task-report') throw new Error(`Máy chủ chưa lưu được tệp ${rawFile.name}.`);
        uploadedFileIds.push(file.id);
        attachments.push({
          id: file.id,
          key: file.id,
          name: file.name,
          size: file.sizeBytes,
          type: file.mime || 'application/octet-stream',
        });
      }

      const report = {
        content: cleanDashes(reportContent),
        progress,
        status: computedStatus,
        attachments,
      };

      const taskId = selectedTask.key || selectedTask.id || selectedTask.taskCode;
      const response = await tasksApi.addReport(String(taskId), report);
      if (!response?.data?.task) throw new Error('Máy chủ không xác nhận đã lưu báo cáo.');
      reportSaved = true;
      updateTaskInState(response.data.task);

      setReportModalOpen(false);
      setReportContent('');
      setReportFiles([]);
      window.dispatchEvent(new Event('kiyovn_task_updated'));
      message.success('Đã gửi báo cáo tiến độ thành công.');
    } catch (err: any) {
      console.error('Error submitting task report:', err);
      message.error(err?.response?.data?.message || err?.message || 'Có lỗi xảy ra khi gửi báo cáo. Vui lòng thử lại.');
    } finally {
      if (!reportSaved && uploadedFileIds.length) {
        await Promise.allSettled(uploadedFileIds.map(fileId => filesApi.remove(fileId)));
      }
      setSubmittingReport(false);
    }
  };

  const summary = useMemo(() => ({
    total: tasks.length,
    inProgress: tasks.filter((task) => task.status === 'Đang thực hiện').length,
    waitingReview: tasks.filter((task) => task.status === 'Chờ nghiệm thu').length,
    overdue: tasks.filter((task) => task.status !== 'Hoàn thành' && task.dueDate < new Date().toISOString().slice(0, 10)).length,
  }), [tasks]);

  const filteredTasks = useMemo(() => {
    const list = tasks.filter((task) => {
      const text = searchText.toLowerCase();
      const matchSearch = [task.taskCode, task.taskTitle, task.projectName, task.assignee].some((value) => (value || '').toLowerCase().includes(text));
      if (!matchSearch) return false;
      if (filterTab === 'urgent') return task.priority === 'Khẩn cấp';
      if (filterTab === 'in-progress') return task.status === 'Đang thực hiện';
      if (filterTab === 'waiting-review') return task.status === 'Chờ nghiệm thu';
      if (filterTab === 'completed') return task.status === 'Hoàn thành';
      return true;
    });

    // Sắp xếp: Mới nhất ở trên cùng, cũ nhất ở dưới cùng
    return [...list].sort((a, b) => {
      const timeA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
      const timeB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
      if (timeA && timeB && timeA !== timeB) return timeB - timeA;

      const codeA = String(a.taskCode || a.key || '');
      const codeB = String(b.taskCode || b.key || '');
      if (codeA && codeB && codeA !== codeB) return codeB.localeCompare(codeA, undefined, { numeric: true });

      return String(b.key || '').localeCompare(String(a.key || ''), undefined, { numeric: true });
    });
  }, [tasks, searchText, filterTab]);

  const matrixToday = vietnamCalendarDate();
  const eisenhowerGroups = useMemo(
    () => buildEisenhowerMatrix(filteredTasks, matrixToday),
    [filteredTasks, matrixToday],
  );
  const taskReportRows = useMemo(() => buildTaskReport(filteredTasks, taskReportKind, user?.id), [filteredTasks, taskReportKind, user?.id]);
  const exportTaskReport = () => {
    const reportName = TASK_REPORT_OPTIONS.find(option => option.value === taskReportKind)?.label || 'Báo cáo nhiệm vụ';
    downloadFile(`bao-cao-nhiem-vu-${taskReportKind}.xlsx`, generateValidXlsxBlob(taskReportExportRows(taskReportKind, taskReportRows)));
    message.success(`Đã xuất ${reportName.toLocaleLowerCase('vi')} thành công.`);
  };

  const columns = [
    { title: 'Mã, hạn xử lý', key: 'code', width: 150, render: (_: unknown, task: EnterpriseTask) => <div><div style={{ color: '#009688', display: 'flex', gap: 6, alignItems: 'center' }}><CheckSquareOutlined /> {task.taskCode}</div><div style={{ marginTop: 3, fontSize: 12, color: task.dueDate < new Date().toISOString().slice(0, 10) && task.status !== 'Hoàn thành' ? '#DC2626' : '#64748B' }}>Hạn: {task.dueDate}</div></div> },
    { title: 'Nhiệm vụ / đơn vị', key: 'title', render: (_: unknown, task: EnterpriseTask) => <div><div style={{ color: 'var(--text-primary, #0F172A)' }}>{task.taskTitle}</div>{task.projectName && <div style={{ marginTop: 2, fontSize: 12, color: '#009688' }}>{task.projectName}</div>}</div> },
    { title: 'Người thực hiện', dataIndex: 'assignee', key: 'assignee', width: 190, render: (assignee: string) => <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}><UserOutlined style={{ color: '#009688' }} />{assignee}</span> },
    { title: 'Ưu tiên', dataIndex: 'priority', key: 'priority', width: 120, render: (priority: TaskPriority) => <Tag color={priorityColor(priority)}>{priority}</Tag> },
    { title: 'Tiến độ', key: 'progress', width: 145, render: (_: unknown, task: EnterpriseTask) => <div><Progress percent={task.progress} showInfo={false} strokeColor={task.status === 'Hoàn thành' ? '#16A34A' : '#009688'} /><span style={{ fontSize: 12, color: 'var(--text-secondary, #475569)' }}>{task.progress}%</span></div> },
    {
      title: 'Thao tác',
      key: 'actions',
      width: isEmployee ? 120 : 200,
      render: (_: unknown, task: EnterpriseTask) => (
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'nowrap', whiteSpace: 'nowrap' }}>
          <Button icon={<EyeOutlined />} onClick={() => void openTask(task.key)}>
            Chi tiết
          </Button>
          {!isEmployee && (
            <Button icon={<EditOutlined />} onClick={() => openEditTask(task)}>
              Sửa
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div style={{ padding: '16px 10px', width: '100%', boxSizing: 'border-box' }}>
      <div style={{ marginBottom: 12 }}><ContextualAlertBanner moduleKey="tasks" /></div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 14, marginBottom: 16 }}>
        {[['Tổng nhiệm vụ', `${summary.total} nhiệm vụ`, '#009688'], ['Đang thực hiện', `${summary.inProgress} nhiệm vụ`, '#2563EB'], ['Chờ nghiệm thu', `${summary.waitingReview} nhiệm vụ`, '#D97706'], ['Đang quá hạn', `${summary.overdue} nhiệm vụ`, summary.overdue ? '#DC2626' : '#16A34A']].map(([label, value, color]) => <div key={label} style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: '14px 18px' }}><div style={{ color: 'var(--text-muted, #64748B)', fontSize: 13 }}>{label}</div><div style={{ color, fontSize: 22, marginTop: 5 }}>{value}</div></div>)}
      </div>

      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'center', flexWrap: 'wrap', marginBottom: 12 }}>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
          {[['all', 'Tất cả'], ['urgent', 'Khẩn cấp'], ['in-progress', 'Đang thực hiện'], ['waiting-review', 'Chờ nghiệm thu'], ['completed', 'Hoàn thành']].map(([key, label]) => <Button key={key} onClick={() => { setFilterTab(key); setViewMode('list'); }} style={{ background: viewMode === 'list' && filterTab === key ? '#E0F2F1' : '#FFF', borderColor: viewMode === 'list' && filterTab === key ? '#009688' : '#CBD5E1', color: viewMode === 'list' && filterTab === key ? '#00796B' : '#475569' }}>{label}</Button>)}
          <Button aria-pressed={viewMode === 'list'} onClick={() => setViewMode('list')} style={{ background: viewMode === 'list' ? '#E0F2F1' : '#FFF', borderColor: viewMode === 'list' ? '#009688' : '#CBD5E1', color: viewMode === 'list' ? '#00796B' : '#475569' }}>Danh sách</Button>
          <Button aria-pressed={viewMode === 'eisenhower'} onClick={() => { setFilterTab('all'); setViewMode('eisenhower'); }} style={{ background: viewMode === 'eisenhower' ? '#E0F2F1' : '#FFF', borderColor: viewMode === 'eisenhower' ? '#009688' : '#CBD5E1', color: viewMode === 'eisenhower' ? '#00796B' : '#475569' }}>Ma trận Eisenhower</Button>
          <Button aria-pressed={viewMode === 'reports'} icon={<BarChartOutlined />} onClick={() => { setFilterTab('all'); setViewMode('reports'); }} style={{ background: viewMode === 'reports' ? '#E0F2F1' : '#FFF', borderColor: viewMode === 'reports' ? '#009688' : '#CBD5E1', color: viewMode === 'reports' ? '#00796B' : '#475569' }}>Báo cáo</Button>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}><Input prefix={<SearchOutlined style={{ color: '#94A3B8' }} />} placeholder="Mã, tên việc, đơn vị, người làm..." value={searchText} onChange={(event) => setSearchText(event.target.value)} allowClear style={{ width: 270 }} /><Button icon={<ReloadOutlined />} onClick={() => void loadData()}>Tải lại</Button>{canCreateTask && <Button type="primary" icon={<PlusOutlined />} onClick={openCreateTask} style={{ background: '#009688', borderColor: '#009688' }}>Thêm nhiệm vụ</Button>}<HelpGuideButton guideKey="tasks" /></div>
      </div>

      <Spin spinning={loading} tip="Đang tải nhiệm vụ...">
        {viewMode === 'list' ? (
          <div className="transparent-table-card"><KTable dataSource={filteredTasks} columns={columns} pagination={{ pageSize: 8 }} /></div>
        ) : viewMode === 'eisenhower' ? (
          <section data-testid="eisenhower-matrix" aria-label="Ma trận Eisenhower" style={{ width: '100%' }}>
            <div style={{ color: 'var(--text-muted, #64748B)', fontSize: 13, margin: '0 0 12px' }}>
              Phân loại theo dữ liệu nhiệm vụ: ưu tiên Cao/Khẩn cấp là quan trọng; ưu tiên Khẩn cấp hoặc hạn đến hôm nay/quá hạn là khẩn cấp. Nhiệm vụ đã hoàn thành được ẩn. Ngày tính theo múi giờ Việt Nam.
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 320px), 1fr))', gap: 14 }}>
              {eisenhowerGroups.map(group => {
                const color = eisenhowerColors[group.key];
                return (
                  <section key={group.key} data-testid={`eisenhower-quadrant-${group.key}`} aria-label={group.title} style={{ minWidth: 0, border: `1px solid ${color.border}`, borderRadius: 8, background: color.background, padding: 14 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10, marginBottom: 10 }}>
                      <div>
                        <div style={{ color: color.accent, fontSize: 15 }}>{group.title}</div>
                        <div style={{ color: 'var(--text-muted, #64748B)', fontSize: 12, marginTop: 3 }}>{group.axis}</div>
                      </div>
                      <Tag color={group.tasks.length ? 'blue' : 'default'}>{group.tasks.length} nhiệm vụ</Tag>
                    </div>
                    {group.tasks.length ? (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                        {group.tasks.map(task => (
                          <button key={task.key} type="button" onClick={() => void openTask(task.key)} style={{ width: '100%', textAlign: 'left', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 6, background: 'var(--bg-surface, #FFFFFF)', padding: '10px 11px', cursor: 'pointer', color: 'var(--text-primary, #0F172A)' }}>
                            <span style={{ display: 'block', overflowWrap: 'anywhere' }}>{task.taskTitle}</span>
                            <span style={{ display: 'block', color: 'var(--text-muted, #64748B)', fontSize: 12, marginTop: 5, overflowWrap: 'anywhere' }}>{task.taskCode} - Hạn {task.dueDate || 'Chưa có hạn'}</span>
                            <span style={{ display: 'block', color: 'var(--text-secondary, #475569)', fontSize: 12, marginTop: 3 }}>{task.assignee || 'Chưa có người thực hiện'} - {task.priority}</span>
                          </button>
                        ))}
                      </div>
                    ) : (
                      <div style={{ color: '#94A3B8', fontSize: 13, padding: '12px 4px' }}>Không có nhiệm vụ phù hợp.</div>
                    )}
                  </section>
                );
              })}
            </div>
          </section>
        ) : (
          <section data-testid="task-reports" aria-label="Báo cáo nhiệm vụ" style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 14 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 14 }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--text-primary, #0F172A)', fontSize: 16 }}><BarChartOutlined style={{ color: '#009688' }} />Báo cáo nhiệm vụ</div>
                <div style={{ color: 'var(--text-muted, #64748B)', fontSize: 13, marginTop: 4 }}>Thống kê từ {filteredTasks.length} nhiệm vụ phù hợp với bộ lọc tìm kiếm.</div>
                {taskDataSource === 'cache' && <div role="alert" style={{ color: '#9A3412', background: '#FFF7ED', border: '1px solid #FED7AA', borderRadius: 6, padding: '7px 9px', marginTop: 8, fontSize: 13 }}>Không tải được danh sách từ máy chủ. Báo cáo đang dùng dữ liệu lưu tạm và có thể chưa đồng bộ.</div>}
              </div>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <Select aria-label="Loại báo cáo nhiệm vụ" value={taskReportKind} onChange={(value) => setTaskReportKind(value as TaskReportKind)} options={TASK_REPORT_OPTIONS.map(option => ({ label: option.label, value: option.value }))} style={{ minWidth: 220 }} />
                <Button icon={<FileExcelOutlined />} onClick={exportTaskReport} disabled={!taskReportRows.length}>Xuất Excel</Button>
              </div>
            </div>
            {taskReportRows.length ? (
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: taskReportKind === 'postponed' ? 820 : 560 }}>
                  <thead><tr>{(taskReportKind === 'postponed'
                    ? ['Công việc', 'Số lần lùi hạn', 'Tỷ trọng lượt lùi', 'Tiến độ hiện tại', 'Lịch sử hạn']
                    : ['Nhóm thống kê', 'Số nhiệm vụ', 'Tỷ trọng', 'Tiến độ trung bình']
                  ).map((label, index) => <th key={label} scope="col" style={{ textAlign: index === 0 ? 'left' : 'right', padding: '10px 12px', color: 'var(--text-muted, #64748B)', fontSize: 12, borderBottom: '1px solid var(--border-color, #E2E8F0)' }}>{label}</th>)}</tr></thead>
                  <tbody>{taskReportRows.map(row => <tr key={row.label}>
                    <th scope="row" style={{ textAlign: 'left', padding: '11px 12px', color: 'var(--text-primary, #0F172A)', borderBottom: '1px solid var(--border-color, #E2E8F0)' }}>{row.label}</th>
                    <td style={{ textAlign: 'right', padding: '11px 12px', color: 'var(--text-secondary, #475569)', borderBottom: '1px solid var(--border-color, #E2E8F0)' }}>{row.count}</td>
                    <td style={{ textAlign: 'right', padding: '11px 12px', color: 'var(--text-secondary, #475569)', borderBottom: '1px solid var(--border-color, #E2E8F0)' }}>{row.percentage}%</td>
                    <td style={{ textAlign: 'right', padding: '11px 12px', color: 'var(--text-secondary, #475569)', borderBottom: '1px solid var(--border-color, #E2E8F0)' }}>{row.averageProgress === null ? '-' : `${row.averageProgress}%`}</td>
                    {taskReportKind === 'postponed' && <td style={{ whiteSpace: 'pre-line', padding: '11px 12px', color: 'var(--text-secondary, #475569)', fontSize: 12, borderBottom: '1px solid var(--border-color, #E2E8F0)' }}>{row.details}</td>}
                  </tr>)}</tbody>
                </table>
              </div>
            ) : <div style={{ padding: '28px 12px', textAlign: 'center', color: 'var(--text-muted, #64748B)' }}>{taskReportKind === 'postponed' ? 'Chưa có nhiệm vụ nào được ghi nhận lùi hạn.' : 'Chưa có nhiệm vụ để lập báo cáo.'}</div>}
          </section>
        )}
      </Spin>

      <Modal title={isEmployee ? 'Thêm nhiệm vụ' : 'Giao nhiệm vụ mới'} open={modalOpen} onCancel={() => setModalOpen(false)} footer={null} width={620}>
        <Form form={form} layout="vertical" onFinish={handleCreate} style={{ marginTop: 14 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}><Form.Item name="taskCode" label="Mã nhiệm vụ"><Input readOnly placeholder="Tự động tạo khi lưu" /></Form.Item><Form.Item name="priority" label="Độ ưu tiên" rules={[{ required: true }]}><Select options={['Khẩn cấp', 'Cao', 'Trung bình', 'Thấp'].map((item) => ({ label: item, value: item }))} /></Form.Item></div>
          <Form.Item name="taskTitle" label="Tên nhiệm vụ" rules={[{ required: true }]}><Input placeholder="Ví dụ: Hoàn thiện báo cáo doanh thu tháng" /></Form.Item>
          {availableUnits.length > 0 && (
            <Form.Item name="unitName" label="Đơn vị">
              <DepartmentSelect
                valueKey="name"
                allowClear
                placeholder="Không chọn đơn vị"
                onChange={(v) => handleUnitChange(String(v || ''))}
              />
            </Form.Item>
          )}
          <Form.Item name="assigneeIds" label="Người thực hiện" rules={[{ required: true, message: 'Vui lòng chọn người thực hiện.' }]}>
            <EmployeeSelect
              multiple
              valueKey="id"
              allowClear
              placeholder={selectedUnit && unitAssignees.length === 0 ? 'Đơn vị này chưa phân công Trưởng đơn vị' : 'Có thể chọn người thực hiện'}
              filter={(emp) => {
                if (!selectedUnit && !isEmployee) return true;
                const empId = String(emp.id || emp.key || '');
                return unitAssignees.some((person) => person && person.id === empId);
              }}
              onCreated={(created) => {
                const cid = String(created.id || created.key || '');
                if (!cid) return;
                setAssignees((prev) => [
                  { id: cid, name: String(created.name || created.fullName || ''), employeeCode: String(created.employeeCode || created.code || ''), department: String(created.department || ''), position: String(created.position || '') } as any,
                  ...prev.filter((p) => p.id !== cid),
                ]);
              }}
            />
          </Form.Item>
          <Form.Item name="collaboratorIds" label="Người liên quan">
            <EmployeeSelect
              multiple
              valueKey="id"
              allowClear
              placeholder="Chọn người cùng phối hợp"
              filter={(emp) => {
                if (!isEmployee) return true;
                const empId = String(emp.id || emp.key || '');
                return allowedAssignees.some((person) => person && person.id === empId);
              }}
              onCreated={(created) => {
                const cid = String(created.id || created.key || '');
                if (!cid) return;
                setAssignees((prev) => [
                  { id: cid, name: String(created.name || created.fullName || ''), employeeCode: String(created.employeeCode || created.code || ''), department: String(created.department || ''), position: String(created.position || '') } as any,
                  ...prev.filter((p) => p.id !== cid),
                ]);
              }}
            />
          </Form.Item>
          <Form.Item name="dueDate" label="Hạn hoàn thành" rules={[{ required: true }]}><Input type="date" /></Form.Item>
          <Form.Item name="description" label="Mô tả / kết quả cần đạt"><Input.TextArea rows={3} placeholder="Nêu rõ yêu cầu, tiêu chí bàn giao..." /></Form.Item>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}><Button onClick={() => setModalOpen(false)}>Hủy</Button><Button type="primary" htmlType="submit" style={{ background: '#009688', borderColor: '#009688' }}>Thêm nhiệm vụ</Button></div>
        </Form>
      </Modal>

      <Modal title="Chỉnh sửa nhiệm vụ" open={editModalOpen} onCancel={() => setEditModalOpen(false)} footer={null} width={620}>
        <Form form={editForm} layout="vertical" onFinish={handleEdit} style={{ marginTop: 14 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <Form.Item name="taskCode" label="Mã nhiệm vụ">
              <Input readOnly disabled style={{ color: 'var(--text-muted, #64748B)' }} />
            </Form.Item>
            <Form.Item name="priority" label="Độ ưu tiên" rules={[{ required: true }]}>
              <Select options={['Khẩn cấp', 'Cao', 'Trung bình', 'Thấp'].map((item) => ({ label: item, value: item }))} />
            </Form.Item>
          </div>
          <Form.Item name="taskTitle" label="Tên nhiệm vụ" rules={[{ required: true, message: 'Vui lòng nhập tên nhiệm vụ.' }]}>
            <Input placeholder="Ví dụ: Hoàn thiện báo cáo doanh thu tháng" />
          </Form.Item>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <Form.Item name="status" label="Trạng thái">
              <Select options={['Chưa bắt đầu', 'Đang thực hiện', 'Chờ nghiệm thu', 'Hoàn thành', 'Tạm dừng'].map((item) => ({ label: item, value: item }))} />
            </Form.Item>
            <Form.Item name="progress" label="Tiến độ">
              <Input type="number" min={0} max={100} />
            </Form.Item>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <Form.Item name="unitName" label="Đơn vị">
              <Input readOnly disabled style={{ color: 'var(--text-muted, #64748B)' }} />
            </Form.Item>
            <Form.Item name="assignee" label="Người thực hiện">
              <Input readOnly disabled style={{ color: 'var(--text-muted, #64748B)' }} />
            </Form.Item>
          </div>
          <Form.Item name="dueDate" label="Hạn hoàn thành" rules={[{ required: true }]}>
            <Input type="date" />
          </Form.Item>
          <Form.Item name="description" label="Mô tả / kết quả cần đạt">
            <Input.TextArea rows={3} placeholder="Nêu rõ yêu cầu, tiêu chí bàn giao..." />
          </Form.Item>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button onClick={() => setEditModalOpen(false)}>Hủy</Button>
            <Button type="primary" htmlType="submit" style={{ background: '#009688', borderColor: '#009688' }}>
              Lưu thay đổi
            </Button>
          </div>
        </Form>
      </Modal>

      <Modal
        title={<div style={{ display: 'flex', alignItems: 'center', gap: 8 }}><EyeOutlined style={{ color: '#009688' }} /><span>Chi tiết nhiệm vụ</span></div>}
        open={drawerOpen}
        onCancel={() => setDrawerOpen(false)}
        footer={null}
        width={720}
        style={{ top: 24 }}
        styles={{ body: { maxHeight: 'calc(85vh - 60px)', overflowY: 'auto' } }}
      >
        {detailLoading && <div style={{ padding: '30px 0', textAlign: 'center' }}><Spin tip="Đang tải chi tiết..." /></div>}
        {!detailLoading && selectedTask && <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div style={{ paddingBottom: 6 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'flex-start' }}>
              <div>
                <div style={{ color: '#009688', fontSize: 13 }}>{selectedTask.taskCode}</div>
                <div style={{ color: 'var(--text-primary, #0F172A)', fontSize: 16, marginTop: 4 }}>{selectedTask.taskTitle}</div>
              </div>
              <Tag color={statusColor(selectedTask.status)}>{selectedTask.status}</Tag>
            </div>
            <div style={{ marginTop: 8, color: 'var(--text-secondary, #475569)', fontSize: 13 }}>
              {[selectedTask.projectName, selectedTask.assignee, `Hạn ${selectedTask.dueDate}`].filter(Boolean).join(' - ')}
            </div>
            {selectedTask.description && (
              <div style={{ marginTop: 10, color: 'var(--text-secondary, #475569)', whiteSpace: 'pre-wrap', fontSize: 14 }}>
                {selectedTask.description}
              </div>
            )}
          </div>

          <div style={{ paddingBottom: 6 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span>Tiến độ hoàn thành</span>
              </div>
              <span style={{ color: selectedTask.status === 'Hoàn thành' ? '#16A34A' : '#009688' }}>{selectedTask.progress}%</span>
            </div>
            <Progress percent={selectedTask.progress} strokeColor={selectedTask.status === 'Hoàn thành' ? '#16A34A' : '#009688'} />
          </div>

          {selectedTask.reports?.length ? (
            <div style={{ paddingBottom: 6 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                <div style={{ color: 'var(--text-primary, #0F172A)', display: 'flex', alignItems: 'center', gap: 6 }}>
                  <FileTextOutlined style={{ color: '#009688' }} /> Báo cáo công việc
                </div>
                <span
                  onClick={() => void openAllReports()}
                  style={{ cursor: 'pointer', color: '#009688', fontSize: 13, userSelect: 'none' }}
                >
                  Xem thêm
                </span>
              </div>
              {(() => {
                const latestReport = selectedTask.reports[0];
                if (!latestReport) return null;
                const attachments = getReportAttachments(latestReport);
                return (
                  <div key={latestReport.key} style={{ padding: '4px 0' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                      <Tag color={statusColor(latestReport.status)} style={{ height: 26, display: 'inline-flex', alignItems: 'center', margin: 0 }}>
                        {latestReport.progress}% {latestReport.status}
                      </Tag>
                      {renderTime(latestReport.createdAt) ? (
                        <span style={{ color: '#94A3B8', fontSize: 12 }}>{renderTime(latestReport.createdAt)}</span>
                      ) : null}
                    </div>
                    {latestReport.content && (
                      <div style={{ marginTop: 6, whiteSpace: 'pre-wrap', color: 'var(--text-secondary, #475569)', fontSize: 13 }}>
                        {cleanDashes(latestReport.content)}
                      </div>
                    )}
                    {attachments.length > 0 && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
                        {attachments.map((attachment) => (
                          <div
                            key={attachment.id}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 6,
                              background: 'var(--bg-surface, #FFFFFF)',
                              border: '1px solid #CBD5E1',
                              borderRadius: 6,
                              padding: '4px 10px',
                              fontSize: 12,
                            }}
                          >
                            <PaperClipOutlined style={{ color: '#009688' }} />
                            <span
                              style={{
                                maxWidth: 190,
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                                color: 'var(--text-primary, #0F172A)',
                              }}
                              title={attachment.name}
                            >
                              {attachment.name}
                            </span>
                            {attachment.size > 0 && (
                              <span style={{ color: 'var(--text-muted, #64748B)', fontSize: 11 }}>
                                ({formatFileSize(attachment.size)})
                              </span>
                            )}
                            <Button
                              type="text"
                              icon={<EyeOutlined style={{ color: '#009688' }} />}
                              onClick={() => void handleOpenAttachment(attachment)}
                              title="Xem tệp"
                              style={{ width: 32, padding: 0, marginLeft: 2 }}
                            />
                            <Button
                              type="text"
                              icon={<DownloadOutlined style={{ color: '#009688' }} />}
                              onClick={() => void downloadAttachment(attachment)}
                              title="Tải file về máy"
                              style={{ width: 32, padding: 0 }}
                            />
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>
          ) : null}

          <div style={{ paddingBottom: 6, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
            <div>
              <div style={{ color: 'var(--text-primary, #0F172A)', fontSize: 14, display: 'flex', alignItems: 'center', gap: 6 }}>
                <CommentOutlined style={{ color: '#009688' }} /> Trao đổi
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)', marginTop: 2 }}>
                {selectedTask.comments?.length ? `${selectedTask.comments.length} tin nhắn trao đổi` : 'Chưa có trao đổi nào'}
              </div>
            </div>
            <Button type="primary" icon={<CommentOutlined />} onClick={() => setCommentModalOpen(true)} style={{ background: '#009688', borderColor: '#009688' }}>
              Trao đổi
            </Button>
          </div>

          {selectedTask.activities?.length ? (
            <div>
              <div style={{ marginBottom: 8, color: 'var(--text-primary, #0F172A)' }}>
                <ClockCircleOutlined style={{ color: '#009688', marginRight: 6 }} /> Nhật ký hoạt động
              </div>
              <div
                style={{
                  maxHeight: 128,
                  overflowY: 'auto',
                  paddingRight: 4,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 2,
                }}
              >
                {selectedTask.activities.map((item) => (
                  <div key={item.key} style={{ padding: '4px 0', fontSize: 13, lineHeight: '22px' }}>
                    <span>{item.actor}</span> {cleanDashes(item.content)}
                    {renderTime(item.createdAt) ? (
                      <span style={{ color: '#94A3B8', marginLeft: 6 }}>{renderTime(item.createdAt)}</span>
                    ) : null}
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, paddingTop: 6 }}>
            <Button onClick={() => setDrawerOpen(false)}>Đóng</Button>
            {canReportTask(selectedTask) && (
              <Button type="primary" icon={<FileTextOutlined />} onClick={() => openReport(selectedTask)} style={{ background: '#009688', borderColor: '#009688' }}>
                Báo cáo
              </Button>
            )}
            {!isEmployee && selectedTask.status !== 'Hoàn thành' && Number(selectedTask.progress) >= 100 && (
              <Button type="primary" icon={<CheckCircleOutlined />} onClick={() => void completeTask(selectedTask)} style={{ background: '#16A34A', borderColor: '#16A34A' }}>
                Nghiệm thu hoàn thành
              </Button>
            )}
          </div>
        </div>}
      </Modal>

      <Modal
        title={
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <CommentOutlined style={{ color: '#009688' }} />
            <span>Trao đổi</span>
          </div>
        }
        open={commentModalOpen}
        onCancel={() => setCommentModalOpen(false)}
        footer={null}
        width={600}
        style={{ top: 40 }}
        maskClosable={false}
      >
        {selectedTask && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12, paddingTop: 6 }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, maxHeight: 300, overflowY: 'auto', paddingRight: 4 }}>
              {selectedTask.comments?.length ? (
                selectedTask.comments.map((item) => (
                  <div key={item.key} style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 6, padding: '10px 12px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                      <span style={{ fontSize: 13, color: 'var(--text-primary, #0F172A)' }}>{item.author}</span>
                      {renderTime(item.createdAt) ? (
                        <span style={{ fontSize: 12, color: '#94A3B8' }}>{renderTime(item.createdAt)}</span>
                      ) : null}
                    </div>
                    <div style={{ fontSize: 13, color: 'var(--text-secondary, #475569)', whiteSpace: 'pre-wrap', lineHeight: 1.5 }}>{cleanDashes(item.content)}</div>
                  </div>
                ))
              ) : (
                <div style={{ padding: '24px 0', textAlign: 'center', color: 'var(--text-muted, #64748B)', fontSize: 13 }}>
                  Chưa có trao đổi nào cho nhiệm vụ này.
                </div>
              )}
            </div>
            <div style={{ marginTop: 6 }}>
              <Input.TextArea
                rows={3}
                value={comment}
                onChange={(event: any) => setComment(event.target.value)}
                placeholder="Nhập nội dung trao đổi, tiến độ hoặc phản hồi..."
              />
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 10 }}>
                <Button onClick={() => setCommentModalOpen(false)}>Đóng</Button>
                <Button
                  type="primary"
                  icon={<SendOutlined />}
                  disabled={!comment.trim()}
                  onClick={() => void addComment()}
                  style={{ background: '#009688', borderColor: '#009688' }}
                >
                  Gửi bình luận
                </Button>
              </div>
            </div>
          </div>
        )}
      </Modal>

      <Modal
        title={<div style={{ display: 'flex', alignItems: 'center', gap: 8 }}><FileTextOutlined style={{ color: '#009688' }} /><span>Báo cáo tiến độ nhiệm vụ</span></div>}
        open={reportModalOpen}
        onCancel={() => !submittingReport && setReportModalOpen(false)}
        footer={null}
        width={640}
      >
        {selectedTask && (
          <div style={{ paddingTop: 8 }}>
            <div>
              <div style={{ fontSize: 14, marginBottom: 6, color: 'var(--text-secondary, #475569)' }}>
                Tiến độ hoàn thành
              </div>
              <Input
                type="number"
                min={0}
                max={100}
                value={reportProgress}
                onChange={(event) => handleReportProgressChange(event.target.value)}
                placeholder="Nhập tiến độ từ 0 đến 100"
              />
            </div>

            <div style={{ marginTop: 14 }}>
              <div style={{ fontSize: 14, marginBottom: 6, color: 'var(--text-secondary, #475569)' }}>
                Nội dung báo cáo
              </div>
              <Input.TextArea
                rows={4}
                value={reportContent}
                onChange={(event: any) => setReportContent(event.target.value)}
                placeholder="Nêu chi tiết khối lượng công việc đã hoàn thành, vướng mắc phát sinh..."
              />
            </div>

            <div style={{ marginTop: 14 }}>
              <div style={{ fontSize: 14, marginBottom: 6, color: 'var(--text-secondary, #475569)' }}>
                Đính kèm tài liệu
              </div>
              <Upload.Dragger
                multiple
                maxCount={10}
                beforeUpload={(file, fileList) => {
                  setReportFiles((current) => {
                    const existing = new Set(current.map((item) => `${item.name}-${item.size}`));
                    const fresh = fileList.map((f: any) => f.originFileObj || f).filter((item: File) => !existing.has(`${item.name}-${item.size}`));
                    return [...current, ...fresh];
                  });
                  return false;
                }}
                showUploadList={false}
                style={{ padding: '16px 14px', background: 'var(--bg-surface, #FFFFFF)', borderColor: 'var(--border-color, #E2E8F0)' }}
              >
                <UploadOutlined style={{ fontSize: 24, color: '#009688' }} />
                <div style={{ marginTop: 6, color: 'var(--text-primary, #0F172A)', fontSize: 14 }}>
                  Bấm chọn hoặc kéo thả file vào đây
                </div>
              </Upload.Dragger>

              {reportFiles.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 10 }}>
                  <div style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>
                    Danh sách {reportFiles.length} file đính kèm:
                  </div>
                  {reportFiles.map((file, index) => (
                    <div
                      key={`${file.name}-${file.size}-${index}`}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                        fontSize: 13,
                        padding: '6px 10px',
                        background: 'var(--bg-surface, #FFFFFF)',
                        border: '1px solid var(--border-color, #E2E8F0)',
                        borderRadius: 6,
                      }}
                    >
                      <span style={{ display: 'flex', alignItems: 'center', gap: 6, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        <PaperClipOutlined style={{ color: '#009688' }} />
                        <span style={{ color: 'var(--text-primary, #0F172A)' }}>{file.name}</span>
                        <span style={{ color: 'var(--text-muted, #64748B)', fontSize: 12 }}>({formatFileSize(file.size)})</span>
                      </span>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <Button
                          danger
                          disabled={submittingReport}
                          onClick={() => setReportFiles((current) => current.filter((_, fileIndex) => fileIndex !== index))}
                        >
                          Xóa
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 20 }}>
              <Button disabled={submittingReport} onClick={() => setReportModalOpen(false)}>Hủy</Button>
              <Button
                type="primary"
                icon={<FileTextOutlined />}
                loading={submittingReport}
                disabled={submittingReport}
                onClick={() => void submitReport()}
                style={{ background: '#009688', borderColor: '#009688' }}
              >
                {submittingReport ? 'Đang gửi...' : 'Gửi báo cáo'}
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* MODAL XEM TẤT CẢ BÁO CÁO CÔNG VIỆC */}
      <Modal
        title={
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <FileTextOutlined style={{ color: '#009688' }} />
            <span>Tất cả báo cáo công việc</span>
          </div>
        }
        open={allReportsModalOpen}
        onCancel={() => setAllReportsModalOpen(false)}
        footer={null}
        width={750}
        style={{ top: 24 }}
        maskClosable={false}
        styles={{ body: { maxHeight: 'calc(85vh - 60px)', overflowY: 'auto' } }}
      >
        {selectedTask && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14, paddingTop: 4 }}>
            <div style={{ display: 'flex', flexDirection: 'column' }}>
              {selectedTask.reports?.length ? (
                selectedTask.reports.map((report, idx) => {
                  const attachments = getReportAttachments(report);
                  return (
                    <div
                      key={report.key || idx}
                      style={{
                        padding: '12px 0',
                        borderBottom: idx === selectedTask.reports.length - 1 ? 'none' : '1px solid #F1F5F9',
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                        <Tag color={statusColor(report.status)} style={{ height: 26, display: 'inline-flex', alignItems: 'center', margin: 0 }}>
                          {report.progress}% {report.status}
                        </Tag>
                        {renderTime(report.createdAt) ? (
                          <span style={{ fontSize: 12, color: '#94A3B8' }}>{renderTime(report.createdAt)}</span>
                        ) : null}
                      </div>
                      {report.content && (
                        <div style={{ fontSize: 13, color: 'var(--text-secondary, #475569)', whiteSpace: 'pre-wrap', lineHeight: 1.5, marginBottom: 8 }}>
                          {cleanDashes(report.content)}
                        </div>
                      )}
                      {attachments.length > 0 && (
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginTop: 6 }}>
                          {attachments.map((attachment) => (
                            <div
                              key={attachment.id}
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 6,
                                background: 'var(--bg-surface, #FFFFFF)',
                                border: '1px solid #CBD5E1',
                                borderRadius: 6,
                                padding: '4px 10px',
                                fontSize: 12,
                              }}
                            >
                              <PaperClipOutlined style={{ color: '#009688' }} />
                              <span
                                style={{
                                  maxWidth: 220,
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                  whiteSpace: 'nowrap',
                                  color: 'var(--text-primary, #0F172A)',
                                }}
                                title={attachment.name}
                              >
                                {attachment.name}
                              </span>
                              {attachment.size > 0 && (
                                <span style={{ color: 'var(--text-muted, #64748B)', fontSize: 11 }}>
                                  ({formatFileSize(attachment.size)})
                                </span>
                              )}
                              <Button
                                type="text"
                                icon={<EyeOutlined style={{ color: '#009688' }} />}
                                onClick={() => void handleOpenAttachment(attachment)}
                                title="Xem tệp"
                                style={{ width: 32, padding: 0, marginLeft: 2 }}
                              />
                              <Button
                                type="text"
                                icon={<DownloadOutlined style={{ color: '#009688' }} />}
                                onClick={() => void downloadAttachment(attachment)}
                                title="Tải file về máy"
                                style={{ width: 32, padding: 0 }}
                              />
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })
              ) : (
                <div style={{ padding: '24px 0', textAlign: 'center', color: 'var(--text-muted, #64748B)', fontSize: 13 }}>
                  Chưa có báo cáo công việc nào.
                </div>
              )}
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', paddingTop: 8 }}>
              <Button onClick={() => setAllReportsModalOpen(false)}>Đóng</Button>
            </div>
          </div>
        )}
      </Modal>

      {/* MODAL XEM TRỰC TIẾP FILE ĐÍNH KÈM */}
      <Modal
        title={<div style={{ display: 'flex', alignItems: 'center', gap: 8 }}><EyeOutlined style={{ color: '#009688' }} /><span>Xem tệp đính kèm: {previewAttachment?.name}</span></div>}
        open={!!previewAttachment}
        onCancel={closePreviewAttachment}
        footer={<div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}><Button onClick={closePreviewAttachment}>Đóng</Button>{previewAttachment && <Button type="primary" icon={<DownloadOutlined />} onClick={() => void downloadAttachment(previewAttachment)} style={{ background: '#009688', borderColor: '#009688' }}>Tải file về máy</Button>}</div>}
        width={850}
        style={{ top: 20 }}
      >
        {previewBlobUrl && previewAttachment && (
          <div style={{ height: '70vh', width: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, overflow: 'hidden' }}>
            {previewAttachment.name.match(/\.(png|jpe?g|gif|webp|svg)$/i) ? (
              <img src={previewBlobUrl} alt={previewAttachment.name} style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} />
            ) : previewAttachment.name.match(/\.pdf$/i) ? (
              <iframe src={previewBlobUrl} title={previewAttachment.name} style={{ width: '100%', height: '100%', border: 'none' }} />
            ) : previewAttachment.name.match(/\.(txt|csv|json|js|html|md)$/i) ? (
              <iframe src={previewBlobUrl} title={previewAttachment.name} style={{ width: '100%', height: '100%', border: 'none', background: 'var(--bg-surface, #FFFFFF)' }} />
            ) : (
              <div style={{ textAlign: 'center', padding: 30 }}>
                <PaperClipOutlined style={{ fontSize: 48, color: '#009688', marginBottom: 12 }} />
                <div style={{ fontSize: 16, color: 'var(--text-primary, #0F172A)' }}>{previewAttachment.name}</div>
                <div style={{ fontSize: 13, color: 'var(--text-muted, #64748B)', marginTop: 4 }}>Tệp đính kèm đã mở trực tiếp trên giao diện</div>
                <Button type="primary" icon={<DownloadOutlined />} onClick={() => void downloadAttachment(previewAttachment)} style={{ marginTop: 16, background: '#009688', borderColor: '#009688' }}>
                  Tải tệp về máy
                </Button>
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
};
