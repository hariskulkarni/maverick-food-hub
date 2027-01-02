/** The text, pictures and contact of a brand, for a new one and for changes. */
import { MediaField } from '@/components/content/media-field';
import { Card, Field } from '@/components/ui';

export const EMPTY_BRAND = { name: '', slug: '', tagline: '', description: '', logoUrl: '', coverImageUrl: '', contactEmail: '', contactPhone: '' };
export type BrandText = typeof EMPTY_BRAND;
export function BrandForm({ value: b, onChange, onBusy }: { value: BrandText; onChange: (change: Partial<BrandText>) => void; onBusy: (busy: boolean) => void }) {
  return (
    <>
      <Card>
        <Field label="Name of the brand" value={b.name} maxLength={120} onChangeText={(name) => onChange({ name })} />
        <Field label="Short line under the name" value={b.tagline} maxLength={240} onChangeText={(tagline) => onChange({ tagline })} />
        <Field label="Description" value={b.description} multiline style={{ minHeight: 110, textAlignVertical: 'top' }} onChangeText={(description) => onChange({ description })} />
      </Card>
      <Card>
        <MediaField label="Logo" folder="restaurants" crop={[1, 1]} maxWidth={800} value={b.logoUrl} onChange={(logoUrl) => onChange({ logoUrl })} onBusy={onBusy} />
        <MediaField label="Cover photo" hint="Wide, for example 1600 x 800." folder="restaurants" value={b.coverImageUrl} onChange={(coverImageUrl) => onChange({ coverImageUrl })} onBusy={onBusy} />
      </Card>
      <Card>
        <Field label="Contact email" value={b.contactEmail} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} onChangeText={(contactEmail) => onChange({ contactEmail })} />
        <Field label="Contact phone" value={b.contactPhone} keyboardType="phone-pad" maxLength={20} onChangeText={(contactPhone) => onChange({ contactPhone })} />
      </Card>
    </>
  );
}
