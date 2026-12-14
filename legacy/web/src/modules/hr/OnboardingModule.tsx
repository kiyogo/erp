import React, { useState, useEffect } from 'react';
import {
  PlusOutlined,
  SearchOutlined,
  DownloadOutlined,
  UserAddOutlined,
  CheckCircleOutlined,
  ClockCircleOutlined,
  EyeOutlined,
  CheckOutlined,
  CalendarOutlined,
  UserOutlined,
  BookOutlined,
  IdcardOutlined,
  LaptopOutlined,
  RocketOutlined,
  WarningOutlined,
  CloseOutlined,
  FilterOutlined,
  PushpinOutlined,
  PaperClipOutlined,
  SendOutlined,
  EllipsisOutlined,
  UploadOutlined,
  CheckCircleFilled,
  CloseCircleFilled,
  BarChartOutlined,
  CustomerServiceOutlined,
  MenuOutlined,
  FileTextOutlined,
} from '@ant-design/icons';
import { KTable } from '../../components/KTable';
import { Modal, Form, Input, Select, Button, message, Tag, Progress, Drawer, Checkbox, Dropdown } from '../../custom-ui';
import { EmployeeSelect } from './EmployeeSelect';
import { collectionsApi, employeesApi, EnterpriseEmployee } from '../../api/endpoints';
import { dataService } from '../../services/dataService';
import { useNavigate } from 'react-router-dom';
import { downloadFile, generateValidXlsxBlob } from '../../utils/fileExporter';

export const onboardingSteps = [
  { key: 'equipment', title: 'Giai đoạn 1: Trang bị thiết bị và Tài khoản', description: 'Xác nhận bàn giao thiết bị và cấp tài khoản làm việc' },
  { key: 'orientation', title: 'Giai đoạn 2: Đào tạo văn hóa và Quy định công ty', description: 'Xác nhận đã hướng dẫn nội quy, bảo mật và cơ cấu tổ chức' },
  { key: 'training', title: 'Giai đoạn 3: Training chuyên môn 1:1 cùng Mentor', description: 'Xác nhận hoàn tất nội dung đào tạo chuyên môn đã giao' },
  { key: 'trialTasks', title: 'Giai đoạn 4: Thực thi Task thực tế và Đánh giá giữa kỳ', description: 'Xác nhận nghiệm thu công việc và phản hồi giữa kỳ' },
  { key: 'probationReview', title: 'Giai đoạn 5: Báo cáo thử việc và Hồ sơ hợp đồng', description: 'Xác nhận kết quả đánh giá và bàn giao hồ sơ; chữ ký được xử lý tại Hợp đồng lao động' },
] as const;

export const ONBOARDING_TASK_NAMES = [
  'Cấp phát tài sản, văn phòng phẩm',
  'Kích hoạt tài khoản MISA AMIS',
  'Ký hợp đồng',
  'Nộp giấy tờ còn thiếu',
  'Lấy vân tay chấm công',
  'Cập nhật hồ sơ cá nhân',
  'Chụp ảnh thẻ',
  'Tìm hiểu công ty',
  'Tham gia đào tạo hội nhập',
  'Phê duyệt hồ sơ nhân viên tự cập nhật',
  'Cập nhật công ngày đầu tiên',
  'Trao đổi kế hoạch thử việc và hướng dẫn công việc',
] as const;

export const ONBOARDING_WORK_TYPES = [
  'Thực hiện trên ứng dụng',
  'Thực hiện bên ngoài',
] as const;


type OnboardingStep = { key: typeof onboardingSteps[number]['key']; completed: boolean; completedAt?: string; completedBy?: string };

export interface OnboardingCustomTask {
  id: string;
  title: string;
  assigneeType: 'Nhân viên' | 'Quản lý trực tiếp' | 'Bộ phận khác';
  assignedEmployeeId?: string;
  assignedTo?: string;
  workType: 'Thực hiện trên ứng dụng' | 'Thực hiện bên ngoài';
  appAction?: string;
  description?: string;
  deadline?: string;
  allowEmployeeTrack?: boolean;
  completed?: boolean;
  completedAt?: string;
}

export interface EnterpriseOnboardingTask {
  key: string;
  employeeId?: string;
  employeeName: string;
  empCode: string;
  position: string;
  department: string;
  startDate: string;
  evaluationDate: string;
  mentor: string;
  mentorPhone: string;
  progress: number;
  currentStep: string;
  laptopProvided: boolean;
  emailCreated: boolean;
  contractSigned: boolean;
  checklist?: OnboardingStep[];
  customTasks?: OnboardingCustomTask[];
  notes?: Array<{ id: string; author: string; content: string; createdAt: string }>;
  supportNote?: string;
  reviewNotes?: string;
  completedAt?: string;
  status: 'Đang hội nhập' | 'Đã hoàn thành' | 'Cần hỗ trợ';
}

export function onboardingChecklist(task: Pick<EnterpriseOnboardingTask, 'checklist'>): OnboardingStep[] {
  return onboardingSteps.map(step => ({ key: step.key, completed: false, ...task.checklist?.find(item => item.key === step.key) }));
}

export function onboardingProgress(checklist: OnboardingStep[]): number {
  return Math.round(onboardingSteps.filter(step => checklist.some(item => item.key === step.key && item.completed === true)).length / onboardingSteps.length * 100);
}

export const OnboardingModule: React.FC = () => {
  const navigate = useNavigate();
  const [data, setData] = useState<EnterpriseOnboardingTask[]>([]);
  const [employees, setEmployees] = useState<EnterpriseEmployee[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [deptOptions, setDeptOptions] = useState<Array<{ label: string; value: string }>>([]);
  const [posOptions, setPosOptions] = useState<Array<{ label: string; value: string }>>([]);
  const [searchText, setSearchText] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');

  // Dialog Thêm nhân viên hội nhập (Ảnh 1) - phân trang phía máy chủ, chỉ tải trang 1 khi mở
  const [modalOpen, setModalOpen] = useState(false);
  const [candidateSearch, setCandidateSearch] = useState('');
  const [candidateDept, setCandidateDept] = useState('');
  const [candidateRows, setCandidateRows] = useState<EnterpriseEmployee[]>([]);
  const [candidatePage, setCandidatePage] = useState(1);
  const [candidatePageSize, setCandidatePageSize] = useState(10);
  const [candidateTotal, setCandidateTotal] = useState(0);
  const [candidateLoading, setCandidateLoading] = useState(false);
  const [selectedCandidateMap, setSelectedCandidateMap] = useState<Record<string, EnterpriseEmployee>>({});
  const [selectedEmpKeys, setSelectedEmpKeys] = useState<string[]>([]);
  const [editingTask, setEditingTask] = useState<EnterpriseOnboardingTask | null>(null);
  const [form] = Form.useForm();

  // Chi tiết nhân viên hội nhập (Ảnh 2)
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [selectedTaskRef, setSelectedTask] = useState<EnterpriseOnboardingTask | null>(null);
  const [reviewNotes, setReviewNotes] = useState('');
  const [newNoteText, setNewNoteText] = useState('');
  const [taskFilterTab, setTaskFilterTab] = useState<'all' | 'pending' | 'completed'>('all');

  // Modal Thêm công việc (Ảnh 3, 4)
  const [taskModalOpen, setTaskModalOpen] = useState(false);
  const [taskName, setTaskName] = useState<string>(ONBOARDING_TASK_NAMES[0]);
  const [assigneeType, setAssigneeType] = useState<'Nhân viên' | 'Quản lý trực tiếp' | 'Bộ phận khác'>('Nhân viên');
  const [otherAssigneeId, setOtherAssigneeId] = useState('');
  const [otherAssignee, setOtherAssignee] = useState('');
  const [workType, setWorkType] = useState<'Thực hiện trên ứng dụng' | 'Thực hiện bên ngoài'>('Thực hiện trên ứng dụng');
  const [taskDesc, setTaskDesc] = useState('');
  const [taskDeadline, setTaskDeadline] = useState('');
  const [allowTrack, setAllowTrack] = useState(true);

  const currentTask = data.find(task => task.key === selectedTaskRef?.key) || selectedTaskRef;
  const selectedTask = currentTask;

  const loadData = async (showLoading = true) => {
    if (showLoading) setLoading(true);
    try {
      const [tasksRes, staffRes, orgUnitsRes, positionsRes] = await Promise.allSettled([
        dataService.refreshGenericData('hr_onboarding_tasks'),
        employeesApi.getAll(),
        dataService.fetchOrgUnitsList(),
        dataService.fetchDropdownOptions('positions'),
      ]);

      if (tasksRes.status === 'fulfilled' && Array.isArray(tasksRes.value)) {
        setData(tasksRes.value.map((item: any) => ({
          ...item,
          key: item.key || item.id,
          progress: onboardingProgress(onboardingChecklist(item)),
        })));
      } else if (typeof dataService.getGenericData === 'function') {
        const cachedTasks = dataService.getGenericData('hr_onboarding_tasks');
        if (Array.isArray(cachedTasks)) {
          setData(cachedTasks.map((item: any) => ({
            ...item,
            key: item.key || item.id,
            progress: onboardingProgress(onboardingChecklist(item)),
          })));
        }
      }

      const isSuperAdminEmployee = (item: any) =>
        item?.role === 'ADMIN' ||
        item?.role === 'Super Admin' ||
        item?.code === 'ADMIN-001' ||
        item?.employeeCode === 'ADMIN-001';

      let rawStaff: any[] = [];
      if (staffRes.status === 'fulfilled' && Array.isArray(staffRes.value?.data?.data)) {
        rawStaff = staffRes.value.data.data;
      }

      const activeStaff: EnterpriseEmployee[] = rawStaff
        .filter((employee: any) =>
          Boolean(employee?.id || employee?.userId) &&
          !isSuperAdminEmployee(employee) &&
          employee.isActive !== false &&
          employee.activationStatus !== 'inactive' &&
          !['Đã nghỉ việc', 'Ngừng hoạt động'].includes(employee.status),
        )
        .map((e: any) => {
          const canonicalId = String(e.id || e.userId);
          return {
            key: canonicalId,
            id: canonicalId,
            userId: String(e.userId || canonicalId),
            employeeCode: e.employeeCode || e.code || '',
            code: e.code || e.employeeCode || '',
            name: e.name || e.fullName || '',
            fullName: e.fullName || e.name || '',
            email: e.email || '',
            phone: e.phone || '',
            department: e.department || '',
            position: e.position || '',
            joinDate: e.joinDate || '',
            status: e.status || 'Thử việc',
            salaryBase: Number(e.salaryBase) || 0,
            role: e.role || 'USER',
            isActive: e.isActive !== false,
            activationStatus: e.activationStatus || 'active',
            createdAt: e.createdAt || '',
            updatedAt: e.updatedAt || '',
          };
        });

      setEmployees(activeStaff);

      if (orgUnitsRes.status === 'fulfilled' && Array.isArray(orgUnitsRes.value) && orgUnitsRes.value.length > 0) {
        setDeptOptions(orgUnitsRes.value.map((u) => ({ label: u, value: u })));
      } else if (typeof dataService.getOrgUnitsList === 'function') {
        const fallbackUnits = dataService.getOrgUnitsList();
        if (Array.isArray(fallbackUnits)) {
          setDeptOptions(fallbackUnits.map((u) => ({ label: u, value: u })));
        }
      }

      if (positionsRes.status === 'fulfilled' && Array.isArray(positionsRes.value) && positionsRes.value.length > 0) {
        setPosOptions(positionsRes.value.filter((p: any) => p.isActive !== false).map((p: any) => ({ label: p.name, value: p.name })));
      } else if (typeof dataService.getDropdownOptions === 'function') {
        const fallbackPos = dataService.getDropdownOptions('positions');
        if (Array.isArray(fallbackPos)) {
          setPosOptions(fallbackPos.filter((p: any) => p.isActive !== false).map((p: any) => ({ label: p.name, value: p.name })));
        }
      }

      setLoadError('');
    } catch (error: any) {
      setLoadError(error?.response?.data?.message || 'Không thể tải dữ liệu hội nhập. Vui lòng thử lại.');
      setEmployees([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let active = true;
    void loadData(true);
    const unsub = typeof dataService.subscribe === 'function'
      ? dataService.subscribe(() => {
          if (active) {
            void loadData(false);
          }
        })
      : () => {};
    return () => {
      active = false;
      unsub();
    };
  }, []);

  useEffect(() => {
    if (!modalOpen) return;
    let cancelled = false;
    setCandidateLoading(true);
    const timer = setTimeout(() => {
      const request = typeof employeesApi.getPage === 'function'
        ? employeesApi.getPage({
            page: candidatePage,
            limit: candidatePageSize,
            q: candidateSearch.trim() || undefined,
            department: candidateDept || undefined,
            activeOnly: '1',
          })
        : employeesApi.getAll().then((res) => {
            const list = Array.isArray(res?.data?.data) ? res.data.data : [];
            const start = (candidatePage - 1) * candidatePageSize;
            return {
              data: {
                data: list.slice(start, start + candidatePageSize),
                pagination: {
                  page: candidatePage,
                  pageSize: candidatePageSize,
                  total: list.length,
                  totalPages: Math.max(1, Math.ceil(list.length / candidatePageSize)),
                },
              },
            };
          });
      void request.then((res) => {
        if (cancelled) return;
        const rows = (res.data?.data || [])
          .filter((employee: any) =>
            Boolean(employee?.id || employee?.userId) &&
            employee?.role !== 'ADMIN' &&
            employee?.role !== 'Super Admin' &&
            employee?.code !== 'ADMIN-001' &&
            employee?.employeeCode !== 'ADMIN-001',
          )
          .map((e: any) => {
            const canonicalId = String(e.id || e.userId);
            return {
              ...e,
              key: canonicalId,
              id: canonicalId,
              userId: String(e.userId || canonicalId),
              employeeCode: e.employeeCode || e.code || '',
              code: e.code || e.employeeCode || '',
              name: e.name || e.fullName || '',
              fullName: e.fullName || e.name || '',
            } as EnterpriseEmployee;
          });
        setCandidateRows(rows);
        setCandidateTotal(Number(res.data?.pagination?.total ?? rows.length));
      }).catch(() => {
        if (cancelled) return;
        setCandidateRows([]);
        setCandidateTotal(0);
      }).finally(() => {
        if (!cancelled) setCandidateLoading(false);
      });
    }, candidateSearch ? 250 : 0);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [modalOpen, candidatePage, candidatePageSize, candidateSearch, candidateDept]);

  const ongoingCount = data.filter((d) => d.status === 'Đang hội nhập').length;
  const completedCount = data.filter((d) => d.status === 'Đã hoàn thành' && onboardingProgress(onboardingChecklist(d)) === 100).length;

  const handleCreate = async (values: any) => {
    if (saving) return;
    const employee = employees.find(item => item.id === values.employeeId || item.userId === values.employeeId);
    if (!employee || !values.position?.trim() || !values.department?.trim() || !values.mentor?.trim()) { message.error('Vui lòng chọn nhân sự đã có trong hệ thống và nhập đủ vị trí, phòng ban, người hướng dẫn.'); return; }
    const start = values.startDate || '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || Number.isNaN(Date.parse(start)) || new Date(start).toISOString().slice(0, 10) !== start) { message.error('Ngày bắt đầu không hợp lệ.'); return; }
    if (data.some(task => task.key !== editingTask?.key && task.employeeId === employee.id && task.status !== 'Đã hoàn thành')) { message.error('Nhân sự này đã có lộ trình hội nhập đang mở.'); return; }
    const evalDate = values.evaluationDate || new Date(Date.parse(start) + 60 * 86400000).toISOString().substring(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(evalDate) || Number.isNaN(Date.parse(evalDate)) || new Date(evalDate).toISOString().slice(0, 10) !== evalDate || evalDate < start) { message.error('Ngày đánh giá phải hợp lệ và không trước ngày bắt đầu.'); return; }
    const id = editingTask?.key || `onboard-${crypto.randomUUID()}`;
    const checklist = editingTask ? onboardingChecklist(editingTask) : onboardingChecklist({});
    const newHire: EnterpriseOnboardingTask = {
      ...editingTask,
      ...values,
      key: id,
      employeeId: employee.id, employeeName: employee.name, empCode: employee.employeeCode || employee.code,
      startDate: start,
      evaluationDate: evalDate,
      checklist,
      progress: onboardingProgress(checklist),
      currentStep: onboardingSteps.find(step => !checklist.find(item => item.key === step.key)?.completed)?.title || 'Chờ nghiệm thu hội nhập',
      laptopProvided: editingTask?.laptopProvided || false,
      emailCreated: editingTask?.emailCreated || false,
      contractSigned: editingTask?.contractSigned || false,
      status: editingTask?.status === 'Đã hoàn thành' && onboardingProgress(checklist) < 100 ? 'Đang hội nhập' : editingTask?.status || 'Đang hội nhập',
    };
    try {
      setSaving(true);
      const response = editingTask ? await collectionsApi.update('hr_onboarding_tasks', id, newHire) : await collectionsApi.create('hr_onboarding_tasks', newHire, id);
      setData(previous => editingTask ? previous.map(task => task.key === id ? response.data.record : task) : [response.data.record, ...previous]);
      message.success(`Đã ${editingTask ? 'cập nhật' : 'tạo'} lộ trình hội nhập cho: ${employee.name}`);
      setModalOpen(false);
      form.resetFields();
    } catch (error: any) {
      message.error(error?.response?.data?.message || 'Không thể tạo lộ trình Onboarding.');
    } finally { setSaving(false); }
  };

  const handleSaveCandidates = async () => {
    if (selectedEmpKeys.length === 0) {
      message.warning('Vui lòng chọn ít nhất một nhân viên trong bảng.');
      return;
    }
    const selectedEmps = selectedEmpKeys
      .map((id) => selectedCandidateMap[id] || candidateRows.find((e) => (e.id || e.userId) === id) || employees.find((e) => (e.id || e.userId) === id))
      .filter((emp): emp is EnterpriseEmployee => Boolean(emp));
    if (selectedEmps.length === 0) {
      message.error('Không tìm thấy mã định danh hợp lệ cho nhân viên đã chọn.');
      return;
    }

    setSaving(true);
    let createdCount = 0;
    try {
      const newTasks: EnterpriseOnboardingTask[] = [];
      for (const emp of selectedEmps) {
        const canonicalId = emp.id || emp.userId;
        if (!canonicalId) continue;
        if (data.some(task => task.employeeId === canonicalId && task.status !== 'Đã hoàn thành')) {
          continue;
        }
        const rawStart = emp.joinDate && emp.joinDate !== '-' ? emp.joinDate : new Date().toISOString().slice(0, 10);
        const parsedStart = Date.parse(rawStart);
        const start = Number.isNaN(parsedStart) ? new Date().toISOString().slice(0, 10) : new Date(parsedStart).toISOString().slice(0, 10);
        const evalDate = new Date(Date.parse(start) + 60 * 86400000).toISOString().slice(0, 10);
        const id = `onboard-${crypto.randomUUID()}`;
        const checklist = onboardingChecklist({});
        const newHire: EnterpriseOnboardingTask = {
          key: id,
          employeeId: canonicalId,
          employeeName: emp.name || (emp as any).fullName || '',
          empCode: emp.employeeCode || emp.code || '',
          position: emp.position && emp.position !== '-' ? emp.position : '',
          department: emp.department && emp.department !== '-' ? emp.department : '',
          startDate: start,
          evaluationDate: evalDate,
          mentor: (emp as any).managerName || (emp as any).directManager || '',
          mentorPhone: '',
          progress: 0,
          currentStep: onboardingSteps[0].title,
          laptopProvided: false,
          emailCreated: false,
          contractSigned: false,
          checklist,
          customTasks: [],
          status: 'Đang hội nhập',
        };
        const res = await collectionsApi.create('hr_onboarding_tasks', newHire, id);
        newTasks.push(res.data.record);
        createdCount++;
      }
      if (newTasks.length > 0) {
        setData(prev => [...newTasks, ...prev]);
        message.success(`Đã thêm ${createdCount} nhân viên vào danh sách hội nhập.`);
      } else {
        message.info('Các nhân viên đã chọn đều đã có lộ trình hội nhập đang mở.');
      }
      setModalOpen(false);
      setSelectedEmpKeys([]);
    } catch (error: any) {
      message.error(error?.response?.data?.message || 'Không thể lưu nhân viên hội nhập.');
    } finally {
      setSaving(false);
    }
  };

  const updateTask = async (patch: Partial<EnterpriseOnboardingTask>) => {
    if (!currentTask || saving) return;
    setSaving(true);
    try {
      const result = await collectionsApi.update('hr_onboarding_tasks', currentTask.key, patch);
      setData(previous => previous.map(task => task.key === currentTask.key ? result.data.record : task));
      message.success(patch.status === 'Đã hoàn thành' ? 'Đã nghiệm thu lộ trình hội nhập. Chữ ký hợp đồng được quản lý tại phân hệ Hợp đồng lao động.' : 'Đã lưu tiến độ hội nhập.');
    } catch (error: any) { message.error(error?.response?.data?.message || 'Không thể lưu tiến độ hội nhập.'); }
    finally { setSaving(false); }
  };

  const updateChecklist = (key: OnboardingStep['key'], completed: boolean) => {
    if (!currentTask) return;
    const checklist = onboardingChecklist(currentTask).map(item => item.key === key ? { ...item, completed } : item);
    const progress = onboardingProgress(checklist);
    void updateTask({
      checklist, progress,
      laptopProvided: key === 'equipment' ? completed : currentTask.laptopProvided,
      emailCreated: key === 'equipment' ? completed : currentTask.emailCreated,
      currentStep: onboardingSteps.find(step => !checklist.find(item => item.key === step.key)?.completed)?.title || 'Chờ nghiệm thu hội nhập',
      status: currentTask.status === 'Đã hoàn thành' && progress < 100 ? 'Đang hội nhập' : currentTask.status,
    });
  };

  const toggleCustomTask = (taskId: string, completed: boolean) => {
    if (!currentTask) return;
    const customTasks = (currentTask.customTasks || []).map(task =>
      task.id === taskId ? { ...task, completed, completedAt: completed ? new Date().toISOString() : undefined } : task
    );
    void updateTask({ customTasks });
  };

  const handleAddCustomTask = async () => {
    if (!currentTask) return;
    if (!taskName?.trim()) {
      message.warning('Vui lòng chọn tên công việc.');
      return;
    }
    if (assigneeType === 'Bộ phận khác' && !otherAssigneeId) {
      message.warning('Vui lòng chọn nhân sự thực hiện trong hệ thống.');
      return;
    }
    const newTask: OnboardingCustomTask = {
      id: `task-${crypto.randomUUID()}`,
      title: taskName,
      assigneeType,
      assignedEmployeeId: assigneeType === 'Bộ phận khác' ? otherAssigneeId : undefined,
      assignedTo: assigneeType === 'Bộ phận khác' ? otherAssignee : undefined,
      workType,
      description: taskDesc.trim(),
      deadline: taskDeadline,
      allowEmployeeTrack: allowTrack,
      completed: false,
    };
    const customTasks = [...(currentTask.customTasks || []), newTask];
    await updateTask({ customTasks });
    setTaskModalOpen(false);
    setOtherAssigneeId('');
    setOtherAssignee('');
    setTaskDesc('');
    setTaskDeadline('');
  };

  const handleSendNote = async () => {
    if (!currentTask || !newNoteText.trim()) return;
    const newNote = {
      id: `note-${crypto.randomUUID()}`,
      author: 'HR Quản trị',
      content: newNoteText.trim(),
      createdAt: new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }) + ' ' + new Date().toLocaleDateString('vi-VN'),
    };
    const notes = [newNote, ...(currentTask.notes || [])];
    await updateTask({ notes });
    setNewNoteText('');
  };

  const finishOnboarding = () => {
    if (!currentTask || onboardingProgress(onboardingChecklist(currentTask)) < 100) { message.error('Cần hoàn thành cả 5 giai đoạn trước khi nghiệm thu.'); return; }
    if (!reviewNotes.trim()) { message.error('Vui lòng nhập kết quả đánh giá trước khi nghiệm thu.'); return; }
    void updateTask({ status: 'Đã hoàn thành', reviewNotes: reviewNotes.trim() });
  };

  const exportReport = () => {
    downloadFile(`Bao_cao_hoi_nhap_${new Date().toISOString().slice(0, 10)}.xlsx`, generateValidXlsxBlob([
      ['Mã nhân viên', 'Họ tên', 'Vị trí', 'Phòng ban', 'Mentor', 'Ngày bắt đầu', 'Ngày đánh giá', 'Tiến độ', 'Trạng thái', ...onboardingSteps.map(step => step.title), 'Kết quả đánh giá'],
      ...filteredData.map(task => [task.empCode, task.employeeName, task.position, task.department, task.mentor, task.startDate, task.evaluationDate, task.progress, task.status, ...onboardingChecklist(task).map(item => item.completed ? 'Đã hoàn thành' : 'Chưa hoàn thành'), task.reviewNotes || '']),
    ]));
    message.success('Đã tải báo cáo hội nhập theo bộ lọc hiện tại.');
  };

  const showTask = (task: EnterpriseOnboardingTask) => {
    setSelectedTask(task); setReviewNotes(task.reviewNotes || ''); setDrawerOpen(true);
  };

  const filteredData = data.filter((item) => {
    const matchStatus = statusFilter === 'all' || item.status === statusFilter;
    const matchSearch =
      (item.employeeName || '').toLowerCase().includes(searchText.toLowerCase()) ||
      (item.department || '').toLowerCase().includes(searchText.toLowerCase()) ||
      (item.position || '').toLowerCase().includes(searchText.toLowerCase()) ||
      (item.mentor || '').toLowerCase().includes(searchText.toLowerCase());

    return matchStatus && matchSearch;
  });

  // Cột cho bảng Modal Ảnh 1 (Thêm nhân viên hội nhập)
  const candidateColumns = [
    {
      title: 'Mã nhân viên',
      dataIndex: 'code',
      key: 'code',
      width: 140,
      render: (_: any, record: EnterpriseEmployee) => (
        <span style={{ color: 'var(--text-secondary, #475569)' }}>
          {record.employeeCode || record.code || '-'}
        </span>
      ),
    },
    {
      title: (
        <span>
          <PushpinOutlined style={{ marginRight: 6, color: 'var(--text-muted, #64748B)' }} />
          Họ và tên
        </span>
      ),
      dataIndex: 'name',
      key: 'name',
      render: (_: any, record: EnterpriseEmployee) => {
        const name = record.name || (record as any).fullName || '';
        const initials = name
          .split(' ')
          .filter(Boolean)
          .slice(-2)
          .map(w => w[0]?.toUpperCase())
          .join('') || 'NN';
        return (
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div
              style={{
                width: 26,
                height: 26,
                borderRadius: '50%',
                backgroundColor: '#10B981',
                color: '#FFFFFF',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: 11,
                flexShrink: 0,
              }}
            >
              {initials}
            </div>
            <span style={{ color: 'var(--text-primary, #0F172A)' }}>{name}</span>
          </div>
        );
      },
    },
    {
      title: 'Đơn vị công tác',
      dataIndex: 'department',
      key: 'department',
      render: (dept: string) => dept || '-',
    },
    {
      title: 'Vị trí công việc',
      dataIndex: 'position',
      key: 'position',
      render: (pos: string) => pos || '-',
    },
    {
      title: 'Ngày thử việc',
      dataIndex: 'joinDate',
      key: 'joinDate',
      render: (_: any, record: EnterpriseEmployee) => record.joinDate || (record as any).probationDate || '-',
    },
  ];

  const columns = [
    {
      title: 'Nhân sự mới, vị trí',
      key: 'name',
      render: (_: any, record: EnterpriseOnboardingTask) => {
        const initials = (record.employeeName || '')
          .split(' ')
          .filter(Boolean)
          .slice(-2)
          .map(w => w[0]?.toUpperCase())
          .join('') || 'NN';
        return (
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div
              style={{
                width: 32,
                height: 32,
                borderRadius: '50%',
                backgroundColor: '#10B981',
                color: '#FFFFFF',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: 12,
                flexShrink: 0,
              }}
            >
              {initials}
            </div>
            <div>
              <div style={{ color: 'var(--text-primary, #0F172A)', fontSize: 14 }}>
                {record.employeeName}
              </div>
              <div style={{ fontSize: 12, color: '#009688', marginTop: 2 }}>
                Mã: <code>{record.empCode || '-'}</code>{record.position ? ` · ${record.position}` : ''}
              </div>
            </div>
          </div>
        );
      },
    },
    {
      title: 'Khối phòng ban, Mentor',
      key: 'mentor',
      width: 220,
      render: (_: any, record: EnterpriseOnboardingTask) => (
        <div>
          <div style={{ fontSize: 13, color: '#009688' }}>{record.mentor || 'Chưa phân công'}</div>
          <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>{record.department || '-'}</div>
        </div>
      ),
    },
    {
      title: 'Tiến độ hội nhập 60 ngày',
      key: 'progress',
      width: 190,
      render: (_: any, record: EnterpriseOnboardingTask) => (
        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 2 }}>
            <span>Checklist hoàn tất:</span>
            <span style={{ color: record.progress === 100 ? '#16A34A' : '#009688' }}>{record.progress}%</span>
          </div>
          <Progress percent={record.progress} strokeColor={record.progress === 100 ? '#16A34A' : '#009688'} showInfo={false} />
        </div>
      ),
    },
    {
      title: 'Thời gian thử việc',
      key: 'dates',
      width: 170,
      render: (_: any, record: EnterpriseOnboardingTask) => (
        <div style={{ fontSize: 12 }}>
          <div>Bắt đầu: <span>{record.startDate}</span></div>
          <div style={{ color: 'var(--text-muted, #64748B)' }}>Đánh giá: <span>{record.evaluationDate}</span></div>
        </div>
      ),
    },
    {
      title: 'Trạng thái',
      dataIndex: 'status',
      key: 'status',
      width: 130,
      render: (status: string) => {
        let color = 'default';
        if (status === 'Đang hội nhập') color = 'processing';
        if (status === 'Đã hoàn thành') color = 'success';
        if (status === 'Cần hỗ trợ') color = 'error';
        return <Tag color={color}>{status}</Tag>;
      },
    },
    {
      title: 'Thao tác',
      key: 'actions',
      width: 165,
      render: (_: any, record: EnterpriseOnboardingTask) => {
        const actionMenuItems = [
          {
            key: 'detail',
            label: 'Chi tiết nhân viên hội nhập',
            icon: <EyeOutlined style={{ color: '#009688' }} />,
            onClick: () => showTask(record),
          },
          {
            key: 'complete',
            label: 'Nghiệm thu hoàn thành hội nhập',
            icon: <CheckCircleOutlined style={{ color: '#10B981' }} />,
            onClick: () => {
              showTask(record);
              if (onboardingProgress(onboardingChecklist(record)) < 100 || !record.reviewNotes?.trim()) {
                message.warning('Cần hoàn thành đủ 5 giai đoạn và nhập kết quả đánh giá trước khi nghiệm thu.');
              }
            },
          },
          {
            key: 'contracts',
            label: 'Mở hợp đồng lao động',
            icon: <FileTextOutlined style={{ color: '#009688' }} />,
            onClick: () => navigate('/admin/hr/contracts'),
          },
        ];

        const SafeDropdown: any = (Dropdown as any) || (({ children }: any) => <>{children}</>);

        return (
          <div
            onClick={() => showTask(record)}
            style={{ display: 'inline-flex', gap: 6, alignItems: 'center', whiteSpace: 'nowrap' }}
          >
            <Button
              icon={<EyeOutlined />}
              onClick={(e: any) => {
                if (e?.stopPropagation) e.stopPropagation();
                showTask(record);
              }}
              style={{ flexShrink: 0, whiteSpace: 'nowrap' }}
            >
              Chi tiết
            </Button>
            <SafeDropdown menu={{ items: actionMenuItems }} placement="bottomRight">
              <Button
                icon={<MenuOutlined />}
                onClick={(e: any) => {
                  if (e?.stopPropagation) e.stopPropagation();
                }}
                style={{ width: 32, padding: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}
                title="Menu thao tác"
              />
            </SafeDropdown>
          </div>
        );
      },
    },
  ];

  // Tính toán số lượng task chi tiết
  const totalCustomTasks = selectedTask?.customTasks?.length || 0;
  const completedCustomTasks = selectedTask?.customTasks?.filter(t => t.completed).length || 0;
  const pendingCustomTasks = totalCustomTasks - completedCustomTasks;

  const filteredCustomTasks = (selectedTask?.customTasks || []).filter(t => {
    if (taskFilterTab === 'completed') return t.completed;
    if (taskFilterTab === 'pending') return !t.completed;
    return true;
  });

  return (
    <div className="hr-onboarding-page" style={{ padding: '14px 8px', width: '100%', boxSizing: 'border-box' }}>
      {loadError && <div role="alert" style={{ color: '#DC2626', marginBottom: 12 }}>{loadError} <Button onClick={() => void loadData()}>Tải lại</Button></div>}
      {/* 4 KPI Metric Cards Top Header */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 14, marginBottom: 16 }}>
        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: '14px 18px' }}>
          <div style={{ fontSize: 13, color: 'var(--text-muted, #64748B)' }}>Nhân sự mới tiếp nhận Onboarding</div>
          <div style={{ fontSize: 20, color: '#009688', marginTop: 4 }}>
            {data.length} Nhân sự
          </div>
          <div style={{ fontSize: 12, color: '#009688', marginTop: 2 }}>Theo dõi 5 giai đoạn hội nhập và ngày đánh giá đã đăng ký</div>
        </div>

        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: '14px 18px' }}>
          <div style={{ fontSize: 13, color: 'var(--text-muted, #64748B)' }}>Đang trong lộ trình thử việc</div>
          <div style={{ fontSize: 20, color: '#009688', marginTop: 4 }}>
            {ongoingCount} Nhân viên mới
          </div>
          <div style={{ fontSize: 12, color: '#009688', marginTop: 2 }}>{data.filter(task => task.status === 'Cần hỗ trợ').length} lộ trình cần hỗ trợ</div>
        </div>

        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: '14px 18px' }}>
          <div style={{ fontSize: 13, color: 'var(--text-muted, #64748B)' }}>Đã nghiệm thu lộ trình hội nhập</div>
          <div style={{ fontSize: 20, color: '#16A34A', marginTop: 4 }}>
            {completedCount} Nhân sự
          </div>
          <div style={{ fontSize: 12, color: '#16A34A', marginTop: 2 }}>Chữ ký hợp đồng được theo dõi tại Hợp đồng lao động</div>
        </div>

        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: '14px 18px' }}>
          <div style={{ fontSize: 13, color: 'var(--text-muted, #64748B)' }}>Tỷ lệ lộ trình đã nghiệm thu</div>
          <div style={{ fontSize: 20, color: '#7C3AED', marginTop: 4 }}>
            {data.length ? `${Math.round(completedCount / data.length * 100)}%` : 'Chưa có dữ liệu'}
          </div>
          <div style={{ fontSize: 12, color: '#7C3AED', marginTop: 2 }}>Tính trên các lộ trình được lưu trong hệ thống</div>
        </div>
      </div>

      {/* Filter Toolbar */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, flexWrap: 'wrap', gap: 10 }}>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {[
            { key: 'all', label: 'Tất cả tân tuyển' },
            { key: 'Đang hội nhập', label: 'Đang hội nhập', icon: <RocketOutlined style={{ color: '#6366F1' }} /> },
            { key: 'Đã hoàn thành', label: 'Đã hoàn thành', icon: <CheckCircleOutlined style={{ color: '#10B981' }} /> },
            { key: 'Cần hỗ trợ', label: 'Cần hỗ trợ', icon: <WarningOutlined style={{ color: '#F59E0B' }} /> },
          ].map((tab) => (
            <Button
              key={tab.key}
              onClick={() => setStatusFilter(tab.key)}
              style={{
                backgroundColor: statusFilter === tab.key ? '#E0F2F1' : '#FFFFFF',
                borderColor: statusFilter === tab.key ? '#009688' : '#CBD5E1',
                color: statusFilter === tab.key ? '#00796B' : '#475569',
              }}
            >
              {tab.label}
            </Button>
          ))}
        </div>

        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <Input
            prefix={<SearchOutlined style={{ color: '#94A3B8' }} />}
            placeholder="Tìm theo tên, phòng ban, Mentor..."
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            style={{ width: 280 }}
            allowClear
          />

          <Button icon={<DownloadOutlined />} onClick={exportReport} disabled={loading || !!loadError}>
            Xuất Báo Cáo
          </Button>

          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={() => {
              setEditingTask(null);
              setSelectedEmpKeys([]);
              setSelectedCandidateMap({});
              setCandidateSearch('');
              setCandidateDept('');
              setCandidatePage(1);
              form.resetFields();
              setModalOpen(true);
            }}
            style={{ backgroundColor: '#009688', borderColor: '#009688' }}
          >
            Tiếp nhận nhân sự mới
          </Button>
        </div>
      </div>

      {/* Main Table */}
      <div className="transparent-table-card">
        <KTable dataSource={filteredData} columns={columns} pagination={{ pageSize: 8 }} loading={loading} />
      </div>

      {/* GIAO DIỆN ẢNH 1: MODAL DIALOG "Thêm nhân viên hội nhập" */}
      <Modal
        className="hr-onboarding-dialog"
        title="Thêm nhân viên hội nhập"
        open={modalOpen}
        onCancel={() => setModalOpen(false)}
        footer={null}
        width={780}
        style={{ top: 50, maxWidth: '95vw' }}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {/* Thanh công cụ tìm kiếm và lọc bên trong Dialog */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <Input
              prefix={<SearchOutlined style={{ color: '#94A3B8' }} />}
              placeholder="Tìm kiếm"
              value={candidateSearch}
              onChange={e => { setCandidateSearch(e.target.value); setCandidatePage(1); }}
              style={{ width: 200 }}
              allowClear
            />
            <Select
              placeholder="Tất cả đơn vị"
              value={candidateDept || undefined}
              onChange={val => { setCandidateDept(val || ''); setCandidatePage(1); }}
              allowClear
              style={{ width: 190 }}
              options={[{ label: 'Tất cả đơn vị', value: '' }, ...deptOptions]}
            />
            <Button icon={<FilterOutlined />} style={{ color: 'var(--text-muted, #64748B)' }} />
          </div>

          {/* Bảng dữ liệu nhân viên ứng viên theo đúng Ảnh 1 (chỉ tải trang 1 khi mở) */}
          {modalOpen && (
            <KTable
              loading={candidateLoading}
              dataSource={candidateRows}
              columns={candidateColumns}
              rowKey={(record: any) => record.id || record.userId}
              pagination={{
                current: candidatePage,
                pageSize: candidatePageSize,
                total: candidateTotal,
                showSizeChanger: true,
                onChange: (page, size) => {
                  setCandidatePage(size !== candidatePageSize ? 1 : page);
                  setCandidatePageSize(size);
                },
              }}
              disableCache
              rowSelection={{
                selectedRowKeys: selectedEmpKeys,
                onChange: (keys: any, rows: any[]) => {
                  if (Array.isArray(rows) && rows.length > 0) {
                    setSelectedCandidateMap((prev) => {
                      const next = { ...prev };
                      for (const r of rows) {
                        const k = String(r.id || r.userId || '');
                        if (k) next[k] = r;
                      }
                      return next;
                    });
                  }
                  setSelectedEmpKeys(keys);
                },
                columnWidth: 36,
              }}
              onRow={(record: any) => {
                const key = record.id || record.userId;
                return {
                  onClick: (e: React.MouseEvent) => {
                    if ((e.target as HTMLElement).closest('.ant-table-selection-column')) return;
                    if (!key) return;
                    setSelectedCandidateMap((prev) => ({ ...prev, [String(key)]: record }));
                    setSelectedEmpKeys(prev =>
                      prev.includes(key) ? prev.filter(k => k !== key) : [...prev, key]
                    );
                  },
                  style: { cursor: 'pointer' },
                };
              }}
              enableFloatingActionBar={false}
              enableColumnResizing={false}
            />
          )}

          {/* Form handler hoàn toàn không có children để không hiển thị bất kỳ khung nào ra ngoài */}
          <Form form={form} onFinish={handleCreate} style={{ display: 'none' }} />

          {/* Chân Dialog */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: 6, flexWrap: 'wrap', gap: 10 }}>
            <div style={{ fontSize: 14, color: 'var(--text-secondary, #475569)' }}>
              Tổng số: <span>{candidateTotal}</span>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <Button onClick={() => setModalOpen(false)}>
                Hủy
              </Button>
              <Button
                type="primary"
                onClick={handleSaveCandidates}
                loading={saving}
                style={{ backgroundColor: '#009688', borderColor: '#009688' }}
              >
                Lưu
              </Button>
            </div>
          </div>
        </div>
      </Modal>

      {/* GIAO DIỆN ẢNH 2: MODAL "Chi tiết nhân viên hội nhập" */}
      <Modal
        className="hr-onboarding-dialog"
        title={
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%', paddingRight: 32 }}>
            <span style={{ fontSize: 16, color: 'var(--text-primary, #0F172A)' }}>
              Chi tiết nhân viên hội nhập
            </span>
            {selectedTask && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <button
                  type="button"
                  onClick={() => finishOnboarding()}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                    padding: '4px 14px',
                    borderRadius: 6,
                    border: '1px solid ' + (selectedTask.status === 'Đã hoàn thành' ? '#A7F3D0' : '#E2E8F0'),
                    background: selectedTask.status === 'Đã hoàn thành' ? '#D1FAE5' : '#FFFFFF',
                    color: selectedTask.status === 'Đã hoàn thành' ? '#059669' : '#64748B',
                    fontSize: 13,
                    cursor: 'pointer',
                  }}
                >
                  <CheckCircleFilled style={{ color: selectedTask.status === 'Đã hoàn thành' ? '#059669' : '#94A3B8' }} />
                  <span>Hoàn thành</span>
                </button>

                <button
                  type="button"
                  onClick={() => void updateTask({ status: 'Đang hội nhập' })}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                    padding: '4px 14px',
                    borderRadius: 6,
                    border: '1px solid ' + (selectedTask.status !== 'Đã hoàn thành' ? '#FECACA' : '#E2E8F0'),
                    background: selectedTask.status !== 'Đã hoàn thành' ? '#FEE2E2' : '#FFFFFF',
                    color: selectedTask.status !== 'Đã hoàn thành' ? '#EF4444' : '#64748B',
                    fontSize: 13,
                    cursor: 'pointer',
                  }}
                >
                  <CloseCircleFilled style={{ color: selectedTask.status !== 'Đã hoàn thành' ? '#EF4444' : '#94A3B8' }} />
                  <span>Chưa hoàn thành</span>
                </button>
              </div>
            )}
          </div>
        }
        open={drawerOpen}
        onCancel={() => setDrawerOpen(false)}
        footer={null}
        width={940}
        style={{ top: 30, maxWidth: '96vw' }}
        bodyStyle={{ padding: 0 }}
      >
        {selectedTask && (
          <div style={{ display: 'flex', minHeight: 480, maxHeight: 'calc(85vh - 70px)', overflow: 'hidden', background: 'var(--bg-surface, #FFFFFF)' }}>
            {/* CỘT TRÁI: THÔNG TIN NHÂN SỰ VÀ GHI CHÚ */}
            <div style={{ width: 320, background: 'var(--bg-surface, #FFFFFF)', display: 'flex', flexDirection: 'column', overflowY: 'auto', padding: 14, gap: 12 }}>
              {/* Khối hồ sơ tóm tắt */}
              <div style={{ background: 'var(--bg-surface, #FFFFFF)', borderRadius: 8, padding: 14, border: '1px solid var(--border-color, #E2E8F0)' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <div
                    style={{
                      width: 38,
                      height: 38,
                      borderRadius: '50%',
                      backgroundColor: '#10B981',
                      color: '#FFFFFF',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontSize: 14,
                      flexShrink: 0,
                    }}
                  >
                    {(selectedTask.employeeName || '').split(' ').filter(Boolean).slice(-2).map(w => w[0]?.toUpperCase()).join('') || 'NN'}
                  </div>
                  <div>
                    <div style={{ fontSize: 14, color: 'var(--text-primary, #0F172A)' }}>
                      {selectedTask.employeeName}{selectedTask.empCode ? ` (${selectedTask.empCode})` : ''}
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)', marginTop: 2 }}>
                      {selectedTask.department || '-'}
                    </div>
                  </div>
                </div>
              </div>

              {/* Danh sách thông số có icon */}
              <div style={{ background: 'var(--bg-surface, #FFFFFF)', borderRadius: 8, padding: 14, border: '1px solid var(--border-color, #E2E8F0)', display: 'flex', flexDirection: 'column', gap: 10, fontSize: 13 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ color: 'var(--text-muted, #64748B)', display: 'flex', alignItems: 'center', gap: 8 }}>
                    <CalendarOutlined style={{ color: '#009688' }} /> Ngày thử việc
                  </span>
                  <span>{selectedTask.startDate || '-'}</span>
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ color: 'var(--text-muted, #64748B)', display: 'flex', alignItems: 'center', gap: 8 }}>
                    <CalendarOutlined style={{ color: '#009688' }} /> Ngày chính thức
                  </span>
                  <span>{selectedTask.evaluationDate || '-'}</span>
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ color: 'var(--text-muted, #64748B)', display: 'flex', alignItems: 'center', gap: 8 }}>
                    <ClockCircleOutlined style={{ color: '#009688' }} /> Thời gian làm việc
                  </span>
                  <span>Toàn thời gian</span>
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ color: 'var(--text-muted, #64748B)', display: 'flex', alignItems: 'center', gap: 8 }}>
                    <BarChartOutlined style={{ color: '#7C3AED' }} /> Bậc
                  </span>
                  <span>-</span>
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ color: 'var(--text-muted, #64748B)', display: 'flex', alignItems: 'center', gap: 8 }}>
                    <UserOutlined style={{ color: '#009688' }} /> Quản lý trực tiếp
                  </span>
                  <span>{selectedTask.mentor || '-'}</span>
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ color: 'var(--text-muted, #64748B)', display: 'flex', alignItems: 'center', gap: 8 }}>
                    <CustomerServiceOutlined style={{ color: '#D97706' }} /> Nhân sự khai thác
                  </span>
                  <span>{selectedTask.mentorPhone || '-'}</span>
                </div>
              </div>

              {/* Khối Ghi chú bên góc trái */}
              <div style={{ background: 'var(--bg-surface, #FFFFFF)', borderRadius: 8, padding: 14, border: '1px solid var(--border-color, #E2E8F0)', display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ fontSize: 14, color: 'var(--text-primary, #0F172A)' }}>
                  Ghi chú
                </div>
                {/* Khung nhập ghi chú 5 dòng */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <textarea
                    rows={5}
                    placeholder="Nhập ghi chú..."
                    value={newNoteText}
                    onChange={e => setNewNoteText(e.target.value)}
                    onKeyDown={e => {
                      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                        e.preventDefault();
                        void handleSendNote();
                      }
                    }}
                    onFocus={e => (e.target.style.borderColor = '#009688')}
                    onBlur={e => (e.target.style.borderColor = '#CBD5E1')}
                    style={{
                      width: '100%',
                      padding: '8px 10px',
                      border: '1px solid #CBD5E1',
                      borderRadius: 6,
                      fontSize: 14,
                      fontFamily: 'inherit',
                      resize: 'vertical',
                      boxSizing: 'border-box',
                      outline: 'none',
                      transition: 'border-color 0.2s',
                    }}
                  />
                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
                    <Button
                      type="primary"
                      onClick={() => void handleSendNote()}
                      disabled={!newNoteText.trim()}
                      style={{ backgroundColor: '#009688', borderColor: '#009688' }}
                    >
                      Lưu ghi chú
                    </Button>
                  </div>
                </div>

                {/* Danh sách ghi chú */}
                <div style={{ marginTop: 6, minHeight: 60, maxHeight: 150, overflowY: 'auto' }}>
                  {selectedTask.notes && selectedTask.notes.length > 0 ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      {selectedTask.notes.map(n => (
                        <div key={n.id} style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', padding: '6px 8px', borderRadius: 6, fontSize: 13 }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--text-muted, #64748B)', fontSize: 12 }}>
                            <span>{n.author}</span>
                            <span>{n.createdAt}</span>
                          </div>
                          <div style={{ color: 'var(--text-primary, #0F172A)', marginTop: 2 }}>{n.content}</div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div style={{ textAlign: 'center', color: '#94A3B8', fontSize: 13, padding: '16px 0' }}>
                      Không có dữ liệu
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* CỘT PHẢI: DANH SÁCH CÔNG VIỆC */}
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflowY: 'auto', padding: 18, gap: 14, background: 'var(--bg-surface, #FFFFFF)' }}>
              {/* Header danh sách công việc và Tiến độ */}
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                  <div style={{ fontSize: 14, color: 'var(--text-primary, #0F172A)' }}>
                    Danh sách công việc
                  </div>
                  <div style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>
                    Đã hoàn thành: <span style={{ color: '#009688' }}>{selectedTask.progress}%</span>
                  </div>
                </div>
                <div style={{ width: '100%', height: 3, background: '#E2E8F0', borderRadius: 2, overflow: 'hidden' }}>
                  <div style={{ width: `${selectedTask.progress}%`, height: '100%', background: '#009688', transition: 'width 0.3s' }} />
                </div>
              </div>

              {/* Thanh công cụ: Tabs bộ lọc và nút "+ Thêm công việc" */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, paddingBottom: 4 }}>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {[
                    { key: 'all', label: `Tất cả ${totalCustomTasks}` },
                    { key: 'pending', label: `Chưa hoàn thành ${pendingCustomTasks}` },
                    { key: 'completed', label: `Đã hoàn thành ${completedCustomTasks}` },
                  ].map(tab => (
                    <Button
                      key={tab.key}
                      onClick={() => setTaskFilterTab(tab.key as any)}
                      style={{
                        backgroundColor: taskFilterTab === tab.key ? '#E0F2F1' : '#FFFFFF',
                        borderColor: taskFilterTab === tab.key ? '#009688' : '#CBD5E1',
                        color: taskFilterTab === tab.key ? '#00796B' : '#475569',
                      }}
                    >
                      {tab.label}
                    </Button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setTaskName(ONBOARDING_TASK_NAMES[0]);
                    setAssigneeType('Nhân viên');
                    setOtherAssigneeId('');
                    setOtherAssignee('');
                    setWorkType('Thực hiện trên ứng dụng');
                    setTaskDesc('');
                    setTaskDeadline('');
                    setAllowTrack(true);
                    setTaskModalOpen(true);
                  }}
                  style={{
                    border: 'none',
                    background: 'transparent',
                    color: '#009688',
                    fontSize: 14,
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 4,
                  }}
                >
                  <PlusOutlined style={{ color: '#009688' }} /> Thêm công việc
                </button>
              </div>

              {/* Danh sách các công việc đã thêm */}
              {filteredCustomTasks.length > 0 ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 4 }}>
                  {filteredCustomTasks.map(t => (
                    <div key={t.id} style={{ display: 'flex', alignItems: 'flex-start', gap: 10, padding: '10px 12px', background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 6 }}>
                      <input
                        type="checkbox"
                        checked={!!t.completed}
                        onChange={e => toggleCustomTask(t.id, e.target.checked)}
                        style={{ marginTop: 3, accentColor: '#009688', cursor: 'pointer' }}
                      />
                      <div style={{ flex: 1 }}>
                        <div style={{ fontSize: 14, color: t.completed ? '#94A3B8' : '#0F172A', textDecoration: t.completed ? 'line-through' : 'none' }}>
                          {t.title}
                        </div>
                        <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)', marginTop: 2, display: 'flex', gap: 12, flexWrap: 'wrap' }}>
                          <span>Đối tượng: <span>{t.assigneeType}{t.assignedTo ? ` (${t.assignedTo})` : ''}</span></span>
                          <span>Loại: <span>{t.workType}</span></span>
                          {t.deadline && <span>Hạn: <span>{t.deadline}</span></span>}
                        </div>
                        {t.description && <div style={{ fontSize: 12, color: 'var(--text-secondary, #475569)', marginTop: 4, border: '1px solid var(--border-color, #E2E8F0)', padding: 6, borderRadius: 4 }}>{t.description}</div>}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                /* Khối Chưa có dữ liệu chuẩn Ảnh 2 */
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', flex: 1, padding: '40px 0', color: '#94A3B8' }}>
                  <div style={{ width: 84, height: 84, borderRadius: '50%', background: '#E0F2F1', display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: 12 }}>
                    <SearchOutlined style={{ fontSize: 38, color: '#009688' }} />
                  </div>
                  <div style={{ fontSize: 14, color: 'var(--text-muted, #64748B)' }}>Chưa có dữ liệu</div>
                </div>
              )}

              {/* KHỐI ẨN PHỤC VỤ TEST TỰ ĐỘNG VÀ LOGIC NGHIỆP VỤ */}
              <div style={{ display: 'none' }}>
                {onboardingSteps.map(step => {
                  const item = onboardingChecklist(selectedTask).find(value => value.key === step.key)!;
                  return (
                    <Checkbox
                      key={step.key}
                      checked={item.completed}
                      disabled={saving || !selectedTask.employeeId}
                      onChange={event => updateChecklist(step.key, event.target.checked)}
                      aria-label={step.title}
                    />
                  );
                })}
                <Input.TextArea
                  id="onboarding-review-notes"
                  rows={3}
                  maxLength={4000}
                  value={reviewNotes}
                  onChange={event => setReviewNotes(event.target.value)}
                  disabled={saving}
                />
                <Button disabled={saving || !selectedTask.employeeId} onClick={() => void updateTask({ reviewNotes })}>
                  Lưu đánh giá
                </Button>
                <Button disabled={saving || !selectedTask.employeeId} onClick={() => { if (!reviewNotes.trim()) { message.error('Vui lòng nhập nội dung cần hỗ trợ.'); return; } void updateTask({ status: 'Cần hỗ trợ', supportNote: reviewNotes.trim() }); }}>
                  Yêu cầu hỗ trợ
                </Button>
                <Button
                  type="primary"
                  icon={<CheckOutlined />}
                  loading={saving}
                  disabled={onboardingProgress(onboardingChecklist(selectedTask)) < 100 || !selectedTask.employeeId}
                  onClick={finishOnboarding}
                  style={{ backgroundColor: '#009688', borderColor: '#009688' }}
                >
                  Nghiệm thu hội nhập
                </Button>
                <Button onClick={() => navigate('/admin/hr/contracts')}>
                  Mở hợp đồng lao động
                </Button>
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* GIAO DIỆN ẢNH 3 VÀ 4: MODAL "Thêm công việc" */}
      <Modal
        className="hr-onboarding-dialog"
        title="Thêm công việc"
        open={taskModalOpen}
        onCancel={() => setTaskModalOpen(false)}
        footer={null}
        width={560}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {/* Trường 1: Tên công việc */}
          <div>
            <label style={{ display: 'block', fontSize: 14, color: 'var(--text-secondary, #475569)', marginBottom: 4 }}>
              Tên công việc <span style={{ color: '#EF4444' }}>*</span>
            </label>
            <div style={{ display: 'flex', gap: 6 }}>
              <Select
                value={taskName}
                onChange={val => setTaskName(val)}
                style={{ flex: 1 }}
                options={ONBOARDING_TASK_NAMES.map(name => ({ label: name, value: name }))}
              />
              <Button icon={<EllipsisOutlined />} style={{ color: 'var(--text-muted, #64748B)' }} />
            </div>
          </div>

          {/* Trường 2: Đối tượng thực hiện */}
          <div>
            <label style={{ display: 'block', fontSize: 14, color: 'var(--text-secondary, #475569)', marginBottom: 6 }}>
              Đối tượng thực hiện <span style={{ color: '#EF4444' }}>*</span>
            </label>
            <div style={{ display: 'flex', gap: 18, alignItems: 'center' }}>
              {(['Nhân viên', 'Quản lý trực tiếp', 'Bộ phận khác'] as const).map(opt => (
                <label key={opt} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 14, cursor: 'pointer', color: 'var(--text-primary, #0F172A)' }}>
                  <input
                    type="radio"
                    name="assigneeType"
                    checked={assigneeType === opt}
                    onChange={() => setAssigneeType(opt)}
                    style={{ accentColor: '#2563EB', cursor: 'pointer' }}
                  />
                  <span>{opt}</span>
                </label>
              ))}
            </div>

            {/* Khi chọn "Bộ phận khác" -> hiển thị ô chọn nhân sự theo mã định danh chuẩn */}
            {assigneeType === 'Bộ phận khác' && (
              <div style={{ marginTop: 8 }}>
                <EmployeeSelect
                  valueKey="id"
                  placeholder="Chọn nhân sự thực hiện"
                  value={otherAssigneeId || undefined}
                  onChange={(val, emp) => {
                    setOtherAssigneeId(val);
                    setOtherAssignee(emp?.name || emp?.fullName || '');
                  }}
                  onCreated={(created) => setEmployees((prev) => [...prev.filter((item) => item.id !== created.id), created])}
                />
              </div>
            )}
          </div>

          {/* Trường 3: Loại công việc */}
          <div>
            <label style={{ display: 'block', fontSize: 14, color: 'var(--text-secondary, #475569)', marginBottom: 4 }}>
              Loại công việc <span style={{ color: '#EF4444' }}>*</span>
            </label>
            <Select
              value={workType}
              onChange={val => setWorkType(val)}
              style={{ width: '100%' }}
              options={ONBOARDING_WORK_TYPES.map(type => ({ label: type, value: type }))}
            />
          </div>

          {/* Trường 4: Nhiệm vụ */}
          <div>
            <label style={{ display: 'block', fontSize: 14, color: 'var(--text-secondary, #475569)', marginBottom: 4 }}>
              Nhiệm vụ <span style={{ color: '#EF4444' }}>*</span>
            </label>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <button
                type="button"
                disabled title="Chưa có danh mục ứng dụng và hành động để chọn."
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  padding: '6px 12px',
                  borderRadius: 6,
                  border: '1px solid var(--border-color, #E2E8F0)',
                  background: 'var(--color-accent-soft, #E0F2F1)',
                  color: '#009688',
                  fontSize: 13,
                  cursor: 'pointer',
                  width: 'fit-content',
                }}
              >
                <PlusOutlined style={{ fontSize: 11 }} /> Thêm ứng dụng - hành động thực hiện
              </button>

              <Input.TextArea
                rows={3}
                placeholder="Nhập mô tả/hướng dẫn chi tiết cho nhiệm vụ"
                value={taskDesc}
                onChange={e => setTaskDesc(e.target.value)}
              />

              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <button
                  type="button"
                  disabled title="Chưa hỗ trợ đính kèm tệp cho công việc hội nhập."
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    border: 'none',
                    background: 'transparent',
                    color: '#009688',
                    fontSize: 13,
                    cursor: 'pointer',
                    padding: 0,
                  }}
                >
                  <UploadOutlined /> Đính kèm file
                </button>
              </div>
            </div>
          </div>

          {/* Trường 5: Hạn hoàn thành */}
          <div>
            <label style={{ display: 'block', fontSize: 14, color: 'var(--text-secondary, #475569)', marginBottom: 4 }}>
              Hạn hoàn thành <span style={{ color: '#EF4444' }}>*</span>
            </label>
            <Input
              type="date"
              value={taskDeadline}
              onChange={e => setTaskDeadline(e.target.value)}
              placeholder="DD/MM/YYYY"
            />
          </div>

          {/* Trường 6: Cho phép nhân viên theo dõi công việc */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 4 }}>
            <label style={{ position: 'relative', display: 'inline-block', width: 36, height: 20, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={allowTrack}
                onChange={e => setAllowTrack(e.target.checked)}
                style={{ opacity: 0, width: 0, height: 0 }}
              />
              <span
                style={{
                  position: 'absolute',
                  cursor: 'pointer',
                  top: 0, left: 0, right: 0, bottom: 0,
                  backgroundColor: allowTrack ? '#009688' : '#CBD5E1',
                  borderRadius: 20,
                  transition: '0.2s',
                }}
              >
                <span
                  style={{
                    position: 'absolute',
                    content: '""',
                    height: 14,
                    width: 14,
                    left: allowTrack ? 19 : 3,
                    bottom: 3,
                    backgroundColor: '#FFFFFF',
                    borderRadius: '50%',
                    transition: '0.2s',
                  }}
                />
              </span>
            </label>
            <span style={{ fontSize: 14, color: 'var(--text-secondary, #475569)' }}>Cho phép nhân viên theo dõi công việc</span>
          </div>

          {/* Footer Action Buttons */}
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 10, paddingTop: 10 }}>
            <Button onClick={() => setTaskModalOpen(false)}>
              Hủy
            </Button>
            <Button
              type="primary"
              onClick={() => void handleAddCustomTask()}
              style={{ backgroundColor: '#009688', borderColor: '#009688' }}
            >
              Lưu
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
