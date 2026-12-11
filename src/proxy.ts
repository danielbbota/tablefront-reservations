import { NextResponse, type NextRequest } from 'next/server';
import { createServerClient } from '@supabase/ssr';

/**
 * Refreshes the Supabase session cookie and gates the dashboard (Next 16 proxy convention): everything
 * except the public widget API, the widget scripts, the guest cancel / confirm / payment
 * pages, login and admin requires a session.
 */
export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options)
          );
        },
      },
    }
  );

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { pathname } = request.nextUrl;

  if (!user && pathname !== '/login') {
    const url = request.nextUrl.clone();
    url.pathname = '/login';
    return NextResponse.redirect(url);
  }

  if (user && pathname === '/login') {
    const url = request.nextUrl.clone();
    url.pathname = '/';
    return NextResponse.redirect(url);
  }

  return response;
}

export const config = {
  matcher: [
    // Everything except public API, cron, Stripe webhook, admin, the guest
    // cancel and payment pages, widget scripts, static assets and the
    // home-screen app files (manifest + icons, fetched without the session).
    '/((?!api/public|api/admin|api/cron|api/stripe|admin|cancel|confirm/|pay/|widget[\\w-]*\\.js|_next/static|_next/image|favicon\\.ico|manifest\\.webmanifest|icons/|icon\\.svg).*)',
  ],
};
