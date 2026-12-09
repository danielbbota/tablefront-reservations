'use client';

import { useRef, useState } from 'react';
import { Camera, Loader2, Trash2 } from 'lucide-react';

/** Longest side of the stored photo: sharp on a phone and on a desktop card. */
const MAX_SIDE = 1600;

/**
 * Shrink the photo in the browser before it leaves the phone: a 6 MB camera
 * shot becomes ~250 KB, so uploads are quick on mobile data and the website
 * stays fast. Falls back to the original file when the browser cannot decode
 * it (the server still checks type and size).
 */
async function shrink(file: File): Promise<Blob> {
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const encode = (type: string) =>
      new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.82));
    const webp = await encode('image/webp');
    // Safari answers a WebP request with a PNG: use JPEG there.
    if (webp && webp.type === 'image/webp') return webp;
    return (await encode('image/jpeg')) ?? file;
  } catch {
    return file;
  }
}

export default function PhotoField({
  initialPath,
  initialUrl,
  labels,
}: {
  initialPath: string | null;
  initialUrl: string | null;
  labels: { choose: string; change: string; remove: string; uploading: string; hint: string; error: string; alt: string };
}) {
  const [path, setPath] = useState(initialPath ?? '');
  const [url, setUrl] = useState(initialUrl);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const picker = useRef<HTMLInputElement>(null);

  async function onPick(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setFailed(false);
    try {
      const body = new FormData();
      body.append('file', await shrink(file), 'photo');
      const res = await fetch('/api/menu/photo', { method: 'POST', body });
      if (!res.ok) throw new Error(String(res.status));
      const data = (await res.json()) as { path: string; url: string | null };
      setPath(data.path);
      setUrl(data.url);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
      if (picker.current) picker.current.value = '';
    }
  }

  return (
    <div>
      <input type="hidden" name="photoPath" value={path} />
      <input
        ref={picker}
        type="file"
        accept="image/*"
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        onChange={(e) => onPick(e.target.files?.[0])}
      />
      <div className="mt-1 flex items-center gap-4">
        <div className="relative h-24 w-24 shrink-0 overflow-hidden rounded-xl border border-linen bg-sand">
          {url ? (
            // eslint-disable-next-line @next/next/no-img-element -- a just-uploaded file on the storage host
            <img src={url} alt={labels.alt} className="h-full w-full object-cover" />
          ) : (
            <span className="flex h-full w-full items-center justify-center text-espresso/30">
              <Camera size={26} aria-hidden />
            </span>
          )}
          {busy && (
            <span className="absolute inset-0 flex items-center justify-center bg-cream/70">
              <Loader2 size={22} aria-hidden className="animate-spin text-espresso" />
            </span>
          )}
        </div>
        <div className="min-w-0 space-y-1.5">
          <button
            type="button"
            disabled={busy}
            onClick={() => picker.current?.click()}
            className="flex min-h-11 items-center gap-2 rounded-lg border border-linen bg-white px-3.5 py-2 text-sm font-semibold text-espresso transition hover:border-caramel disabled:opacity-60"
          >
            <Camera size={16} aria-hidden />
            {busy ? labels.uploading : url ? labels.change : labels.choose}
          </button>
          {url && !busy && (
            <button
              type="button"
              onClick={() => {
                setPath('');
                setUrl(null);
              }}
              className="flex min-h-9 items-center gap-1.5 text-xs font-semibold text-wine transition hover:opacity-70"
            >
              <Trash2 size={13} aria-hidden />
              {labels.remove}
            </button>
          )}
        </div>
      </div>
      <p role={failed ? 'alert' : undefined} className={`mt-1.5 text-xs ${failed ? 'text-wine' : 'text-espresso/50'}`}>
        {failed ? labels.error : labels.hint}
      </p>
    </div>
  );
}
