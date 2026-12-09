import { randomUUID } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { createServerSupabase } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { MENU_BUCKET, menuPhotoUrl } from '@/lib/menu';
import { businessTypeOf, type Restaurant } from '@/lib/types';

/** The browser shrinks photos before sending; this is only a safety net. */
const MAX_BYTES = 4 * 1024 * 1024;

/** What the file really is, from its first bytes (never from its name). */
function sniff(bytes: Uint8Array): { ext: 'webp' | 'jpg' | 'png'; type: string } | null {
  const ascii = (from: number, to: number) => String.fromCharCode(...bytes.slice(from, to));
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return { ext: 'jpg', type: 'image/jpeg' };
  if (bytes[0] === 0x89 && ascii(1, 4) === 'PNG') return { ext: 'png', type: 'image/png' };
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return { ext: 'webp', type: 'image/webp' };
  return null;
}

/**
 * POST /api/menu/photo  (multipart: file)
 * Dashboard only: the logged-in owner uploads a dish photo. The file goes to
 * the public "menu" bucket under the restaurant's own folder; the dish form
 * then saves the returned path.
 */
export async function POST(req: NextRequest) {
  const supabase = await createServerSupabase();
  const { data: business } = await supabase.from('restaurants').select('*').maybeSingle<Restaurant>();
  if (!business || businessTypeOf(business) !== 'restaurant') {
    return NextResponse.json({ error: 'Not signed in' }, { status: 401 });
  }

  let file: FormDataEntryValue | null = null;
  try {
    file = (await req.formData()).get('file');
  } catch {
    return NextResponse.json({ error: 'Invalid upload' }, { status: 400 });
  }
  if (!(file instanceof Blob) || file.size === 0) {
    return NextResponse.json({ error: 'No file' }, { status: 400 });
  }
  if (file.size > MAX_BYTES) return NextResponse.json({ error: 'File too large' }, { status: 413 });

  const bytes = new Uint8Array(await file.arrayBuffer());
  const kind = sniff(bytes);
  if (!kind) return NextResponse.json({ error: 'Not an image' }, { status: 415 });

  const admin = createAdminClient();
  const path = `${business.id}/${randomUUID()}.${kind.ext}`;
  const upload = () =>
    admin.storage.from(MENU_BUCKET).upload(path, bytes, {
      contentType: kind.type,
      cacheControl: '31536000',
      upsert: false,
    });

  let { error } = await upload();
  if (error) {
    // First photo ever on this project: the bucket does not exist yet.
    await admin.storage.createBucket(MENU_BUCKET, { public: true, fileSizeLimit: MAX_BYTES });
    ({ error } = await upload());
  }
  if (error) return NextResponse.json({ error: 'Upload failed' }, { status: 502 });

  return NextResponse.json({ path, url: menuPhotoUrl(process.env.NEXT_PUBLIC_SUPABASE_URL, path) });
}
