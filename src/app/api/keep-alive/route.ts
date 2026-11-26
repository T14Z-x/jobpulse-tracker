import { NextRequest, NextResponse } from 'next/server';

function cleanEnv(val?: string): string {
  return (val || '').trim().replace(/^["']+|["']+$/g, '').replace(/\/+$/, '');
}

/**
 * Scheduled keep-alive endpoint invoked by Vercel Cron / GitHub Actions
 * so the Supabase Free Tier Postgres database never pauses due to 7-day inactivity.
 */
export async function GET(req: NextRequest) {
  const userAgent = req.headers.get('user-agent') || 'keep-alive';
  const url = cleanEnv(process.env.NEXT_PUBLIC_SUPABASE_URL);
  const key =
    cleanEnv(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) ||
    cleanEnv(process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY) ||
    cleanEnv(process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_DEFAULT_KEY);

  if (!url || !key) {
    return NextResponse.json(
      { ok: false, status: 'unconfigured', caller: userAgent },
      { status: 200 }
    );
  }

  try {
    const res = await fetch(`${url}/rest/v1/jobs?select=id&limit=1`, {
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
      },
      cache: 'no-store',
    });

    return NextResponse.json({
      ok: res.ok,
      httpStatus: res.status,
      pingedAt: new Date().toISOString(),
    });
  } catch (err: unknown) {
    return NextResponse.json(
      {
        ok: false,
        status: 'paused_or_unreachable',
        detail: err instanceof Error ? err.message : String(err),
        pingedAt: new Date().toISOString(),
      },
      { status: 503 }
    );
  }
}
