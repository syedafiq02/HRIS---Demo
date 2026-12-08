"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Fragment, useState, useTransition } from "react";
import { Bell, CheckCheck, ChevronRight, KeyRound, LogOut, Menu, UserRound } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { initials, relativeTime } from "@/lib/format";
import { logoutAction } from "@/app/(auth)/actions";
import { markAllReadAction, markReadAction } from "@/app/(app)/notifications/actions";
import { Brand, SidebarNav } from "./sidebar";
import { SEGMENT_LABELS, type NavGroup } from "./nav";

export type TopbarNotification = { id: string; title: string; body: string; link: string | null; createdAt: string; readAt: string | null };

const UUIDISH = /^[0-9a-f]{8}-[0-9a-f-]{27}$/i;

function Breadcrumbs() {
  const pathname = usePathname();
  const parts = pathname.split("/").filter(Boolean);
  if (parts.length <= 1) return null;
  return (
    <nav aria-label="Breadcrumb" className="hidden min-w-0 items-center gap-1 text-sm text-muted-foreground md:flex">
      {parts.map((p, i) => {
        const href = `/${parts.slice(0, i + 1).join("/")}`;
        const label = UUIDISH.test(p) ? "Details" : (SEGMENT_LABELS[p] ?? decodeURIComponent(p).replace(/-/g, " "));
        const last = i === parts.length - 1;
        return (
          <Fragment key={href}>
            {i > 0 && <ChevronRight className="size-3.5 shrink-0 opacity-60" />}
            {last ? (
              <span className="truncate font-medium text-foreground capitalize" aria-current="page">
                {label}
              </span>
            ) : (
              <Link href={href} className="truncate capitalize hover:text-foreground">
                {label}
              </Link>
            )}
          </Fragment>
        );
      })}
    </nav>
  );
}

function NotificationBell({ items, unread }: { items: TopbarNotification[]; unread: number }) {
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const router = useRouter();
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon" className="relative" aria-label={`Notifications${unread ? `, ${unread} unread` : ""}`}>
          <Bell className="size-5" />
          {unread > 0 && (
            <span className="absolute -top-0.5 -right-0.5 flex min-w-4.5 items-center justify-center rounded-full bg-red-600 px-1 text-[0.65rem] font-semibold text-white tabular">
              {unread > 99 ? "99+" : unread}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[22rem] p-0">
        <div className="flex items-center justify-between border-b px-4 py-2.5">
          <p className="text-sm font-semibold">Notifications</p>
          <Button variant="ghost" size="xs" disabled={!unread || pending} onClick={() => start(() => markAllReadAction())}>
            <CheckCheck /> Mark all read
          </Button>
        </div>
        <ul className="max-h-96 overflow-y-auto">
          {items.length === 0 && <li className="px-4 py-8 text-center text-sm text-muted-foreground">You&apos;re all caught up.</li>}
          {items.map((n) => (
            <li key={n.id}>
              <button
                type="button"
                className={cn("block w-full border-b px-4 py-3 text-left last:border-0 hover:bg-muted/60", !n.readAt && "bg-blue-50/60")}
                onClick={() =>
                  start(async () => {
                    if (!n.readAt) await markReadAction(n.id);
                    setOpen(false);
                    if (n.link?.startsWith("/")) router.push(n.link);
                  })
                }
              >
                <div className="flex items-start gap-2">
                  {!n.readAt && <span className="mt-1.5 size-2 shrink-0 rounded-full bg-blue-600" aria-label="Unread" />}
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-foreground">{n.title}</p>
                    <p className="line-clamp-2 text-xs text-muted-foreground">{n.body}</p>
                    <p className="mt-1 text-[0.7rem] text-muted-foreground">{relativeTime(n.createdAt)}</p>
                  </div>
                </div>
              </button>
            </li>
          ))}
        </ul>
        <div className="border-t px-4 py-2 text-center">
          <Link href="/notifications" className="text-sm font-medium text-primary hover:underline" onClick={() => setOpen(false)}>
            View all notifications
          </Link>
        </div>
      </PopoverContent>
    </Popover>
  );
}

export function Topbar({ user, groups, notifications, unread, badges }: { user: { name: string; email: string; roles: string[] }; groups: NavGroup[]; notifications: TopbarNotification[]; unread: number; badges?: Record<string, number> }) {
  const [menuOpen, setMenuOpen] = useState(false);
  return (
    <header data-slot="topbar" className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b bg-white/90 px-4 backdrop-blur sm:px-6">
      <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
        <SheetTrigger asChild>
          <Button variant="ghost" size="icon" className="lg:hidden" aria-label="Open navigation">
            <Menu className="size-5" />
          </Button>
        </SheetTrigger>
        <SheetContent side="left" className="w-72 border-0 bg-[#142b45] p-0 text-white">
          <SheetTitle className="sr-only">Navigation</SheetTitle>
          <div className="flex h-16 items-center border-b border-[#21405f] px-5">
            <Brand />
          </div>
          <SidebarNav groups={groups} badges={badges} onNavigate={() => setMenuOpen(false)} />
        </SheetContent>
      </Sheet>
      <div className="min-w-0 flex-1">
        <Breadcrumbs />
      </div>
      <NotificationBell items={notifications} unread={unread} />
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button type="button" className="flex items-center gap-2.5 rounded-lg px-1.5 py-1 hover:bg-muted" aria-label="Account menu">
            <span className="flex size-8 items-center justify-center rounded-full bg-[#25496d] text-xs font-semibold text-white">{initials(user.name)}</span>
            <span className="hidden text-left leading-tight sm:block">
              <span className="block max-w-40 truncate text-sm font-medium">{user.name}</span>
              <span className="block max-w-40 truncate text-xs text-muted-foreground">{user.roles.join(", ")}</span>
            </span>
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-60">
          <DropdownMenuLabel className="font-normal">
            <p className="truncate text-sm font-medium">{user.name}</p>
            <p className="truncate text-xs text-muted-foreground">{user.email}</p>
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuItem asChild>
            <Link href="/account">
              <UserRound /> My profile
            </Link>
          </DropdownMenuItem>
          <DropdownMenuItem asChild>
            <Link href="/account?tab=security">
              <KeyRound /> Password & sessions
            </Link>
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <form action={logoutAction}>
            <DropdownMenuItem asChild>
              <button type="submit" className="w-full">
                <LogOut /> Sign out
              </button>
            </DropdownMenuItem>
          </form>
        </DropdownMenuContent>
      </DropdownMenu>
    </header>
  );
}
