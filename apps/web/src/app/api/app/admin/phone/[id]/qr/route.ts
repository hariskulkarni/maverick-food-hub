/** GET /api/app/admin/phone/[id]/qr: the payment link of an unpaid phone order as the squares of a QR code. For whoever may take phone orders. */
import type { NextRequest } from 'next/server';
import QRCode from 'qrcode';
import { staffRoute } from '@/server/phone-order-http';
import { phoneOrderDetail } from '@/server/phone-orders';

export const dynamic = 'force-dynamic';

export const GET = (req: NextRequest, { params }: { params: Promise<{ id: string }> }) =>
  staffRoute(req, 'read', 120, async (staff) => {
    const { link } = (await phoneOrderDetail(staff, (await params).id)).phoneOrder;
    if (!link) return Response.json({ error: 'This order is paid. It has no payment link any more.' }, { status: 409 });
    const { size, data } = QRCode.create(link).modules;
    return { rows: Array.from({ length: size }, (_, y) => Array.from(data.slice(y * size, (y + 1) * size), (b) => (b ? '1' : '0')).join('')) };
  });
