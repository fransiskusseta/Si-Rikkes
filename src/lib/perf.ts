/** Console timings for `?debug=perf` or `#...?debug=perf`. Paths only, no names or tokens. */

export function perfOn(): boolean {
  if (typeof location === "undefined") return false;
  const search = new URLSearchParams(location.search);
  if (search.get("debug") === "perf") return true;
  const hashQuery = location.hash.split("?")[1] ?? "";
  return new URLSearchParams(hashQuery).get("debug") === "perf";
}

export async function timed<T>(name: string, run: () => PromiseLike<T>): Promise<T> {
  if (!perfOn() || typeof performance === "undefined") return run();
  const id = `${name} ${Math.random().toString(16).slice(2)}`;
  performance.mark(`${id} start`);
  try {
    return await run();
  } finally {
    performance.mark(`${id} end`);
    performance.measure(name, `${id} start`, `${id} end`);
    const entry = performance.getEntriesByName(name).at(-1);
    console.info(`[perf] ${name} ${Math.round(entry?.duration ?? 0)}ms`);
  }
}

let rememberedUser: unknown = null;

/** The password grant already returned this user. The next Auth user lookup answers locally. */
export function answerNextUserLookup(user: unknown): void {
  rememberedUser = user;
}

export function forgetRememberedUser(): void {
  rememberedUser = null;
}

export function timedFetch(base: typeof fetch): typeof fetch {
  return async (input, init) => {
    const raw = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const method = init?.method ?? (input instanceof Request ? input.method : "GET");
    if (rememberedUser && method === "GET" && raw.includes("/auth/v1/user")) {
      const user = rememberedUser;
      rememberedUser = null;
      return new Response(JSON.stringify(user), { status: 200, headers: { "content-type": "application/json" } });
    }
    if (!perfOn()) return base(input, init);
    let path = raw;
    try {
      path = new URL(raw).pathname;
    } catch {
      path = raw.split("?")[0] ?? raw;
    }
    return timed(`${method} ${path}`, () => base(input, init));
  };
}
