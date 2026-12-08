"use client";

import { useEffect, useState, useTransition } from "react";
import { toast } from "sonner";
import { Building2, Home, LogIn, LogOut, MapPin } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { StatusBadge } from "./ui-kit";
import { clockInAction, clockOutAction } from "@/app/(app)/attendance/actions";

type Props = {
  today: string;
  shift: { name: string | null; start: string | null; end: string | null; isHoliday: boolean; holidayName: string | null };
  clockInAt: string | null;
  clockOutAt: string | null;
  status: string | null;
  allowRemote: boolean;
  openPrevious: boolean;
};

const fmt = (iso: string | null) => (iso ? new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Kuala_Lumpur" }).format(new Date(iso)) : "—");

export function ClockCard({ today, shift, clockInAt, clockOutAt, status, allowRemote, openPrevious }: Props) {
  const [now, setNow] = useState<Date | null>(null);
  const [mode, setMode] = useState<"OFFICE" | "REMOTE" | "FIELD">("OFFICE");
  const [pending, start] = useTransition();
  useEffect(() => {
    // Render the clock only after mount (avoids server/client time mismatch), then tick every second.
    const tick = () => setNow(new Date());
    const first = setTimeout(tick, 0);
    const t = setInterval(tick, 1000);
    return () => {
      clearTimeout(first);
      clearInterval(t);
    };
  }, []);

  const act = (fn: () => Promise<{ ok: boolean; error?: string; message?: string }>) =>
    start(async () => {
      const r = await fn();
      if (r.ok) toast.success(r.message ?? "Done");
      else toast.error(r.error ?? "Failed");
    });

  const canClockIn = !clockInAt;
  const canClockOut = (!!clockInAt && !clockOutAt) || openPrevious;
  return (
    <Card className="gap-0 overflow-hidden py-0 shadow-xs">
      <div className="bg-gradient-to-br from-[#142b45] to-[#25496d] px-5 py-4 text-white">
        <p className="text-xs tracking-wide text-[#9fb3cb] uppercase">Malaysia time (MYT)</p>
        <p className="tabular mt-1 text-3xl font-semibold" suppressHydrationWarning>
          {now ? new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false, timeZone: "Asia/Kuala_Lumpur" }).format(now) : "--:--:--"}
        </p>
        <p className="text-sm text-[#c9d6e6]">{new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${today}T00:00:00Z`))}</p>
      </div>
      <CardContent className="space-y-4 px-5 py-4">
        <div className="flex items-center justify-between text-sm">
          <span className="text-muted-foreground">Today&apos;s shift</span>
          <span className="font-medium">{shift.isHoliday ? `Public holiday — ${shift.holidayName}` : shift.name ? `${shift.name} · ${shift.start}–${shift.end}` : "Rest day"}</span>
        </div>
        <div className="grid grid-cols-3 gap-3 text-center">
          <div className="rounded-lg bg-muted/60 py-2">
            <p className="text-xs text-muted-foreground">Clock in</p>
            <p className="tabular font-semibold">{fmt(clockInAt)}</p>
          </div>
          <div className="rounded-lg bg-muted/60 py-2">
            <p className="text-xs text-muted-foreground">Clock out</p>
            <p className="tabular font-semibold">{fmt(clockOutAt)}</p>
          </div>
          <div className="flex flex-col items-center justify-center rounded-lg bg-muted/60 py-2">
            <p className="mb-0.5 text-xs text-muted-foreground">Status</p>
            {status ? <StatusBadge status={status} /> : <span className="text-sm font-semibold">—</span>}
          </div>
        </div>
        {canClockIn && (
          <div className="flex gap-1.5" role="radiogroup" aria-label="Work location">
            {([["OFFICE", "Office", Building2], ["REMOTE", "Remote", Home], ["FIELD", "Field", MapPin]] as const)
              .filter(([v]) => v !== "REMOTE" || allowRemote)
              .map(([v, label, Icon]) => (
                <button key={v} type="button" role="radio" aria-checked={mode === v} onClick={() => setMode(v)} className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg border px-2 py-1.5 text-sm ${mode === v ? "border-primary bg-primary/5 font-medium text-primary" : "hover:bg-muted"}`}>
                  <Icon className="size-4" /> {label}
                </button>
              ))}
          </div>
        )}
        <div className="flex gap-2">
          <Button className="h-10 flex-1" disabled={!canClockIn || pending} onClick={() => act(() => clockInAction({ workMode: mode }))}>
            <LogIn /> Clock in
          </Button>
          <Button variant="outline" className="h-10 flex-1" disabled={!canClockOut || pending} onClick={() => act(() => clockOutAction())}>
            <LogOut /> Clock out
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">Times are recorded by the server clock. Forgot to clock? Submit a correction from My Attendance.</p>
      </CardContent>
    </Card>
  );
}
