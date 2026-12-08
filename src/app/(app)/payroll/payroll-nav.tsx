import Link from "next/link";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";

const ITEMS = [
  { value: "periods", href: "/payroll", label: "Periods & runs" },
  { value: "ytd", href: "/payroll/ytd", label: "YTD opening balances" },
  { value: "components", href: "/payroll/components", label: "Salary components" },
  { value: "statutory", href: "/payroll/statutory", label: "Statutory rules" },
];

export function PayrollNav({ active }: { active: string }) {
  return (
    <Tabs value={active} className="mb-4">
      <TabsList>
        {ITEMS.map((i) => (
          <TabsTrigger key={i.value} value={i.value} asChild>
            <Link href={i.href}>{i.label}</Link>
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  );
}
