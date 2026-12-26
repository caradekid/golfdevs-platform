'use client';

import { useState, useTransition } from 'react';
import { Button } from '@/components/ui/button';
import { useT } from '@/lib/i18n/client';
import { changePicture } from './photo-actions';

/** Any picture from the phone, made small in the browser before sending it. */
async function shrink(file: File, kind: 'photo' | 'logo') {
  const image = await createImageBitmap(file);
  const scale = Math.min(1, (kind === 'logo' ? 400 : 1600) / Math.max(image.width, image.height));
  const width = Math.round(image.width * scale);
  const height = Math.round(image.height * scale);
  const canvas = document.createElement('canvas');
  // A logo goes whole, centred on a white square, so the circle does not cut it
  canvas.width = kind === 'logo' ? Math.round(Math.max(width, height) * 1.15) : width;
  canvas.height = kind === 'logo' ? canvas.width : height;
  const context = canvas.getContext('2d')!;
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, (canvas.width - width) / 2, (canvas.height - height) / 2, width, height);
  return canvas.toDataURL('image/jpeg', 0.85).split(',')[1];
}

export default function PhotoForm({ slug, kind }: { slug: string; kind: 'photo' | 'logo' }) {
  const t = useT();
  const [message, setMessage] = useState('');
  const [pending, start] = useTransition();
  const send = (read: () => Promise<string | null>) => start(async () => {
    setMessage('');
    try {
      const result = await changePicture(slug, kind, await read());
      setMessage(result.error ?? t('Saved'));
    } catch {
      setMessage(t('That photo cannot be used: try another one'));
    }
  });
  return (
    <div className="flex w-full flex-col items-start gap-2">
      <label className="w-full">{kind === 'logo' ? t('Logo') : t('Photo of the venue')}
        <input type="file" accept="image/*" disabled={pending} onChange={(e) => { const file = e.target.files?.[0]; if (file) send(() => shrink(file, kind)); }} />
      </label>
      <Button type="button" variant="outline" className="h-10 rounded-xl px-4" disabled={pending} onClick={() => send(async () => null)}>{kind === 'logo' ? t('Remove logo') : t('Remove photo')}</Button>
      {message && <span role="status">{message}</span>}
    </div>
  );
}
