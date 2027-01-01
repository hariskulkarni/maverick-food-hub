'use client';
/** CSV and Excel of the table on screen. Excel carries the Flavrly head; CSV stays plain so other programs can read it. */
import { Download } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { istDayKey } from '@/lib/ist';
import { csvLine } from '@/server/reports/csv';

function save(blob: Blob, filename: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export function ExportButtons({ name, title, table }: {
  /** Part of the file name: flavrly-<name>-<day>. */
  name: string;
  title: string;
  table: () => { headers: string[]; rows: unknown[][] };
}) {
  const filename = `flavrly-${name}-${istDayKey()}`;
  function csv() {
    const { headers, rows } = table();
    save(new Blob([[headers, ...rows].map(csvLine).join('\n')], { type: 'text/csv' }), `${filename}.csv`);
  }
  async function excel() {
    try {
      const { XLSX_TYPE, reportXlsx } = await import('@/lib/branded-xlsx');
      save(new Blob([await reportXlsx({ title, ...table() })], { type: XLSX_TYPE }), `${filename}.xlsx`);
    } catch {
      toast.error('Could not make the Excel file. Check your internet connection and try again.');
    }
  }
  return (
    <>
      <Button type="button" variant="outline" size="sm" onClick={csv}><Download className="size-4" /> CSV</Button>
      <Button type="button" variant="outline" size="sm" onClick={excel}><Download className="size-4" /> Excel</Button>
    </>
  );
}
