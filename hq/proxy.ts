import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";

const PUBLIC_PATHS = ["/login"];

/** Names of required settings that are missing (never their values). */
function missingSettings() {
  const need: [string, string | undefined][] = [
    ["NEXT_PUBLIC_SUPABASE_URL", process.env.NEXT_PUBLIC_SUPABASE_URL],
    ["NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY],
    ["SUPABASE_SECRET_KEY", process.env.SUPABASE_SECRET_KEY],
  ];
  return need.filter(([, v]) => !v).map(([k]) => k);
}

function setupPage(missing: string[]) {
  const li = missing.map((m) => `<li><code>${m}</code></li>`).join("");
  return new NextResponse(
    `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>HQ setup needed</title>
<body style="background:#070707;color:#fff;font:16px/1.5 system-ui,sans-serif;max-width:560px;margin:10vh auto;padding:0 20px">
<h1 style="color:#FCFC62">cap'S,hit HQ isn't set up yet</h1>
<p>These settings are missing in this Vercel project:</p><ul>${li}</ul>
<p>Vercel → this project → <b>Settings → Environment Variables</b>: add them, then <b>Deployments → ⋯ → Redeploy</b>
(the <code>NEXT_PUBLIC_</code> ones only take effect after a new build).</p>
<p style="color:#9aa">See hq/SETUP-HQ.md in the repo.</p></body>`,
    { status: 503, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } },
  );
}

/** Keeps the sign-in fresh on every request and sends signed-out visitors to /login. */
export async function proxy(request: NextRequest) {
  const missing = missingSettings();
  if (missing.length) return setupPage(missing);
  let response = NextResponse.next({ request });
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL ?? "",
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "",
    {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (list, headers) => {
          list.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          list.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
          Object.entries(headers ?? {}).forEach(([k, v]) => response.headers.set(k, v));
        },
      },
    },
  );
  const { data } = await supabase.auth.getClaims();
  const path = request.nextUrl.pathname;
  if (!data?.claims && !PUBLIC_PATHS.some((p) => path === p || path.startsWith(p + "/"))) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    return NextResponse.redirect(url);
  }
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.png|apple-icon.png|manifest.webmanifest|.*\\.(?:png|jpg|svg|ico|webp)$).*)"],
};
