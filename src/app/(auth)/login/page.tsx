import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getCurrentAuth } from "@/server/auth/current";
import { demoAccountsEnabled } from "@/lib/env";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  if (await getCurrentAuth()) redirect("/dashboard");
  const sp = await searchParams;
  const next = typeof sp.next === "string" ? sp.next : undefined;
  return (
    <>
      <div className="mb-8 lg:hidden">
        <p className="text-xl font-semibold text-[#142b45]">TTR PeopleHub</p>
        <p className="text-sm text-muted-foreground">Empowering People. Simplifying Work.</p>
      </div>
      <h1 className="text-2xl font-semibold tracking-tight">Welcome back</h1>
      <p className="mt-1 mb-6 text-sm text-muted-foreground">Sign in with your work email to continue.</p>
      <LoginForm next={next} showDemo={demoAccountsEnabled()} />
    </>
  );
}
