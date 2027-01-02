/** Conversations of the app. Pure, so it can be tested without a phone. */
export interface ChatMessage { id: string; mine: boolean; author: string | null; body: string; at: string; seen?: boolean }
export type ChatItem = { kind: 'day'; id: string; at: string } | ({ kind: 'message' } & ChatMessage);

const dayKey = (at: string) => new Date(at).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

/** Newest first, as an inverted list wants it, with a line for each new day above its first message. */
export function chatItems(messages: ChatMessage[]): ChatItem[] {
  const out: ChatItem[] = [];
  let last = '';
  for (const m of messages) {
    const key = dayKey(m.at);
    if (key !== last) out.push({ kind: 'day', id: `day-${key}`, at: m.at });
    last = key;
    out.push({ kind: 'message', ...m });
  }
  return out.reverse();
}

/** The address of a WhatsApp chat; Indian numbers are often saved without the country code. */
export function whatsapp(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  return `https://wa.me/${digits.length === 10 ? `91${digits}` : digits}`;
}

/** "PAYMENT_ISSUE" as "Payment issue". */
export const label = (code: string) => { if (code === 'KYC') return code; const s = code.toLowerCase().replace(/_/g, ' '); return s.charAt(0).toUpperCase() + s.slice(1); };
