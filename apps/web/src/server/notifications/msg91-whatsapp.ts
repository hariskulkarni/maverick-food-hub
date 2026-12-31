/**
 * MSG91 WhatsApp adapter: sends one approved template from the number connected in MSG91.
 *
 * Request: https://docs.msg91.com/whatsapp/template-bulk ; the URL button part ("button_1") is in the document that
 * page links to, "WhatsApp API Payload" (both checked 2026-12-31). Its sample leaves `namespace` null, so it is not sent.
 * `status: success` means MSG91 took the request. Delivery is only in its own logs.
 *
 * Errors never contain the number, the link's secret or the key: MSG91 may repeat them, so they are cut out.
 */
import type { SendResult } from './msg91';
import type { WhatsAppTemplate } from './meta-whatsapp';

const digits = (s: string) => s.replace(/\D/g, '');

export async function sendMsg91WhatsApp(cfg: { authKey: string; number: string }, to: string, t: WhatsAppTemplate): Promise<SendResult> {
  const text = (value: string) => ({ type: 'text', value });
  try {
    const res = await fetch('https://control.msg91.com/api/v5/whatsapp/whatsapp-outbound-message/bulk/', {
      method: 'POST',
      headers: { authkey: cfg.authKey, accept: 'application/json', 'content-type': 'application/json' },
      signal: AbortSignal.timeout(10_000), // staff wait for this answer
      body: JSON.stringify({
        integrated_number: digits(cfg.number),
        content_type: 'template',
        payload: {
          messaging_product: 'whatsapp',
          type: 'template',
          template: {
            name: t.name,
            language: { code: 'en', policy: 'deterministic' },
            to_and_components: [{
              to: [digits(to)],
              components: {
                ...Object.fromEntries(t.params.map((p, i) => [`body_${i + 1}`, text(p)])),
                ...(t.buttonSuffix ? { button_1: { subtype: 'url', ...text(t.buttonSuffix) } } : {}),
              },
            }],
          },
        },
      }),
    });
    const json = (await res.json().catch(() => ({}))) as { status?: string; hasError?: boolean; errors?: unknown; request_id?: string };
    if (res.ok && json.status === 'success' && !json.hasError) return { ok: true, providerId: json.request_id };
    let why = JSON.stringify(json.errors ?? 'no reason given');
    for (const secret of [digits(to), digits(to).slice(-10), t.buttonSuffix, cfg.authKey]) if (secret) why = why.replaceAll(secret, '[hidden]');
    return { ok: false, error: `MSG91 WhatsApp HTTP ${res.status}: ${why.slice(0, 200)}` };
  } catch (e) {
    return { ok: false, error: `MSG91 WhatsApp unreachable: ${(e as Error).name}` };
  }
}
