/** Connected services of the restaurant, as the website's settings show them (apps/web: app/admin/settings/integrations-section.tsx). Pure. */
export interface ServiceField { key: string; label: string; type: 'text' | 'password' | 'number' | 'email' | 'select'; placeholder?: string; required?: boolean; hint?: string; secret?: boolean; options?: { value: string; label: string; detail?: string }[] }
export interface Service {
  provider: string; title: string; vendor: string; description: string; docsUrl: string; fields: ServiceField[];
  status: 'CONNECTED' | 'DISCONNECTED' | 'FAILED'; /** Masked by the server. */ summary: Record<string, unknown> | null; lastTestedAt: string | null; lastError: string | null;
}
export const SERVICE_STATUS = { CONNECTED: { text: 'Connected', tone: 'success' }, DISCONNECTED: { text: 'Not set up', tone: 'neutral' }, FAILED: { text: 'Test failed', tone: 'danger' } } as const;
/** A choice starts with its first option, everything else empty. */
export const emptyValues = (fields: ServiceField[]): Record<string, string> => Object.fromEntries(fields.map((f) => [f.key, f.type === 'select' ? f.options?.[0]?.value ?? '' : '']));
export const missingFields = (fields: ServiceField[], values: Record<string, string>) => fields.filter((f) => f.required && !values[f.key]?.trim()).map((f) => f.label);

export type Channel = 'SMS' | 'WHATSAPP' | 'EMAIL' | 'PUSH';
export interface Message { id: string; channel: Channel; status: 'QUEUED' | 'SENT' | 'FAILED'; to: string; subject: string | null; body: string; template: string | null; error: string | null; sentAt: string | null; createdAt: string; user: { name: string | null } | null }
export const CHANNEL: Record<Channel, string> = { SMS: 'Text message', WHATSAPP: 'WhatsApp', EMAIL: 'Email', PUSH: 'App message' };
export const MESSAGE_STATUS = { SENT: { text: 'Sent', tone: 'success' }, FAILED: { text: 'Failed', tone: 'danger' }, QUEUED: { text: 'Waiting', tone: 'warning' } } as const;
