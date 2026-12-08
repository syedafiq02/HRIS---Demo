"use client";

import { useState, useTransition, type ReactNode } from "react";
import { toast } from "sonner";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import type { ActionResult } from "@/lib/action-result";

type Props = {
  label: ReactNode;
  title: string;
  description?: string;
  /** Called with the optional note. Bind ids on the server side or via closure. */
  action: (note: string | null) => Promise<ActionResult<unknown>>;
  variant?: "default" | "outline" | "secondary" | "ghost" | "destructive";
  size?: "default" | "sm" | "xs" | "icon-sm";
  confirmLabel?: string;
  /** "none" | "optional" | "required" */
  note?: "none" | "optional" | "required";
  notePlaceholder?: string;
  /** Skip the confirmation dialog (simple, reversible actions). */
  immediate?: boolean;
  redirectTo?: string;
  disabled?: boolean;
};

export function ConfirmAction({ label, title, description, action, variant = "outline", size = "sm", confirmLabel = "Confirm", note = "none", notePlaceholder, immediate, redirectTo, disabled }: Props) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [pending, start] = useTransition();
  const router = useRouter();

  const run = () =>
    start(async () => {
      const res = await action(text.trim() ? text.trim() : null);
      if (res.ok) {
        toast.success(res.message ?? "Done");
        setOpen(false);
        setText("");
        if (redirectTo) router.push(redirectTo);
      } else toast.error(res.error);
    });

  if (immediate)
    return (
      <Button variant={variant} size={size} onClick={run} disabled={pending || disabled}>
        {label}
      </Button>
    );

  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <AlertDialogTrigger asChild>
        <Button variant={variant} size={size} disabled={disabled}>
          {label}
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          {description && <AlertDialogDescription>{description}</AlertDialogDescription>}
        </AlertDialogHeader>
        {note !== "none" && (
          <Textarea value={text} onChange={(e) => setText(e.target.value)} placeholder={notePlaceholder ?? (note === "required" ? "Reason (required)" : "Comment (optional)")} rows={3} maxLength={500} />
        )}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
          <AlertDialogAction
            disabled={pending || (note === "required" && text.trim().length < 3)}
            onClick={(e) => {
              e.preventDefault();
              run();
            }}
            className={variant === "destructive" ? "bg-destructive text-white hover:bg-destructive/90" : undefined}
          >
            {pending ? "Working…" : confirmLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
