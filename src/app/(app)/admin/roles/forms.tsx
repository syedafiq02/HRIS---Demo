"use client";

import { useMemo, useState, useTransition } from "react";
import { toast } from "sonner";
import { ConfirmAction } from "@/components/app/confirm-action";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { deleteRoleAction, saveRoleAction } from "../actions";

export type PermissionDef = { key: string; module: string; description: string };
export type RoleData = { id: string; key: string; name: string; description: string | null; isSystem: boolean; permissions: string[] };

export function RoleDialog({ catalogue, role, copyFrom }: { catalogue: PermissionDef[]; role?: RoleData; copyFrom?: RoleData }) {
  const [open, setOpen] = useState(false);
  const seed = role ?? copyFrom;
  const [key, setKey] = useState(role?.key ?? "");
  const [name, setName] = useState(role?.name ?? (copyFrom ? `${copyFrom.name} (copy)` : ""));
  const [description, setDescription] = useState(seed?.description ?? "");
  const [selected, setSelected] = useState<Set<string>>(new Set(seed?.permissions ?? []));
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [pending, start] = useTransition();

  const groups = useMemo(() => {
    const m = new Map<string, PermissionDef[]>();
    for (const p of catalogue) m.set(p.module, [...(m.get(p.module) ?? []), p]);
    return [...m.entries()];
  }, [catalogue]);

  const toggle = (k: string, on: boolean) => {
    const next = new Set(selected);
    if (on) next.add(k);
    else next.delete(k);
    setSelected(next);
  };
  const toggleGroup = (perms: PermissionDef[], on: boolean) => {
    const next = new Set(selected);
    for (const p of perms) {
      if (on) next.add(p.key);
      else next.delete(p.key);
    }
    setSelected(next);
  };

  const submit = () =>
    start(async () => {
      const res = await saveRoleAction({ id: role?.id, key, name, description: description || null, permissions: [...selected] });
      if (res.ok) {
        toast.success(res.message ?? "Saved");
        setOpen(false);
      } else {
        setErrors(res.fieldErrors ?? {});
        toast.error(res.error);
      }
    });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant={role || copyFrom ? "ghost" : "default"} size={role || copyFrom ? "xs" : "default"}>
          {role ? "Edit" : copyFrom ? "Duplicate" : "New role"}
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{role ? `Edit ${role.name}` : "New role"}</DialogTitle>
          <DialogDescription>Authorisation checks use permissions, not role names. Changes apply on each user&apos;s next request and are written to the audit log.</DialogDescription>
        </DialogHeader>
        <div className="max-h-[65vh] space-y-4 overflow-y-auto px-0.5">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="role-name">Name</Label>
              <Input id="role-name" value={name} onChange={(e) => setName(e.target.value)} aria-invalid={!!errors.name} />
              {errors.name && <p className="text-xs text-destructive">{errors.name[0]}</p>}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="role-key">Key</Label>
              <Input id="role-key" value={key} onChange={(e) => setKey(e.target.value.toUpperCase())} disabled={role?.isSystem} placeholder="E.G. PAYROLL_OFFICER" aria-invalid={!!errors.key} />
              {errors.key ? <p className="text-xs text-destructive">{errors.key[0]}</p> : role?.isSystem && <p className="text-xs text-muted-foreground">System role keys cannot change.</p>}
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="role-desc">Description</Label>
              <Textarea id="role-desc" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} />
            </div>
          </div>
          <div>
            <p className="mb-2 text-sm font-medium">
              Permissions <span className="font-normal text-muted-foreground">({selected.size} selected)</span>
            </p>
            {errors.permissions && <p className="mb-2 text-xs text-destructive">{errors.permissions[0]}</p>}
            <div className="grid gap-3 md:grid-cols-2">
              {groups.map(([module, perms]) => {
                const count = perms.filter((p) => selected.has(p.key)).length;
                return (
                  <fieldset key={module} className="rounded-lg border p-3">
                    <legend className="px-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase">{module}</legend>
                    <label className="mb-2 flex items-center gap-2 text-xs text-muted-foreground">
                      <Checkbox checked={count === perms.length ? true : count ? "indeterminate" : false} onCheckedChange={(v) => toggleGroup(perms, v === true)} />
                      Select all
                    </label>
                    <div className="space-y-1.5">
                      {perms.map((p) => (
                        <label key={p.key} className="flex items-start gap-2 text-sm">
                          <Checkbox className="mt-0.5" checked={selected.has(p.key)} onCheckedChange={(v) => toggle(p.key, v === true)} />
                          <span>
                            {p.description}
                            <span className="block font-mono text-[11px] text-muted-foreground">{p.key}</span>
                          </span>
                        </label>
                      ))}
                    </div>
                  </fieldset>
                );
              })}
            </div>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={pending}>
            {pending ? "Saving…" : "Save role"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function DeleteRoleButton({ id, name }: { id: string; name: string }) {
  return <ConfirmAction label="Delete" size="xs" variant="ghost" title={`Delete role ${name}?`} description="Only roles with no users can be deleted." confirmLabel="Delete" action={() => deleteRoleAction({ id })} />;
}
