'use client';
import { LineChart, Line, BarChart, Bar, PieChart, Pie, Cell, ResponsiveContainer, XAxis, YAxis, Tooltip, CartesianGrid, Legend } from 'recharts';
import { money } from '@/lib/utils';

const COLORS = ['--primary', '--berry', '--pop', '--success', '--warning', '--muted-foreground'].map((v) => `hsl(var(${v}))`);

export function AnalyticsCharts({ kind, data }: { kind: 'gmv'|'peaks'|'paymix'|'dist'; data: any[] }) {
  if (kind === 'gmv')
    return (
      <ResponsiveContainer width="100%" height={260}>
        <LineChart data={data} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
          <XAxis dataKey="day" tickFormatter={(d) => d.slice(5)} fontSize={11} />
          <YAxis fontSize={11} />
          <Tooltip />
          <Line type="monotone" dataKey="gmv" stroke={COLORS[0]} strokeWidth={2.5} dot={{ r: 3 }} />
        </LineChart>
      </ResponsiveContainer>
    );
  if (kind === 'peaks')
    return (
      <ResponsiveContainer width="100%" height={200}>
        <BarChart data={data}>
          <XAxis dataKey="hour" fontSize={11} />
          <YAxis fontSize={11} />
          <Tooltip />
          <Bar dataKey="count" fill={COLORS[1]} radius={[4,4,0,0]} />
        </BarChart>
      </ResponsiveContainer>
    );
  if (kind === 'paymix')
    return (
      <ResponsiveContainer width="100%" height={200}>
        <PieChart>
          <Pie data={data} dataKey="gmv" nameKey="method" cx="50%" cy="50%" outerRadius={70} innerRadius={36}>
            {data.map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}
          </Pie>
          <Tooltip formatter={(v) => money(Number(v))} />
          <Legend wrapperStyle={{ fontSize: 11 }} formatter={(name, e) => `${name} ${money(Number((e.payload as { value?: number })?.value ?? 0))}`} />
        </PieChart>
      </ResponsiveContainer>
    );
  if (kind === 'dist')
    return (
      <ResponsiveContainer width="100%" height={200}>
        <BarChart data={data} layout="vertical" margin={{ left: 40 }}>
          <XAxis type="number" hide />
          <YAxis dataKey="label" type="category" fontSize={11} width={100} />
          <Tooltip />
          <Bar dataKey="count" fill={COLORS[0]} radius={[0,6,6,0]} />
        </BarChart>
      </ResponsiveContainer>
    );
  return null;
}
