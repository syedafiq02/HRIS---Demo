"use client";

import { Copy } from "lucide-react";
import { toast } from "sonner";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

export type CreatedEmployee = { id: string; employeeNo: string; tempPassword: string | null };

/** Shows a newly created login's one-time password exactly once, then goes to the profile. */
export function TempPasswordDialog({ created }: { created: CreatedEmployee | null }) {
  const router = useRouter();
  const go = () => created && router.push(`/employees/${created.id}`);
  return (
    <Dialog open={!!created?.tempPassword} onOpenChange={(o) => !o && go()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Employee {created?.employeeNo} created</DialogTitle>
          <DialogDescription>A login was created. Share this one-time password with the employee through a secure channel. It is shown only once and must be changed at first sign-in.</DialogDescription>
        </DialogHeader>
        <div className="flex items-center gap-2 rounded-lg border bg-muted/50 px-3 py-2 font-mono text-sm">
          <span className="flex-1 select-all">{created?.tempPassword}</span>
          <Button size="icon-sm" variant="ghost" aria-label="Copy password" onClick={() => created?.tempPassword && navigator.clipboard.writeText(created.tempPassword).then(() => toast.success("Copied"))}>
            <Copy />
          </Button>
        </div>
        <DialogFooter>
          <Button onClick={go}>Go to profile</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
