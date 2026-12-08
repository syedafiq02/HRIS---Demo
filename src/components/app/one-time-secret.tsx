"use client";

import { Copy } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

/** Shows a secret (e.g. a temporary password) exactly once. The value is never persisted client-side. */
export function OneTimeSecretDialog({ title, description, secret, onClose, closeLabel = "Done" }: { title: string; description: string; secret: string | null; onClose: () => void; closeLabel?: string }) {
  return (
    <Dialog open={!!secret} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <div className="flex items-center gap-2 rounded-lg border bg-muted/50 px-3 py-2 font-mono text-sm">
          <span className="flex-1 select-all">{secret}</span>
          <Button size="icon-sm" variant="ghost" aria-label="Copy" onClick={() => secret && navigator.clipboard.writeText(secret).then(() => toast.success("Copied"))}>
            <Copy />
          </Button>
        </div>
        <DialogFooter>
          <Button onClick={onClose}>{closeLabel}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
