"use client";

import { z } from "zod";
import { FormDialog } from "@/components/app/form-dialog";
import type { Option } from "@/components/app/form-builder";
import { saveDepartmentAction, savePositionAction } from "../actions";

const code = (max: number) => z.string().trim().toUpperCase().min(2, "At least 2 characters").max(max).regex(/^[A-Z0-9_-]+$/, "Use letters, numbers, - or _");

const deptSchema = z.object({
  id: z.string().uuid().optional(),
  code: code(12),
  name: z.string().trim().min(2, "Enter a name").max(80),
  description: z.string().trim().max(500).optional().nullable(),
  parentId: z.string().optional().nullable(),
  headId: z.string().optional().nullable(),
  isActive: z.boolean(),
});

export type DeptData = { id: string; code: string; name: string; description: string | null; parentId: string | null; headId: string | null; isActive: boolean };

export function DepartmentDialog({ departments, employees, item }: { departments: Option[]; employees: Option[]; item?: DeptData }) {
  return (
    <FormDialog
      title={item ? `Edit ${item.name}` : "New department"}
      triggerLabel={item ? "Edit" : "New department"}
      triggerVariant={item ? "ghost" : "default"}
      triggerSize={item ? "xs" : "default"}
      schema={deptSchema}
      action={saveDepartmentAction}
      hidden={item ? { id: item.id } : undefined}
      defaultValues={{ code: item?.code ?? "", name: item?.name ?? "", description: item?.description ?? "", parentId: item?.parentId ?? null, headId: item?.headId ?? null, isActive: item?.isActive ?? true }}
      fields={[
        { name: "name", label: "Name", required: true },
        { name: "code", label: "Code", required: true, placeholder: "e.g. FIN" },
        { name: "parentId", label: "Parent department", type: "select", options: departments.filter((d) => d.value !== item?.id), allowEmpty: true },
        { name: "headId", label: "Head of department", type: "select", options: employees, allowEmpty: true, description: "The head can approve leave for the whole department." },
        { name: "description", label: "Description", type: "textarea" },
        { name: "isActive", label: "Active", type: "checkbox", span: 2 },
      ]}
    />
  );
}

const posSchema = z.object({
  id: z.string().uuid().optional(),
  code: code(16),
  title: z.string().trim().min(2, "Enter a title").max(80),
  grade: z.string().trim().max(20).optional().nullable(),
  description: z.string().trim().max(500).optional().nullable(),
  departmentId: z.string().optional().nullable(),
  isActive: z.boolean(),
});

export type PosData = { id: string; code: string; title: string; grade: string | null; description: string | null; departmentId: string | null; isActive: boolean };

export function PositionDialog({ departments, item }: { departments: Option[]; item?: PosData }) {
  return (
    <FormDialog
      title={item ? `Edit ${item.title}` : "New position"}
      triggerLabel={item ? "Edit" : "New position"}
      triggerVariant={item ? "ghost" : "default"}
      triggerSize={item ? "xs" : "default"}
      schema={posSchema}
      action={savePositionAction}
      hidden={item ? { id: item.id } : undefined}
      defaultValues={{ code: item?.code ?? "", title: item?.title ?? "", grade: item?.grade ?? "", description: item?.description ?? "", departmentId: item?.departmentId ?? null, isActive: item?.isActive ?? true }}
      fields={[
        { name: "title", label: "Title", required: true },
        { name: "code", label: "Code", required: true, placeholder: "e.g. FIN-EXEC" },
        { name: "grade", label: "Grade" },
        { name: "departmentId", label: "Department", type: "select", options: departments, allowEmpty: true },
        { name: "description", label: "Description", type: "textarea" },
        { name: "isActive", label: "Active", type: "checkbox", span: 2 },
      ]}
    />
  );
}
