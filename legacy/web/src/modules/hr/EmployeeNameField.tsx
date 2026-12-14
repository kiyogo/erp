import React from 'react';
import { EmployeeSelect } from './EmployeeSelect';
import type { EnterpriseEmployee } from '../../api/endpoints';

// Legacy voucher APIs persist a name snapshot. The picker always resolves a real ID first.
type Props = {
  value?: string | string[];
  onChange?: (value: string | string[]) => void;
  onSelectEmployee?: (employee?: EnterpriseEmployee) => void;
  onSelectEmployees?: (employees: EnterpriseEmployee[]) => void;
  onCreated?: (employee: EnterpriseEmployee) => void;
  placeholder?: string;
  multiple?: boolean;
  disabled?: boolean;
};
const displayName = (employee: EnterpriseEmployee) => String(employee.name || employee.fullName || '').trim();

export function EmployeeNameField({ value, onChange, multiple, onSelectEmployee, onSelectEmployees, ...rest }: Props) {
  const [selection, setSelection] = React.useState<{ ids: string | string[]; snapshot: string }>();
  const selected = selection && selection.snapshot === JSON.stringify(value) ? selection.ids : value;
  return <EmployeeSelect {...rest} multiple={multiple} valueKey="id" value={selected}
    onSelectEmployee={(emp) => {
      if (multiple) return;
      const name = emp ? displayName(emp) : '';
      setSelection({ ids: String(emp?.id || emp?.key || ''), snapshot: JSON.stringify(name) });
      onChange?.(name);
      onSelectEmployee?.(emp);
    }}
    onSelectEmployees={(employees) => {
      const names = employees.map(displayName);
      setSelection({ ids: employees.map((emp) => String(emp.id || emp.key)), snapshot: JSON.stringify(names) });
      onChange?.(names);
      onSelectEmployees?.(employees);
    }} />;
}
