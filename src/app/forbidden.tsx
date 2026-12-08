import Link from "next/link";
import { ShieldX } from "lucide-react";

export default function Forbidden() {
  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center px-6 text-center">
      <div className="mb-4 flex size-12 items-center justify-center rounded-full bg-red-50 text-red-600"><ShieldX className="size-6" /></div>
      <h1 className="text-xl font-semibold">You don&apos;t have access to this page</h1>
      <p className="mt-2 max-w-md text-sm text-muted-foreground">Your role does not include the permission required here. If you believe this is a mistake, contact your system administrator.</p>
      <Link href="/dashboard" className="mt-6 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground">Back to dashboard</Link>
    </div>
  );
}
