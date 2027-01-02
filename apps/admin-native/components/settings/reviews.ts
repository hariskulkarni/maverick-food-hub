/** What the review settings screens read. */
import { useOwn } from '@/lib/settings';

interface Part { status: 'CONNECTED' | 'FAILED' | 'DISCONNECTED'; summary?: { locations?: { id: string; title: string }[]; locationId?: string | null; provider?: string; apiKey?: string; model?: string } | null }
export interface ReviewConfig {
  autoPublishReviews: boolean; google: Part; googleConfigured?: boolean; places?: { configured: boolean; connected: boolean; name: string | null }; llm: Part;
  autoReply: { enabled: boolean; autoPostMinRating: number; draftMaxRating: number; tonePrompt: string | null };
}
export interface Responses {
  skipKeywords: string[]; brandVoiceSummary: string | null; alertEnabled: boolean; alertMaxRating: number; alertSms: boolean; alertWhatsapp: boolean; slaHours: number;
  escalationEmail: string | null; escalationPhone: string | null; digestEnabled: boolean; digestSms: boolean; digestWhatsapp: boolean; digestLastSentAt: string | null;
}
export type Channel = 'SMS' | 'WHATSAPP' | 'EMAIL';
export interface Requests {
  config: {
    enabled: boolean; channels: Channel[]; delayMinutes: number; quietStartHour: number | null; quietEndHour: number | null; reminderEnabled: boolean; reminderAfterHours: number;
    frequencyCapDays: number; lowRatingThreshold: number; googleReviewUrlOverride: string | null; whatsappTemplateName: string | null; whatsappTemplateLang: string | null;
  };
  googleLink: { url: string | null; source: 'override' | 'gbp' | 'places' | null };
  sources: { gbpConnected: boolean };
  whatsapp: { credentialsConfigured: boolean };
  funnel: { sent: number; clicked: number; feedback: number; googleClicks: number; optOuts: number; qrScans: number };
}
export const useReviewConfig = () => useOwn<ReviewConfig>('/api/admin/reviews/config');
export const useResponses = () => useOwn<Responses>('/api/admin/reviews/response-settings');
export const useRequests = () => useOwn<Requests>('/api/admin/reviews/acquisition');
export const STATUS = { CONNECTED: { text: 'Connected', tone: 'success' }, FAILED: { text: 'Failed', tone: 'danger' }, DISCONNECTED: { text: 'Not connected', tone: 'neutral' } } as const;
export const stars = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => ({ id: from + i, label: `${from + i} ★` }));
