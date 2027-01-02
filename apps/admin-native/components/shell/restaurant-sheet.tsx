import { useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { Row, Sheet, useFeedback } from '@/components/ui';
import { ApiError } from '@/lib/api';
import { useSession } from '@/lib/session';
import { useTheme } from '@/lib/theme';

export function RestaurantSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { c } = useTheme();
  const { me, setActiveRestaurant } = useSession();
  const { toast } = useFeedback();
  const [busy, setBusy] = useState(false);
  const change = async (id: string) => {
    if (busy) return;
    if (id === me?.activeRestaurantId) return onClose();
    setBusy(true);
    try { await setActiveRestaurant(id); onClose(); } catch (e) { onClose(); toast(e instanceof ApiError ? e.message : 'Flavrly could not do this. Try again.', 'danger'); } finally { setBusy(false); }
  };
  return (
    <Sheet open={open} onClose={onClose} title="Choose a restaurant" busy={busy}>
      {me?.restaurants.map((r) => (
        <Row key={r.id} icon="storefront" raw title={r.name} sub={r.branches.map((b) => b.name).join(', ')} onPress={() => void change(r.id)}
          right={r.id === me.activeRestaurantId ? <Ionicons name="checkmark-circle" size={22} color={c.primary} accessibilityLabel="Selected" /> : undefined} />
      ))}
    </Sheet>
  );
}
