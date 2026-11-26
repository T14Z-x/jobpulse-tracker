import { NextRequest, NextResponse } from 'next/server';

const ALLOWED_SUPABASE_HOST_RE = /^[a-z0-9-]+\.supabase\.co$/i;

const FORWARDED_REQ_HEADERS = [
  'apikey',
  'authorization',
  'content-type',
  'accept',
  'prefer',
  'accept-profile',
  'content-profile',
  'x-client-info',
  'range',
];

function cleanEnv(val?: string): string {
  return (val || '').trim().replace(/^["']+|["']+$/g, '').replace(/\/+$/, '');
}

function resolveTargetOrigin(req: NextRequest): string | null {
  const headerOrigin = cleanEnv(req.headers.get('x-supabase-origin') || '');
  const envOrigin = cleanEnv(process.env.NEXT_PUBLIC_SUPABASE_URL);
  const candidate = headerOrigin || envOrigin;
  if (!candidate) return null;

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'https:' || !ALLOWED_SUPABASE_HOST_RE.test(parsed.hostname)) {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

async function handleProxy(
  req: NextRequest,
  ctx: { params: Promise<{ path: string[] }> }
): Promise<Response> {
  const origin = resolveTargetOrigin(req);
  if (!origin) {
    return NextResponse.json(
      {
        error: 'supabase_unconfigured',
        error_description: 'Supabase URL is not configured on the server.',
        msg: 'Supabase URL is not configured on the server.',
      },
      { status: 500 }
    );
  }

  const { path } = await ctx.params;
  const subPath = Array.isArray(path) ? path.join('/') : '';
  const search = req.nextUrl.search || '';
  const targetUrl = `${origin}/${subPath}${search}`;

  const upstreamHeaders = new Headers();
  for (const h of FORWARDED_REQ_HEADERS) {
    const val = req.headers.get(h);
    if (val) upstreamHeaders.set(h, val);
  }

  if (!upstreamHeaders.has('apikey')) {
    const fallbackKey =
      cleanEnv(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) ||
      cleanEnv(process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY) ||
      cleanEnv(process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_DEFAULT_KEY);
    if (fallbackKey) {
      upstreamHeaders.set('apikey', fallbackKey);
    }
  }

  const hasBody = req.method !== 'GET' && req.method !== 'HEAD';
  const bodyBuffer = hasBody ? await req.arrayBuffer() : undefined;

  try {
    const upstreamRes = await fetch(targetUrl, {
      method: req.method,
      headers: upstreamHeaders,
      body: bodyBuffer && bodyBuffer.byteLength > 0 ? bodyBuffer : undefined,
      cache: 'no-store',
    });

    const responseHeaders = new Headers();
    const contentType = upstreamRes.headers.get('content-type');
    const contentRange = upstreamRes.headers.get('content-range');
    if (contentType) responseHeaders.set('content-type', contentType);
    if (contentRange) responseHeaders.set('content-range', contentRange);

    const respBody = await upstreamRes.arrayBuffer();
    return new Response(respBody, {
      status: upstreamRes.status,
      statusText: upstreamRes.statusText,
      headers: responseHeaders,
    });
  } catch (err: unknown) {
    const cause =
      err instanceof Error && 'cause' in err && err.cause && typeof err.cause === 'object'
        ? (err.cause as { code?: string })
        : undefined;
    const code = cause?.code || '';
    const rawMsg = err instanceof Error ? err.message : String(err);

    const isPausedOrDns =
      code === 'ENOTFOUND' ||
      code === 'EAI_AGAIN' ||
      rawMsg.toLowerCase().includes('fetch failed') ||
      rawMsg.toLowerCase().includes('not resolve');

    const friendlyMessage = isPausedOrDns
      ? 'Cloud database is currently paused due to inactivity. Open Supabase Dashboard → click "Restore project" (takes ~60 seconds).'
      : `Could not reach Supabase cloud (${rawMsg})`;

    return NextResponse.json(
      {
        code: isPausedOrDns ? 'supabase_paused' : 'upstream_unreachable',
        error: isPausedOrDns ? 'supabase_paused' : 'upstream_unreachable',
        error_description: friendlyMessage,
        message: friendlyMessage,
        msg: friendlyMessage,
      },
      { status: 503 }
    );
  }
}

export async function GET(req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) {
  return handleProxy(req, ctx);
}

export async function POST(req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) {
  return handleProxy(req, ctx);
}

export async function PUT(req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) {
  return handleProxy(req, ctx);
}

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) {
  return handleProxy(req, ctx);
}

export async function DELETE(req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) {
  return handleProxy(req, ctx);
}

export async function HEAD(req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) {
  return handleProxy(req, ctx);
}
