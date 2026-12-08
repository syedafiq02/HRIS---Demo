"use client";

import { useState, useTransition, type ReactNode } from "react";
import { useForm, Controller, type FieldValues, type Resolver } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { z } from "zod";
import { toast } from "sonner";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Alert, AlertDescription } from "@/components/ui/alert";
import type { ActionResult } from "@/lib/action-result";

export type Option = { value: string; label: string };

export type FieldSpec = {
  name: string;
  label: string;
  type?: "text" | "email" | "number" | "date" | "time" | "datetime-local" | "textarea" | "select" | "checkbox" | "password" | "multiselect" | "file" | "heading";
  accept?: string;
  options?: Option[];
  placeholder?: string;
  description?: string;
  /** Column span in the 2-column grid (default 1; textareas default to 2). */
  span?: 1 | 2;
  required?: boolean;
  step?: string;
  allowEmpty?: boolean; // select: allow "none"
  disabled?: boolean;
};

type Props<S extends z.ZodType> = {
  schema: S;
  action: (values: z.output<S>) => Promise<ActionResult<unknown>>;
  fields: FieldSpec[];
  defaultValues?: Record<string, unknown>;
  submitLabel?: string;
  onSuccess?: (data: unknown) => void;
  /** Extra content rendered above the submit button. */
  footer?: ReactNode;
  columns?: 1 | 2;
  resetOnSuccess?: boolean;
  className?: string;
  /** Hidden values merged into the payload (e.g. ids). */
  hidden?: Record<string, unknown>;
};

const NONE = "__none__";

/**
 * Declarative form: React Hook Form + Zod on the client for instant feedback, then the
 * server action re-validates with the same schema and enforces authorisation.
 */
export function FormBuilder<S extends z.ZodType>({ schema, action, fields, defaultValues, submitLabel = "Save", onSuccess, footer, columns = 2, resetOnSuccess, className, hidden }: Props<S>) {
  const [pending, startTransition] = useTransition();
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<FieldValues>({
    resolver: zodResolver(schema as never) as unknown as Resolver<FieldValues>,
    defaultValues: { ...(hidden ?? {}), ...(defaultValues ?? {}) },
    mode: "onTouched",
  });

  const submit = form.handleSubmit((raw) => {
    const values = Object.fromEntries(Object.entries(raw).filter(([k]) => !fields.some((f) => f.name === k && f.type === "heading")));
    setFormError(null);
    startTransition(async () => {
      // Files are not part of the Zod schema (they're validated server-side by content), so pass them through raw.
      const files = Object.fromEntries(fields.filter((f) => f.type === "file").map((f) => [f.name, form.getValues(f.name) ?? null]));
      const res = await action({ ...values, ...files, ...(hidden ?? {}) } as z.output<S>);
      if (res.ok) {
        toast.success(res.message ?? "Saved");
        if (resetOnSuccess) form.reset();
        onSuccess?.(res.data);
      } else {
        setFormError(res.error);
        for (const [key, msgs] of Object.entries(res.fieldErrors ?? {})) {
          if (fields.some((f) => f.name === key)) form.setError(key, { message: msgs[0] });
        }
        toast.error(res.error);
      }
    });
  });

  return (
    <form onSubmit={submit} className={cn("space-y-5", className)} noValidate>
      {formError && (
        <Alert variant="destructive">
          <AlertDescription>{formError}</AlertDescription>
        </Alert>
      )}
      <div className={cn("grid gap-4", columns === 2 && "sm:grid-cols-2")}>
        {fields.map((f) => {
          if (f.type === "heading")
            return (
              <div key={f.name} className={cn("border-b pb-1.5 pt-2 first:pt-0", columns === 2 && "sm:col-span-2")}>
                <p className="text-sm font-semibold text-foreground">{f.label}</p>
                {f.description && <p className="text-xs text-muted-foreground">{f.description}</p>}
              </div>
            );
          const err = form.formState.errors[f.name];
          const span = f.span ?? (f.type === "textarea" ? 2 : 1);
          const id = `f-${f.name}`;
          return (
            <Field key={f.name} data-invalid={!!err} className={cn(span === 2 && columns === 2 && "sm:col-span-2")}>
              {f.type !== "checkbox" && (
                <FieldLabel htmlFor={id}>
                  {f.label}
                  {f.required && <span className="text-destructive">*</span>}
                </FieldLabel>
              )}
              <Controller
                control={form.control}
                name={f.name}
                render={({ field }) => {
                  switch (f.type) {
                    case "textarea":
                      return <Textarea id={id} rows={3} placeholder={f.placeholder} disabled={f.disabled} {...field} value={(field.value as string) ?? ""} aria-invalid={!!err} />;
                    case "checkbox":
                      return (
                        <label className="flex items-center gap-2 text-sm">
                          <Checkbox id={id} checked={!!field.value} onCheckedChange={(v) => field.onChange(v === true)} disabled={f.disabled} />
                          {f.label}
                        </label>
                      );
                    case "select":
                      return (
                        <Select value={field.value ? String(field.value) : f.allowEmpty ? NONE : undefined} onValueChange={(v) => field.onChange(v === NONE ? null : v)} disabled={f.disabled}>
                          <SelectTrigger id={id} className="w-full" aria-invalid={!!err}>
                            <SelectValue placeholder={f.placeholder ?? "Select…"} />
                          </SelectTrigger>
                          <SelectContent>
                            {f.allowEmpty && <SelectItem value={NONE}>— None —</SelectItem>}
                            {(f.options ?? []).map((o) => (
                              <SelectItem key={o.value} value={o.value}>
                                {o.label}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      );
                    case "file":
                      return (
                        <Input
                          id={id}
                          type="file"
                          accept={f.accept ?? ".pdf,.png,.jpg,.jpeg,.webp,.docx"}
                          disabled={f.disabled}
                          onChange={(e) => field.onChange(e.target.files?.[0] ?? null)}
                          className="file:mr-3 file:rounded-md file:bg-muted file:px-2 file:text-sm"
                        />
                      );
                    case "multiselect": {
                      const selected = new Set((field.value as string[] | undefined) ?? []);
                      return (
                        <div className="max-h-48 space-y-1.5 overflow-y-auto rounded-lg border p-2.5">
                          {(f.options ?? []).map((o) => (
                            <label key={o.value} className="flex items-center gap-2 text-sm">
                              <Checkbox
                                checked={selected.has(o.value)}
                                onCheckedChange={(v) => {
                                  const next = new Set(selected);
                                  if (v === true) next.add(o.value);
                                  else next.delete(o.value);
                                  field.onChange([...next]);
                                }}
                              />
                              {o.label}
                            </label>
                          ))}
                          {!f.options?.length && <p className="text-sm text-muted-foreground">No options available.</p>}
                        </div>
                      );
                    }
                    default:
                      return (
                        <Input
                          id={id}
                          type={f.type ?? "text"}
                          step={f.step ?? (f.type === "number" ? "any" : undefined)}
                          placeholder={f.placeholder}
                          disabled={f.disabled}
                          autoComplete={f.type === "password" ? "new-password" : undefined}
                          {...field}
                          value={field.value === null || field.value === undefined ? "" : String(field.value)}
                          onChange={(e) => field.onChange(f.type === "number" ? (e.target.value === "" ? undefined : e.target.value) : e.target.value)}
                          aria-invalid={!!err}
                        />
                      );
                  }
                }}
              />
              {f.description && <FieldDescription>{f.description}</FieldDescription>}
              {err && <FieldError errors={[{ message: String(err.message ?? "Invalid value") }]} />}
            </Field>
          );
        })}
      </div>
      {footer}
      <div className="flex justify-end gap-2">
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : submitLabel}
        </Button>
      </div>
    </form>
  );
}
