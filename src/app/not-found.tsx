import Link from "next/link";
import { FileQuestion } from "lucide-react";

export default function NotFound() {
  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center px-6 text-center">
      <div className="mb-4 flex size-12 items-center justify-center rounded-full bg-muted text-muted-foreground"><FileQuestion className="size-6" /></div>
      <h1 className="text-xl font-semibold">Page not found</h1>
      <p className="mt-2 max-w-md text-sm text-muted-foreground">The page or record you are looking for does not exist, or you may not have access to it.</p>
      <Link href="/dashboard" className="mt-6 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground">Back to dashboard</Link>
    </div>
  );
}
