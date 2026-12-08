"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "cn";
import {
  BarChart3, Banknote, Bell, Briefcase, Building2, CalendarCheck2, CalendarDays, Clock, GraduationCap, Inbox, KeyRound, LayoutDashboard, Megaphone, Receipt, ScrollText, Settings, ShieldCheck, Target, Timer, User, Users, Wallet,
} from "lucide-react";
import type { NavGroup, NavIcon } from "./nav";

const ICONS: Record<NavIcon, React.ComponentType<{ className?: string }>> = {
  dashboard: LayoutDashboard, clock: Clock, calendar: CalendarDays, wallet: Wallet, target: Target, graduation: GraduationCap, users: Users, inbox: Inbox, timer: Timer, briefcase: Briefcase,
  banknote: Banknote, chart: BarChart3, megaphone: Megaphone, shield: ShieldCheck, key: KeyRound, building: Building2, settings: Settings, scroll: ScrollText, user: User, bell: Bell, calendarCheck: CalendarCheck2, receipt: Receipt,
};

export function Brand({ compact }: { compact?: boolean }) {
  return (
    <div className="flex items-center gap-2.5">
      <div className="flex size-9 items-center justify-center rounded-lg bg-gradient-to-br from-[#2563eb] to-[#25496d] text-sm font-bold text-white shadow-sm">TTR</div>
      {!compact && (
        <div className="leading-tight">
          <p className="text-[0.95rem] font-semibold text-white">PeopleHub</p>
          <p className="text-[0.7rem] text-[#9fb3cb]">TTraders Resources</p>
        </div>
      )}
    </div>
  );
}

export function SidebarNav({ groups, badges, onNavigate }: { groups: NavGroup[]; badges?: Record<string, number>; onNavigate?: () => void }) {
  const pathname = usePathname();
  // Longest matching href wins so nested sections highlight correctly.
  const all = groups.flatMap((g) => g.items);
  const active = all
    .filter((i) => (i.exact ? pathname === i.href : pathname === i.href || pathname.startsWith(`${i.href}/`)))
    .sort((a, b) => b.href.length - a.href.length)[0]?.href;
  return (
    <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-4" aria-label="Main">
      {groups.map((g) => (
        <div key={g.label}>
          <p className="px-3 pb-1.5 text-[0.68rem] font-semibold tracking-wider text-[#7f97b3] uppercase">{g.label}</p>
          <ul className="space-y-0.5">
            {g.items.map((i) => {
              const Icon = ICONS[i.icon];
              const isActive = active === i.href;
              const count = badges?.[i.href];
              return (
                <li key={i.href}>
                  <Link
                    href={i.href}
                    onClick={onNavigate}
                    aria-current={isActive ? "page" : undefined}
                    className={cn(
                      "group flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                      isActive ? "bg-[#2563eb] text-white shadow-sm" : "text-[#c9d6e6] hover:bg-[#25496d] hover:text-white",
                    )}
                  >
                    <Icon className={cn("size-4 shrink-0", isActive ? "text-white" : "text-[#8fa6c1] group-hover:text-white")} />
                    <span className="truncate">{i.title}</span>
                    {!!count && <span className="ml-auto rounded-full bg-amber-500 px-1.5 text-[0.7rem] font-semibold text-white tabular">{count}</span>}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

export function Sidebar({ groups, badges }: { groups: NavGroup[]; badges?: Record<string, number> }) {
  return (
    <aside data-slot="sidebar" className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col bg-[#142b45] lg:flex">
      <div className="flex h-16 items-center border-b border-[#21405f] px-5">
        <Link href="/dashboard">
          <Brand />
        </Link>
      </div>
      <SidebarNav groups={groups} badges={badges} />
      <div className="border-t border-[#21405f] px-5 py-3 text-[0.7rem] text-[#7f97b3]">Empowering People. Simplifying Work.</div>
    </aside>
  );
}
