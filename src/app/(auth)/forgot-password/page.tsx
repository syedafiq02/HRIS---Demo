"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { forgotPasswordAction } from "../actions";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [done, setDone] = useState<{ message: string; devLink: string | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">Reset your password</h1>
      <p className="mt-1 mb-6 text-sm text-muted-foreground">Enter your work email and we&apos;ll send instructions to reset your password.</p>
      {done ? (
        <div className="space-y-4">
          <Alert>
            <AlertDescription>{done.message}</AlertDescription>
          </Alert>
          {done.devLink && (
            <div className="rounded-lg border border-dashed border-amber-300 bg-amber-50 p-3 text-sm">
              <p className="font-medium text-amber-900">Development mode — no email channel configured</p>
              <Link href={done.devLink} className="mt-1 inline-block text-primary underline">Open reset link</Link>
            </div>
          )}
          <p className="text-sm text-muted-foreground">No email? Your HR administrator can also issue a temporary password.</p>
        </div>
      ) : (
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            setError(null);
            start(async () => {
              const r = await forgotPasswordAction({ email });
              if (r.ok) setDone({ message: r.message ?? "Check your email.", devLink: r.data.devLink });
              else setError(r.error);
            });
          }}
        >
          {error && (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="email">Work email</Label>
            <Input id="email" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} className="h-10" />
          </div>
          <Button className="h-10 w-full" disabled={pending || !email}>
            Send reset instructions
          </Button>
        </form>
      )}
      <p className="mt-6 text-center text-sm">
        <Link href="/login" className="text-primary hover:underline">Back to sign in</Link>
      </p>
    </>
  );
}
