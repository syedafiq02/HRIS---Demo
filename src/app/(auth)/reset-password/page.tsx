"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { resetPasswordAction } from "../actions";

/** The token travels in the URL fragment (#token=…), which browsers never send to servers or proxies. */
export default function ResetPasswordPage() {
  const router = useRouter();
  const [token, setToken] = useState<string | null | undefined>(undefined);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    // The token travels in the URL fragment (never sent to the server or logs); read it after mount.
    const t = new URLSearchParams(window.location.hash.slice(1)).get("token");
    const id = setTimeout(() => {
      setToken(t);
      if (t) window.history.replaceState(null, "", window.location.pathname); // remove from history
    }, 0);
    return () => clearTimeout(id);
  }, []);

  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">Choose a new password</h1>
      <p className="mt-1 mb-6 text-sm text-muted-foreground">At least 10 characters, including upper- and lower-case letters and a digit.</p>
      {token === undefined ? null : token === null ? (
        <Alert variant="destructive">
          <AlertDescription>This reset link is invalid or incomplete. Request a new one.</AlertDescription>
        </Alert>
      ) : (
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            setError(null);
            start(async () => {
              const r = await resetPasswordAction({ token, password, confirm });
              if (r.ok) {
                toast.success(r.message ?? "Password reset");
                router.replace("/login");
              } else setError(r.error);
            });
          }}
        >
          {error && (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="pw">New password</Label>
            <Input id="pw" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} className="h-10" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="pw2">Confirm password</Label>
            <Input id="pw2" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} className="h-10" />
          </div>
          <Button className="h-10 w-full" disabled={pending || !password || !confirm}>
            Reset password
          </Button>
        </form>
      )}
      <p className="mt-6 text-center text-sm">
        <Link href="/forgot-password" className="text-primary hover:underline">Request a new link</Link>
      </p>
    </>
  );
}
