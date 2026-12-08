"use client";

import { useTransition } from "react";
import { CheckCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { markAllReadAction, markReadAction } from "./actions";

export function MarkRead({ id }: { id: string }) {
  const [pending, start] = useTransition();
  return (
    <Button variant="ghost" size="xs" disabled={pending} onClick={() => start(() => markReadAction(id))}>
      Mark read
    </Button>
  );
}

export function MarkAllRead() {
  const [pending, start] = useTransition();
  return (
    <Button variant="outline" disabled={pending} onClick={() => start(() => markAllReadAction())}>
      <CheckCheck /> Mark all read
    </Button>
  );
}
