/**
 * MSG91 SMS adapter, on the v5 Flow API (one approved template per message).
 *
 * POST https://control.msg91.com/api/v5/flow, header `authkey`, body
 *   { template_id, short_url, recipients: [{ mobiles, VAR1, VAR2, … }] }
 * and { type: 'success', message: <request id> } when accepted. The sender id
 * and the DLT template id are stored on the MSG91 template, not sent here.
 *
 * Docs: https://docs.msg91.com/sms/send-sms.openapi.yml (checked 2026-12-28)
 *
 * No external SDK: uses global fetch.
 */

export interface Msg91Config {
  authKey: string;
  /** Only used by the balance check. */
  route?: string;
}

interface SendArgs {
  to: string;
  /** MSG91 template id of the approved message. */
  templateId: string;
  /** Values for ##VAR1##, ##VAR2##… keyed VAR1, VAR2… */
  vars: Record<string, string>;
}

export interface SendResult {
  ok: boolean;
  providerId?: string;
  error?: string;
}

/** MSG91 wants country code + number, digits only. */
function normalizeNumber(to: string): string {
  const digits = to.replace(/[^\d]/g, '');
  return digits.length === 10 ? `91${digits}` : digits;
}

export async function sendMsg91(cfg: Msg91Config, args: SendArgs): Promise<SendResult> {
  try {
    const res = await fetch('https://control.msg91.com/api/v5/flow', {
      method: 'POST',
      headers: { authkey: cfg.authKey, accept: 'application/json', 'content-type': 'application/json' },
      body: JSON.stringify({
        template_id: args.templateId,
        short_url: '0',
        recipients: [{ mobiles: normalizeNumber(args.to), ...args.vars }]
      })
    });
    const json = (await res.json().catch(() => ({}))) as { type?: string; message?: string };
    if (!res.ok || json.type !== 'success') {
      return { ok: false, error: `MSG91 HTTP ${res.status}: ${String(json.message ?? 'no message').slice(0, 200)}` };
    }
    return { ok: true, providerId: json.message };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

/** Account balance check — used by the integration test() path. */
export async function checkMsg91Balance(cfg: Msg91Config): Promise<SendResult & { balance?: string }> {
  try {
    const res = await fetch(
      `https://api.msg91.com/api/balance.php?authkey=${encodeURIComponent(cfg.authKey)}&type=${cfg.route || '4'}`,
      { method: 'GET' }
    );
    const text = (await res.text()).trim();
    if (!res.ok) return { ok: false, error: `MSG91 HTTP ${res.status}: ${text.slice(0, 200)}` };
    // Returns balance as a number string, or an error message
    if (/^\d+(\.\d+)?$/.test(text)) return { ok: true, balance: text };
    return { ok: false, error: text };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}
