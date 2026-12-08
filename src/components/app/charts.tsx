"use client";

import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

/** Chart roles — categorical slots in fixed order (validated palette), status colours reserved for states. */
const SERIES = ["#257de0", "#f47230", "#00b894"];
const STATUS = { present: "#16a34a", late: "#d97706", absent: "#dc2626", leave: "#64748b" };
const AXIS = { stroke: "#94a3b8", fontSize: 12, tickLine: false, axisLine: false } as const;
const GRID = <CartesianGrid vertical={false} stroke="#e2e8f0" strokeDasharray="0" />;

const money = (v: number) => (Math.abs(v) >= 1000 ? `RM ${(v / 1000).toFixed(0)}k` : `RM ${v.toFixed(0)}`);
const moneyFull = (v: number) => new Intl.NumberFormat("en-MY", { style: "currency", currency: "MYR" }).format(v);

function TooltipBox({ active, payload, label, format }: { active?: boolean; payload?: { name: string; value: number; color: string }[]; label?: string; format?: (v: number) => string }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg border bg-white px-3 py-2 text-xs shadow-md">
      <p className="mb-1 font-medium text-[#172b43]">{label}</p>
      {payload.map((p) => (
        <p key={p.name} className="flex items-center gap-2 text-[#172b43]">
          <span className="inline-block size-2 rounded-full" style={{ background: p.color }} />
          <span className="text-[#64748b]">{p.name}</span>
          <span className="ml-auto pl-3 font-medium tabular-nums">{format ? format(p.value) : p.value}</span>
        </p>
      ))}
    </div>
  );
}

export function HeadcountChart({ data }: { data: { name: string; count: number }[] }) {
  return (
    <ResponsiveContainer width="100%" height={260}>
      <BarChart data={data} layout="vertical" margin={{ left: 8, right: 24, top: 4, bottom: 4 }} barCategoryGap={8}>
        <CartesianGrid horizontal={false} stroke="#e2e8f0" />
        <XAxis type="number" allowDecimals={false} {...AXIS} />
        <YAxis type="category" dataKey="name" width={150} {...AXIS} tick={{ fill: "#475569", fontSize: 12 }} />
        <Tooltip cursor={{ fill: "#f1f5f9" }} content={<TooltipBox />} />
        <Bar dataKey="count" name="Employees" fill={SERIES[0]} radius={[0, 4, 4, 0]} maxBarSize={22} label={{ position: "right", fill: "#475569", fontSize: 12 }} />
      </BarChart>
    </ResponsiveContainer>
  );
}

export function PayrollTrendChart({ data }: { data: { period: string; gross: number; net: number }[] }) {
  return (
    <ResponsiveContainer width="100%" height={260}>
      <LineChart data={data} margin={{ left: 0, right: 16, top: 8, bottom: 0 }}>
        {GRID}
        <XAxis dataKey="period" {...AXIS} />
        <YAxis tickFormatter={money} width={64} {...AXIS} />
        <Tooltip content={<TooltipBox format={moneyFull} />} />
        <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12, color: "#475569" }} />
        <Line type="monotone" dataKey="gross" name="Gross pay" stroke={SERIES[0]} strokeWidth={2} dot={{ r: 4, strokeWidth: 2, fill: "#fff" }} activeDot={{ r: 5 }} />
        <Line type="monotone" dataKey="net" name="Net pay" stroke={SERIES[1]} strokeWidth={2} dot={{ r: 4, strokeWidth: 2, fill: "#fff" }} activeDot={{ r: 5 }} />
      </LineChart>
    </ResponsiveContainer>
  );
}

export function AttendanceTrendChart({ data }: { data: { date: string; present: number; late: number; absent: number; leave: number }[] }) {
  return (
    <ResponsiveContainer width="100%" height={260}>
      <BarChart data={data} margin={{ left: 0, right: 8, top: 8, bottom: 0 }} barCategoryGap="25%">
        {GRID}
        <XAxis dataKey="date" {...AXIS} />
        <YAxis allowDecimals={false} width={32} {...AXIS} />
        <Tooltip cursor={{ fill: "#f1f5f9" }} content={<TooltipBox />} />
        <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12, color: "#475569" }} />
        {/* stroke = surface colour gives the 2px gap between stacked segments */}
        <Bar dataKey="present" name="On time" stackId="a" fill={STATUS.present} stroke="#fff" strokeWidth={1} />
        <Bar dataKey="late" name="Late" stackId="a" fill={STATUS.late} stroke="#fff" strokeWidth={1} />
        <Bar dataKey="leave" name="On leave" stackId="a" fill={STATUS.leave} stroke="#fff" strokeWidth={1} />
        <Bar dataKey="absent" name="Absent" stackId="a" fill={STATUS.absent} stroke="#fff" strokeWidth={1} radius={[4, 4, 0, 0]} />
      </BarChart>
    </ResponsiveContainer>
  );
}

export function LeaveByTypeChart({ data }: { data: { name: string; days: number }[] }) {
  return (
    <ResponsiveContainer width="100%" height={240}>
      <BarChart data={data} margin={{ left: 0, right: 8, top: 16, bottom: 0 }} barCategoryGap="30%">
        {GRID}
        <XAxis dataKey="name" {...AXIS} interval={0} tick={{ fill: "#475569", fontSize: 11 }} />
        <YAxis allowDecimals={false} width={32} {...AXIS} />
        <Tooltip cursor={{ fill: "#f1f5f9" }} content={<TooltipBox format={(v) => `${v} day(s)`} />} />
        <Bar dataKey="days" name="Days taken" fill={SERIES[0]} radius={[4, 4, 0, 0]} maxBarSize={36} label={{ position: "top", fill: "#475569", fontSize: 11 }} />
      </BarChart>
    </ResponsiveContainer>
  );
}
