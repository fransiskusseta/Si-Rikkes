/**
 * If a static host served this SPA from a real path (or a 404.html body),
 * move that path into the hash and keep the query string in front of the hash.
 * Supabase PKCE uses ?code= on the site root. HashRouter owns the hash.
 * Returns null when the browser is already on /.
 */
export function hashRedirectTarget(pathname: string, search: string): string | null {
  let path = pathname;
  if (path.endsWith("/index.html")) {
    path = path.slice(0, -"/index.html".length) || "/";
  } else if (path.endsWith(".html")) {
    path = path.slice(0, -".html".length) || "/";
  }
  if (path.length <= 1 || path === "/") return null;
  path = path.replace(/\/$/, "");
  return `/${search}#${path}`;
}
