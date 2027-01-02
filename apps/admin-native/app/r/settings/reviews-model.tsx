import { useState } from 'react';
import { Badge, Button, Card, Field, Screen, Txt } from '@/components/ui';
import { Segments } from '@/components/menu/parts';
import { useSave } from '@/components/settings/form';
import { STATUS, useReviewConfig } from '@/components/settings/reviews';
import { api } from '@/lib/api';
import { useSecret } from '@/lib/app-lock';
import { space } from '@/lib/theme';

const PROVIDERS = [{ id: 'anthropic', label: 'Anthropic' }, { id: 'openai', label: 'OpenAI' }, { id: 'nvidia', label: 'NVIDIA' }];

export default function ReplyModel() {
  const load = useReviewConfig();
  const now = load.data?.llm;
  const [typed, setTyped] = useState<{ provider?: string; model?: string }>({});
  const [apiKey, setKey] = useState('');
  const { busy, save } = useSave(!!apiKey);
  useSecret('reply-model');
  const provider = typed.provider ?? now?.summary?.provider ?? 'nvidia';
  const model = typed.model ?? now?.summary?.model ?? '';
  const go = async () => {
    // Sent once and then forgotten on this phone, whatever the answer is.
    const key = apiKey.trim();
    setKey('');
    await save(() => api('/api/admin/integrations/LLM_REVIEWS', { method: 'PUT', json: { config: { provider, apiKey: key, model: model.trim() } } }), 'The key works and is saved');
  };
  return (
    <Screen title="AI that writes the replies" back load={load} footer={<Button title="Test and save" busy={busy} disabled={!apiKey.trim() || !model.trim()} onPress={() => void go()} />}>
      {now && (
        <Card style={{ gap: space.lg }}>
          <Badge {...STATUS[now.status]} />
          {now.summary?.apiKey ? <Txt v="small" color="muted" translate="no">{`${now.summary.provider} · ${now.summary.apiKey} · ${now.summary.model}`}</Txt> : null}
          <Segments label="Company" value={provider} options={PROVIDERS} onChange={(p) => setTyped({ ...typed, provider: p })} />
          <Field label="Model" value={model} maxLength={120} autoCapitalize="none" autoCorrect={false} onChangeText={(m) => setTyped({ ...typed, model: m })} />
          <Field label={now.status === 'CONNECTED' ? 'New API key' : 'API key'} hint="It is tested first. After saving nobody can read it here again." value={apiKey} secureTextEntry autoCapitalize="none" autoCorrect={false} autoComplete="off" onChangeText={setKey} />
        </Card>
      )}
    </Screen>
  );
}
