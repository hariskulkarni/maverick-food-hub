/** An Excel report as a download (lib/branded-xlsx.ts). */
import { XLSX_TYPE, reportXlsx, type Report } from '@/lib/branded-xlsx';

export async function xlsxResponse({ filename, ...report }: Report & { filename: string }): Promise<Response> {
  return new Response(await reportXlsx(report), {
    headers: {
      'Content-Type': XLSX_TYPE,
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Cache-Control': 'no-store'
    }
  });
}
