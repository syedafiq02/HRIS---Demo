"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Eye, EyeOff, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { loginAction } from "../actions";

const DEMO = [
  { role: "Super Admin", email: "admin@ttraders.example" },
  { role: "HR Admin", email: "hr.admin@ttraders.example" },
  { role: "HR Executive", email: "hr.exec@ttraders.example" },
  { role: "Department Manager (Production)", email: "manager@ttraders.example" },
  { role: "Employee (Machine Operator)", email: "employee@ttraders.example" },
];

export function LoginForm({ next, showDemo }: { next?: string; showDemo: boolean }) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    start(async () => {
      const res = await loginAction({ email, password, next });
      if (res.ok) {
        router.replace(res.data.redirectTo);
        router.refresh();
      } else {
        setError(res.error);
        setPassword("");
      }
    });
  };

  return (
    <div className="space-y-6">
      <form onSubmit={submit} className="space-y-4" noValidate>
        {error && (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        <div className="space-y-1.5">
          <Label htmlFor="email">Work email</Label>
          <Input id="email" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@ttraders.example" className="h-10" />
        </div>
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <Label htmlFor="password">Password</Label>
            <Link href="/forgot-password" className="text-sm text-primary hover:underline">
              Forgot password?
            </Link>
          </div>
          <div className="relative">
            <Input id="password" type={show ? "text" : "password"} autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} className="h-10 pr-10" />
            <button type="button" onClick={() => setShow((s) => !s)} className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-muted-foreground hover:text-foreground" aria-label={show ? "Hide password" : "Show password"}>
              {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
            </button>
          </div>
        </div>
        <Button type="submit" className="h-10 w-full" disabled={pending || !email || !password}>
          {pending && <Loader2 className="animate-spin" />} Sign in
        </Button>
      </form>

      {showDemo && (
        <div className="rounded-xl border border-dashed border-amber-300 bg-amber-50/70 p-4">
          <p className="text-xs font-semibold tracking-wide text-amber-800 uppercase">Demo accounts · development only</p>
          <p className="mt-1 text-xs text-amber-800/80">
            Password for all: <code className="rounded bg-white px-1 py-0.5 font-mono">PeopleHub@2026</code>. Disabled automatically in production.
          </p>
          <ul className="mt-3 space-y-1">
            {DEMO.map((d) => (
              <li key={d.email}>
                <button type="button" className="flex w-full items-center justify-between rounded-md px-2 py-1 text-left text-sm hover:bg-white" onClick={() => { setEmail(d.email); setPassword("PeopleHub@2026"); }}>
                  <span className="font-medium text-[#172b43]">{d.role}</span>
                  <span className="truncate pl-3 text-xs text-muted-foreground">{d.email}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
