import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "cn";
import { ChevronLeft, ChevronRight, Inbox } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { humanize } from "@/lib/format";

export function PageHeader({ title, description, actions, back }: { title: string; description?: ReactNode; actions?: ReactNode; back?: { href: string; label: string } }) {
  return (
    <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        {back && (
          <Link href={back.href} className="no-print mb-1 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
            <ChevronLeft className="size-4" />
            {back.label}
          </Link>
        )}
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">{title}</h1>
        {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="no-print flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

const TONES = {
  success: "bg-emerald-50 text-emerald-700 ring-emerald-600/20",
  warning: "bg-amber-50 text-amber-700 ring-amber-600/20",
  danger: "bg-red-50 text-red-700 ring-red-600/20",
  info: "bg-blue-50 text-blue-700 ring-blue-600/20",
  neutral: "bg-slate-100 text-slate-700 ring-slate-500/20",
  navy: "bg-[#142b45]/5 text-[#142b45] ring-[#142b45]/20",
} as const;
export type Tone = keyof typeof TONES;

const STATUS_TONE: Record<string, Tone> = {
  ACTIVE: "success", APPROVED: "success", PRESENT: "success", COMPLETED: "success", PAID: "success", HIRED: "success", ACCEPTED: "success", OPEN: "success", REGISTERED: "info", CLOSED: "neutral", LOCKED: "navy", ACKNOWLEDGED: "success", VERIFIED: "success",
  PROBATION: "info", PENDING: "warning", PENDING_MANAGER: "warning", PENDING_HR: "warning", PENDING_APPROVAL: "warning", PENDING_CORRECTION: "warning", SELF_ASSESSMENT: "info", MANAGER_REVIEW: "warning", DRAFT: "neutral", PLANNED: "neutral", SCREENING: "info", SHORTLISTED: "info", INTERVIEW: "info", OFFERED: "warning", SENT: "info", SCHEDULED: "info", WAITLISTED: "warning", IN_PROGRESS: "info", ON_HOLD: "neutral",
  LATE: "warning", HALF_DAY: "warning", ON_LEAVE: "info", HOLIDAY: "neutral", REST_DAY: "neutral", ABSENT: "danger",
  REJECTED: "danger", CANCELLED: "neutral", WITHDRAWN: "neutral", DECLINED: "danger", EXPIRED: "neutral", REVERSED: "danger", REVERSAL: "danger", NO_SHOW: "danger", TERMINATED: "danger", RESIGNED: "neutral", SUSPENDED: "danger", INACTIVE: "neutral", ARCHIVED: "neutral", FILLED: "success",
};

export function StatusBadge({ status, tone, label, className }: { status?: string | null; tone?: Tone; label?: string; className?: string }) {
  const t = tone ?? (status ? STATUS_TONE[status] : undefined) ?? "neutral";
  return (
    <span className={cn("inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium whitespace-nowrap ring-1 ring-inset", TONES[t], className)}>
      {label ?? humanize(status)}
    </span>
  );
}

export function StatCard({ label, value, hint, icon, tone = "navy", href }: { label: string; value: ReactNode; hint?: ReactNode; icon?: ReactNode; tone?: "navy" | "blue" | "success" | "warning" | "danger"; href?: string }) {
  const iconTone = { navy: "bg-[#142b45]/8 text-[#142b45]", blue: "bg-blue-50 text-blue-600", success: "bg-emerald-50 text-emerald-600", warning: "bg-amber-50 text-amber-600", danger: "bg-red-50 text-red-600" }[tone];
  const body = (
    <Card className={cn("h-full gap-0 py-4 shadow-xs transition", href && "hover:border-primary/40 hover:shadow-sm")}>
      <CardContent className="flex items-start justify-between gap-3 px-4">
        <div className="min-w-0">
          <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">{label}</p>
          <p className="tabular mt-1.5 text-2xl font-semibold text-foreground">{value}</p>
          {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
        </div>
        {icon && <div className={cn("flex size-9 shrink-0 items-center justify-center rounded-lg [&_svg]:size-4.5", iconTone)}>{icon}</div>}
      </CardContent>
    </Card>
  );
  return href ? <Link href={href}>{body}</Link> : body;
}

export function Section({ title, description, actions, children, className, contentClassName }: { title?: ReactNode; description?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; contentClassName?: string }) {
  return (
    <Card className={cn("gap-0 py-0 shadow-xs print-card", className)}>
      {(title || actions) && (
        <CardHeader className="flex flex-row items-center justify-between gap-3 border-b px-5 py-3.5 [.border-b]:pb-3.5">
          <div className="min-w-0">
            {title && <CardTitle className="text-[0.95rem] font-semibold">{title}</CardTitle>}
            {description && <CardDescription className="mt-0.5">{description}</CardDescription>}
          </div>
          {actions && <div className="no-print flex shrink-0 items-center gap-2">{actions}</div>}
        </CardHeader>
      )}
      <CardContent className={cn("px-5 py-4", contentClassName)}>{children}</CardContent>
    </Card>
  );
}

export function EmptyState({ title, description, action, icon }: { title: string; description?: string; action?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-10 text-center">
      <div className="mb-3 flex size-10 items-center justify-center rounded-full bg-muted text-muted-foreground">{icon ?? <Inbox className="size-5" />}</div>
      <p className="text-sm font-medium">{title}</p>
      {description && <p className="mt-1 max-w-sm text-sm text-muted-foreground">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function DescriptionList({ items, columns = 2 }: { items: { label: string; value: ReactNode }[]; columns?: 1 | 2 | 3 }) {
  return (
    <dl className={cn("grid gap-x-6 gap-y-4", columns === 2 && "sm:grid-cols-2", columns === 3 && "sm:grid-cols-2 lg:grid-cols-3")}>
      {items.map((i) => (
        <div key={i.label} className="min-w-0">
          <dt className="text-xs font-medium text-muted-foreground">{i.label}</dt>
          <dd className="mt-0.5 text-sm break-words text-foreground">{i.value ?? "—"}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Link-based pagination that preserves the current query string. */
export function Pager({ page, pageSize, total, basePath, query }: { page: number; pageSize: number; total: number; basePath: string; query: Record<string, string | undefined> }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const href = (p: number) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(query)) if (v && k !== "page") q.set(k, v);
    if (p > 1) q.set("page", String(p));
    const s = q.toString();
    return s ? `${basePath}?${s}` : basePath;
  };
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  return (
    <div className="no-print flex items-center justify-between gap-3 border-t px-5 py-3 text-sm text-muted-foreground">
      <span className="tabular">
        {from}–{to} of {total}
      </span>
      <div className="flex items-center gap-1">
        <PagerLink href={href(page - 1)} disabled={page <= 1} label="Previous page">
          <ChevronLeft className="size-4" />
        </PagerLink>
        <span className="tabular px-2">
          Page {page} of {pages}
        </span>
        <PagerLink href={href(page + 1)} disabled={page >= pages} label="Next page">
          <ChevronRight className="size-4" />
        </PagerLink>
      </div>
    </div>
  );
}
function PagerLink({ href, disabled, label, children }: { href: string; disabled: boolean; label: string; children: ReactNode }) {
  const cls = "inline-flex size-8 items-center justify-center rounded-lg border bg-background";
  return disabled ? (
    <span aria-disabled className={cn(cls, "opacity-40")} aria-label={label}>
      {children}
    </span>
  ) : (
    <Link href={href} className={cn(cls, "hover:bg-muted")} aria-label={label}>
      {children}
    </Link>
  );
}

/** GET filter bar — works without JavaScript; filters live in the URL (no sensitive values). */
export function FilterBar({ children, action, resetHref }: { children: ReactNode; action: string; resetHref?: string }) {
  return (
    <form method="get" action={action} className="no-print flex flex-wrap items-end gap-2 border-b px-5 py-3">
      {children}
      <button type="submit" className="h-8 rounded-lg bg-primary px-3 text-sm font-medium text-primary-foreground hover:bg-primary/85">
        Apply
      </button>
      {resetHref && (
        <Link href={resetHref} className="h-8 rounded-lg px-3 text-sm leading-8 text-muted-foreground hover:bg-muted hover:text-foreground">
          Reset
        </Link>
      )}
    </form>
  );
}

export function FilterField({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
      {label}
      {children}
    </label>
  );
}

const control = "h-8 rounded-lg border border-input bg-background px-2.5 text-sm text-foreground outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/40";
export function NativeSelect({ name, defaultValue, options, placeholder = "All", className }: { name: string; defaultValue?: string; options: { value: string; label: string }[]; placeholder?: string | null; className?: string }) {
  return (
    <select name={name} defaultValue={defaultValue ?? ""} className={cn(control, "min-w-36 pr-7", className)}>
      {placeholder !== null && <option value="">{placeholder}</option>}
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}
export function NativeInput(props: React.ComponentProps<"input">) {
  return <input {...props} className={cn(control, props.className)} />;
}

export function Money({ value, className }: { value: string; className?: string }) {
  return <span className={cn("tabular whitespace-nowrap", className)}>{value}</span>;
}

export { Badge };
