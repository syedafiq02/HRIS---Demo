import { z } from "zod";
import { db } from "@/lib/db";
import { DomainError, NotFoundError } from "@/lib/errors";
import { audit } from "../audit";
import { assertCan, type AuthContext } from "../auth/context";

export const departmentSchema = z.object({
  id: z.string().uuid().optional(),
  code: z.string().trim().toUpperCase().min(2).max(12).regex(/^[A-Z0-9_-]+$/, "Use letters, numbers, - or _"),
  name: z.string().trim().min(2).max(80),
  description: z.string().trim().max(500).optional().nullable(),
  parentId: z.string().uuid().optional().nullable(),
  headId: z.string().uuid().optional().nullable(),
  isActive: z.boolean().default(true),
});

export const positionSchema = z.object({
  id: z.string().uuid().optional(),
  code: z.string().trim().toUpperCase().min(2).max(16).regex(/^[A-Z0-9_-]+$/, "Use letters, numbers, - or _"),
  title: z.string().trim().min(2).max(80),
  grade: z.string().trim().max(20).optional().nullable(),
  description: z.string().trim().max(500).optional().nullable(),
  departmentId: z.string().uuid().optional().nullable(),
  isActive: z.boolean().default(true),
});

export async function listDepartments() {
  return db.department.findMany({
    orderBy: { name: "asc" },
    include: {
      head: { select: { id: true, firstName: true, lastName: true } },
      parent: { select: { id: true, name: true } },
      _count: { select: { employees: { where: { deletedAt: null, status: { in: ["ACTIVE", "PROBATION", "ON_LEAVE"] } } } } },
    },
  });
}

export async function saveDepartment(ctx: AuthContext, input: z.infer<typeof departmentSchema>) {
  assertCan(ctx, "org.manage");
  if (input.id && input.parentId === input.id) throw new DomainError("A department cannot be its own parent.");
  const data = {
    code: input.code,
    name: input.name,
    description: input.description || null,
    parentId: input.parentId || null,
    headId: input.headId || null,
    isActive: input.isActive,
  };
  return db.$transaction(async (tx) => {
    if (data.headId) {
      const head = await tx.employee.findFirst({ where: { id: data.headId, deletedAt: null } });
      if (!head) throw new NotFoundError("Department head");
      // A person can head one department: clear any other assignment.
      await tx.department.updateMany({ where: { headId: data.headId, ...(input.id ? { id: { not: input.id } } : {}) }, data: { headId: null } });
    }
    const dept = input.id ? await tx.department.update({ where: { id: input.id }, data }) : await tx.department.create({ data });
    await audit(tx, ctx, { action: input.id ? "DEPARTMENT_UPDATED" : "DEPARTMENT_CREATED", entityType: "Department", entityId: dept.id, summary: `${input.id ? "Updated" : "Created"} department ${dept.name}`, changes: data, raw: true });
    return dept;
  });
}

export async function listPositions() {
  return db.position.findMany({
    orderBy: [{ title: "asc" }],
    include: { department: { select: { id: true, name: true } }, _count: { select: { employees: { where: { deletedAt: null } } } } },
  });
}

export async function savePosition(ctx: AuthContext, input: z.infer<typeof positionSchema>) {
  assertCan(ctx, "org.manage");
  const data = {
    code: input.code,
    title: input.title,
    grade: input.grade || null,
    description: input.description || null,
    departmentId: input.departmentId || null,
    isActive: input.isActive,
  };
  return db.$transaction(async (tx) => {
    const pos = input.id ? await tx.position.update({ where: { id: input.id }, data }) : await tx.position.create({ data });
    await audit(tx, ctx, { action: input.id ? "POSITION_UPDATED" : "POSITION_CREATED", entityType: "Position", entityId: pos.id, summary: `${input.id ? "Updated" : "Created"} position ${pos.title}`, changes: data, raw: true });
    return pos;
  });
}

/** Lightweight option lists for forms. */
export async function orgOptions() {
  const [departments, positions, managers, schedules] = await Promise.all([
    db.department.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.position.findMany({ where: { isActive: true }, orderBy: { title: "asc" }, select: { id: true, title: true, departmentId: true } }),
    db.employee.findMany({
      where: { deletedAt: null, status: { in: ["ACTIVE", "PROBATION", "ON_LEAVE"] } },
      orderBy: [{ firstName: "asc" }],
      select: { id: true, firstName: true, lastName: true, employeeNo: true },
    }),
    db.workSchedule.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true, isDefault: true } }),
  ]);
  return {
    departments: departments.map((d) => ({ value: d.id, label: d.name })),
    positions: positions.map((p) => ({ value: p.id, label: p.title, departmentId: p.departmentId })),
    employees: managers.map((m) => ({ value: m.id, label: `${m.firstName} ${m.lastName} (${m.employeeNo})` })),
    schedules: schedules.map((s) => ({ value: s.id, label: s.name + (s.isDefault ? " (default)" : "") })),
  };
}
