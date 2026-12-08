import { CalendarCheck2, ShieldCheck, Users, Wallet } from "lucide-react";

export default function AuthLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="grid min-h-screen lg:grid-cols-[1.05fr_1fr]">
      <aside className="relative hidden overflow-hidden bg-[#142b45] text-white lg:flex lg:flex-col lg:justify-between lg:p-12">
        <div className="pointer-events-none absolute -top-40 -right-40 size-[32rem] rounded-full bg-[#2563eb]/25 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-48 -left-24 size-[28rem] rounded-full bg-[#25496d]/60 blur-3xl" />
        <div className="relative flex items-center gap-3">
          <div className="flex size-11 items-center justify-center rounded-xl bg-gradient-to-br from-[#2563eb] to-[#25496d] font-bold shadow-lg">TTR</div>
          <div>
            <p className="text-lg font-semibold">TTR PeopleHub</p>
            <p className="text-sm text-[#9fb3cb]">TTraders Resources</p>
          </div>
        </div>
        <div className="relative max-w-md">
          <h2 className="text-3xl leading-tight font-semibold">Empowering People.<br />Simplifying Work.</h2>
          <p className="mt-4 text-[#b8c7d9]">One secure place for attendance, leave, payroll, recruitment, performance and training — built for Malaysian employment practice.</p>
          <ul className="mt-8 grid grid-cols-2 gap-4 text-sm text-[#c9d6e6]">
            <li className="flex items-center gap-2"><CalendarCheck2 className="size-4 text-[#7fb0ff]" /> Leave & attendance</li>
            <li className="flex items-center gap-2"><Wallet className="size-4 text-[#7fb0ff]" /> EPF · SOCSO · EIS · PCB</li>
            <li className="flex items-center gap-2"><Users className="size-4 text-[#7fb0ff]" /> Hiring to offboarding</li>
            <li className="flex items-center gap-2"><ShieldCheck className="size-4 text-[#7fb0ff]" /> PDPA-minded security</li>
          </ul>
        </div>
        <p className="relative text-xs text-[#7f97b3]">© {new Date().getFullYear()} TTraders Resources. For authorised personnel only.</p>
      </aside>
      <main className="flex items-center justify-center bg-background px-6 py-12">
        <div className="w-full max-w-sm">{children}</div>
      </main>
    </div>
  );
}
