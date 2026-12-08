"use server";

import { z } from "zod";
import { runAction } from "@/server/action";
import { optionalIsoDate, optionalText, uuid } from "@/lib/validation/common";
import {
  bankAccountSchema,
  DOCUMENT_CATEGORIES,
  emergencyContactSchema,
  employeeCreateSchema,
  employeeUpdateSchema,
  employmentChangeSchema,
  separationSchema,
} from "@/lib/validation/employee";
import { salaryStructureSchema } from "@/lib/validation/payroll";
import {
  addBankAccount,
  addDocument,
  completeSeparation,
  createEmployee,
  createSeparation,
  decideSeparation,
  deleteEmergencyContact,
  recordEmploymentChange,
  removeDocument,
  revealSensitive,
  saveEmergencyContact,
  toggleChecklistTask,
  updateEmployee,
} from "@/server/services/employees";
import { saveSalaryStructure } from "@/server/services/payroll";
import { fromFormFile, storeFile } from "@/server/services/files";
import { DomainError } from "@/lib/errors";
import { db } from "@/lib/db";

export async function createEmployeeAction(raw: z.input<typeof employeeCreateSchema>) {
  return runAction(employeeCreateSchema, raw, (i, ctx) => createEmployee(ctx, i), { permission: "employee.create", message: "Employee created" });
}

export async function updateEmployeeAction(raw: z.input<typeof employeeUpdateSchema>) {
  return runAction(
    employeeUpdateSchema,
    raw,
    (i, ctx) => updateEmployee(ctx, i, { icNumber: i.icNumber, passportNo: i.passportNo, taxNumber: i.taxNumber }).then((e) => e.id),
    { permission: "employee.update", message: "Employee updated" },
  );
}

const revealSchema = z.object({ employeeId: uuid, field: z.enum(["icNumber", "passportNo", "taxNumber", "bankAccount"]), bankAccountId: z.string().uuid().optional() });
export async function revealSensitiveAction(raw: z.input<typeof revealSchema>) {
  return runAction(revealSchema, raw, (i, ctx) => revealSensitive(ctx, i.employeeId, i.field, i.bankAccountId), { revalidate: [] });
}

export async function recordChangeAction(raw: z.input<typeof employmentChangeSchema>) {
  return runAction(employmentChangeSchema, raw, (i, ctx) => recordEmploymentChange(ctx, i).then((e) => e.id), { permission: "employee.lifecycle", message: "Employment change recorded" });
}

export async function createSeparationAction(raw: z.input<typeof separationSchema>) {
  return runAction(separationSchema, raw, (i, ctx) => createSeparation(ctx, i).then((s) => s.id), { message: "Separation recorded" });
}

const decideSchema = z.object({ id: uuid, approve: z.boolean(), note: optionalText(500) });
export async function decideSeparationAction(raw: z.input<typeof decideSchema>) {
  return runAction(decideSchema, raw, (i, ctx) => decideSeparation(ctx, i.id, i.approve, i.note), { permission: "employee.lifecycle", message: "Decision recorded" });
}

const completeSchema = z.object({ id: uuid, notes: optionalText(2000) });
export async function completeSeparationAction(raw: z.input<typeof completeSchema>) {
  return runAction(completeSchema, raw, (i, ctx) => completeSeparation(ctx, i.id, i.notes), { permission: "employee.lifecycle", message: "Separation completed and access disabled" });
}

const taskSchema = z.object({ id: uuid, done: z.boolean() });
export async function toggleTaskAction(raw: z.input<typeof taskSchema>) {
  return runAction(taskSchema, raw, (i, ctx) => toggleChecklistTask(ctx, i.id, i.done), { permission: "employee.lifecycle" });
}

export async function saveContactAction(raw: z.input<typeof emergencyContactSchema>) {
  return runAction(emergencyContactSchema, raw, (i, ctx) => saveEmergencyContact(ctx, i).then((c) => c.id), { message: "Emergency contact saved" });
}

export async function deleteContactAction(raw: { id: string }) {
  return runAction(z.object({ id: uuid }), raw, (i, ctx) => deleteEmergencyContact(ctx, i.id), { message: "Emergency contact removed" });
}

export async function addBankAccountAction(raw: z.input<typeof bankAccountSchema>) {
  return runAction(bankAccountSchema, raw, (i, ctx) => addBankAccount(ctx, i).then((a) => a.id), { permission: "employee.update", message: "Bank account saved" });
}

const documentSchema = z.object({ employeeId: uuid, category: z.enum(DOCUMENT_CATEGORIES), title: z.string().trim().min(2).max(120), expiryDate: optionalIsoDate });
export async function uploadDocumentAction(raw: z.input<typeof documentSchema> & { file?: unknown }) {
  const upload = raw?.file;
  return runAction(
    documentSchema,
    raw,
    async (i, ctx) => {
      const file = await fromFormFile(upload);
      if (!file) throw new DomainError("Choose a file to upload.");
      return db.$transaction(async (tx) => {
        const stored = await storeFile(file, { purpose: "EMPLOYEE_DOCUMENT", ownerEmployeeId: i.employeeId, uploadedById: ctx.userId }, tx);
        return (await addDocument(ctx, { ...i, fileId: stored.id }, tx)).id;
      });
    },
    { permission: "employee.documents.manage", message: "Document uploaded" },
  );
}

export async function removeDocumentAction(raw: { id: string }) {
  return runAction(z.object({ id: uuid }), raw, (i, ctx) => removeDocument(ctx, i.id), { permission: "employee.documents.manage", message: "Document archived" });
}

export async function saveSalaryAction(raw: z.input<typeof salaryStructureSchema>) {
  return runAction(salaryStructureSchema, raw, (i, ctx) => saveSalaryStructure(ctx, i).then((s) => s.id), { permission: "salary.manage", message: "Salary structure saved" });
}

