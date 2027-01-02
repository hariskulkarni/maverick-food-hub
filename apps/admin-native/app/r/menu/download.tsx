import { useState } from 'react';
import { Button, Card, Screen, Txt } from '@/components/ui';
import { useFiles } from '@/components/menu/files';
import { Ticks } from '@/components/menu/parts';
import { useMenu } from '@/lib/menu';

export default function Download() {
  const { load, menu } = useMenu();
  const files = useFiles();
  const categories = menu?.categories ?? [];
  const [picked, setPicked] = useState<string[] | null>(null);
  const chosen = picked ?? categories.map((c) => c.id);
  const url = `/api/admin/menu/export?branchId=${menu?.branchId}${chosen.length < categories.length ? `&categories=${chosen.join(',')}` : ''}`;
  const off = !menu?.branchId || (categories.length > 0 && chosen.length === 0) || !!files.busy;
  return (
    <Screen title="Download the menu" back load={load}
      footer={
        <>
          <Button icon="download-outline" title="Download with dishes" busy={files.busy === 'menu.xlsx'} disabled={off} onPress={() => void files.get(url, 'menu.xlsx')} />
          <Button kind="outline" title="Download empty, to fill in" busy={files.busy === 'menu-empty.xlsx'} disabled={off} onPress={() => void files.get(`${url}&blank=1`, 'menu-empty.xlsx')} />
        </>
      }>
      <Txt color="muted">An Excel file with your categories, dishes, sizes and add-ons. Edit it and upload it again to change many dishes at once.</Txt>
      {categories.length > 0 && <Card><Ticks label="Categories" options={categories} value={chosen} onChange={setPicked} /></Card>}
      {files.sheet}
    </Screen>
  );
}
