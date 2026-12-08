import { NextResponse, type NextRequest } from "next/server";

/**
 * Optimistic gate only: redirects requests without a session cookie to /login.
 * Real authentication and authorisation happen on the server for every page,
 * action and route handler (the cookie is validated against the database there).
 */
const PUBLIC = ["/login", "/forgot-password", "/reset-password", "/api/health"];

export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  if (PUBLIC.some((p) => pathname === p || pathname.startsWith(`${p}/`))) return NextResponse.next();
  if (!request.cookies.has("ph_session")) {
    const url = new URL("/login", request.url);
    if (pathname !== "/") url.searchParams.set("next", pathname + search);
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|brand/|.*\.(?:png|svg|ico|webp|jpg)$).*)"],
};
