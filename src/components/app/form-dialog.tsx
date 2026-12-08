"use client";

import { useState, type ReactNode } from "react";
import type { z } from "zod";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { FormBuilder, type FieldSpec } from "./form-builder";
import type { ActionResult } from "@/lib/action-result";

type Props<S extends z.ZodType> = {
  title: string;
  description?: string;
  trigger?: ReactNode;
  triggerLabel?: string;
  triggerVariant?: "default" | "outline" | "secondary" | "ghost";
  triggerSize?: "default" | "sm" | "xs";
  schema: S;
  action: (values: z.output<S>) => Promise<ActionResult<unknown>>;
  fields: FieldSpec[];
  defaultValues?: Record<string, unknown>;
  hidden?: Record<string, unknown>;
  submitLabel?: string;
  wide?: boolean;
  columns?: 1 | 2;
};

export function FormDialog<S extends z.ZodType>({ title, description, trigger, triggerLabel, triggerVariant = "default", triggerSize = "default", wide, ...form }: Props<S>) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger ?? <Button variant={triggerVariant} size={triggerSize}>{triggerLabel ?? title}</Button>}</DialogTrigger>
      <DialogContent className={wide ? "sm:max-w-3xl" : "sm:max-w-xl"}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        <div className="max-h-[70vh] overflow-y-auto px-0.5 pb-1">
          {/* key forces fresh defaults each time the dialog opens */}
          {open && <FormBuilder {...form} onSuccess={() => setOpen(false)} />}
        </div>
      </DialogContent>
    </Dialog>
  );
}
