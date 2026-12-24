// Route history for the scenes module: History API and popstate drive router.go(id), the
// route lives in the path or hash, scroll restores per route, focus moves to the route
// heading, pageshow persisted re-validates the stage, and an unavailable tier mounts the
// DOM fallback with the canvas removed.

const finite = (value, fallback) => (Number.isFinite(Number(value)) ? Number(value) : fallback);
const decode = (part) => {
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
};
const firstSegment = (text) => String(text ?? "").split(/[/?#]/).filter(Boolean)[0] ?? null;
const lastPathSegment = (text) => {
  const path = String(text ?? "").split(/[?#]/)[0];
  const parts = path.split("/").filter(Boolean);
  return parts.length ? decode(parts[parts.length - 1]) : null;
};
const tierValue = (value) => (typeof value === "function" ? value() : value);

/**
 * Bind `router` to the History API and popstate.
 * `navigate(id, { replace, immediate })` goes to a route and writes its path or hash;
 * external history.pushState/replaceState calls and popstate go to the same route. Route
 * changes restore scroll, move focus to `h1`/`[data-route-title]`, and on an unavailable
 * tier remove the canvas and mount the `fallback` DOM content. `destroy()` unbinds.
 */
export function createRouteHistory({
  router = null,
  window: win = globalThis.window ?? globalThis,
  document: doc = win?.document ?? globalThis.document ?? null,
  stage = null,
  root = null,
  routes = null,
  fallback = null,
  mode = "auto",
  base = "/",
  heading = "h1, [data-route-title]",
  revalidate = null,
  tier = null,
  scroll = true,
  focus = true,
} = {}) {
  if (!router || typeof router.go !== "function") {
    throw new TypeError("createRouteHistory: router with go is required");
  }
  const history = win?.history;
  if (!history || typeof history.pushState !== "function") {
    throw new TypeError("createRouteHistory: window.history.pushState is required");
  }
  const rootEl = root ?? doc?.body ?? doc?.documentElement ?? null;
  const routeSet = routes == null ? null
    : new Set(Array.isArray(routes) ? routes : Object.keys(routes));
  let currentRoute = null;
  let focused = null;
  let lastFallback = null;
  const positions = new Map();

  const isValid = (id) => {
    if (id == null || id === "") return false;
    if (routeSet) return routeSet.has(id);
    return typeof router.has === "function" ? router.has(id) : true;
  };
  const currentUrl = () => {
    const loc = win?.location ?? {};
    if (typeof loc.href === "string") return loc.href;
    return `${loc.pathname ?? ""}${loc.search ?? ""}${loc.hash ?? ""}`;
  };
  const routeFromUrl = (url) => {
    const text = String(url ?? currentUrl());
    const hashAt = text.indexOf("#");
    const hash = hashAt >= 0 ? text.slice(hashAt + 1) : "";
    const hashRoute = hash ? decode(firstSegment(hash) ?? "") : null;
    const pathRoute = lastPathSegment(text);
    if (mode === "hash") return hashRoute;
    if (mode === "path") return pathRoute;
    if (hash && (hash.startsWith("/") || (hashRoute && !pathRoute))) return hashRoute;
    return pathRoute;
  };
  const urlFor = (id) => {
    const useHash = mode === "hash"
      || (mode === "auto" && String(win?.location?.hash ?? "").startsWith("#/"));
    if (useHash) return `#/${encodeURIComponent(id)}`;
    const prefix = String(base ?? "/").replace(/\/+$/, "");
    return `${prefix}/${encodeURIComponent(id)}`;
  };
  const tierNow = () => {
    if (tier != null) return tierValue(tier);
    let stats = null;
    try {
      stats = typeof stage?.stats === "function" ? stage.stats() : stage;
    } catch {
      stats = stage;
    }
    const value = tierValue(stats?.tier ?? stage?.tier ?? "high");
    return stats?.unavailable === true || stage?.unavailable === true || value === "unavailable"
      ? "unavailable" : value;
  };
  const readScroll = () => ({
    x: finite(win?.scrollX ?? win?.pageXOffset ?? doc?.documentElement?.scrollLeft, 0),
    y: finite(win?.scrollY ?? win?.pageYOffset ?? doc?.documentElement?.scrollTop, 0),
  });
  const restoreScroll = (position) => {
    if (!scroll) return;
    const x = finite(position?.x, 0);
    const y = finite(position?.y, 0);
    if (typeof win?.scrollTo === "function") {
      win.scrollTo(x, y);
    } else if (doc?.documentElement) {
      doc.documentElement.scrollLeft = x;
      doc.documentElement.scrollTop = y;
    }
  };
  const queryHeading = () => {
    for (const source of [doc, rootEl]) {
      if (typeof source?.querySelector !== "function") continue;
      try {
        const found = source.querySelector(heading);
        if (found) return found;
      } catch {
        // A scope that cannot answer the query falls through to the next one.
      }
    }
    return null;
  };
  const focusRoute = () => {
    if (!focus) return null;
    const headingEl = queryHeading();
    if (!headingEl) return null;
    if (headingEl.tabIndex == null || headingEl.tabIndex < 0) headingEl.tabIndex = -1;
    try {
      headingEl.focus?.({ preventScroll: true });
    } catch {
      try {
        headingEl.focus?.();
      } catch {
        // Focus is best-effort when the environment has no focus implementation.
      }
    }
    focused = headingEl;
    return headingEl;
  };
  const updateRoute = (id) => {
    if (id == null) return;
    const previous = currentRoute;
    if (previous && previous !== id && scroll) positions.set(previous, readScroll());
    currentRoute = id;
    restoreScroll(scroll ? positions.get(id) ?? { x: 0, y: 0 } : { x: 0, y: 0 });
    focusRoute();
  };
  const hideFallback = () => {
    if (!lastFallback) return;
    const node = lastFallback;
    lastFallback = null;
    try {
      if (node.parentNode?.removeChild) node.parentNode.removeChild(node);
      else node.remove?.();
    } catch {
      node.hidden = true;
    }
  };
  const showFallback = (id) => {
    let node = null;
    if (typeof fallback === "function") {
      node = fallback(id, { document: doc, root: rootEl, stage, route: id });
    } else if (fallback && typeof fallback === "object") {
      node = fallback;
    } else if (typeof doc?.createElement === "function") {
      node = doc.createElement("section");
      node.setAttribute?.("data-route-fallback", id);
      node.textContent = id;
    }
    if (!node) return;
    const previous = lastFallback;
    if (previous && previous !== node) {
      try {
        if (previous.parentNode?.removeChild) previous.parentNode.removeChild(previous);
        else previous.remove?.();
      } catch {
        previous.hidden = true;
      }
    }
    lastFallback = node;
    node.hidden = false;
    if (!node.parentNode && node !== previous) rootEl?.appendChild?.(node);
  };
  const removeCanvas = () => {
    const seen = new Set();
    for (const candidate of [stage?.canvas, rootEl?.querySelector?.("canvas"), doc?.querySelector?.("canvas")]) {
      if (!candidate || seen.has(candidate)) continue;
      seen.add(candidate);
      if (candidate.parentNode?.removeChild) candidate.parentNode.removeChild(candidate);
      else candidate.remove?.();
    }
  };
  const subscribe = (id) => {
    if (!isValid(id)) return;
    if (tierNow() === "unavailable") {
      removeCanvas();
      showFallback(id);
    } else {
      hideFallback();
    }
    updateRoute(id);
  };
  const applyRoute = (id, { immediate = false } = {}) => {
    if (!isValid(id)) return Promise.reject(new Error(`unknown route: ${id}`));
    if (tierNow() === "unavailable") {
      removeCanvas();
      showFallback(id);
      updateRoute(id);
      return Promise.resolve(id);
    }
    hideFallback();
    if (router.current === id) {
      updateRoute(id);
      return Promise.resolve(id);
    }
    return Promise.resolve(router.go(id, { immediate })).then(() => id);
  };

  const originalPush = history.pushState;
  const originalReplace = typeof history.replaceState === "function" ? history.replaceState : null;
  const onUrl = (url, state) => {
    const id = routeFromUrl(url ?? currentUrl())
      ?? (state && typeof state === "object" ? state.route : null);
    if (isValid(id)) applyRoute(id)?.catch?.(() => {});
  };
  history.pushState = function pushState(state, title, url) {
    const result = originalPush.call(history, state, title, url);
    onUrl(url, state);
    return result;
  };
  if (originalReplace) {
    history.replaceState = function replaceState(state, title, url) {
      const result = originalReplace.call(history, state, title, url);
      onUrl(url, state);
      return result;
    };
  }
  const onPop = (event) => {
    const stateRoute = event && typeof event.state === "object" ? event.state?.route : null;
    const id = routeFromUrl(currentUrl()) ?? stateRoute;
    if (isValid(id)) applyRoute(id)?.catch?.(() => {});
  };
  const revalidateStage = (event) => {
    try {
      if (typeof revalidate === "function") revalidate(event);
      else if (typeof stage?.revalidate === "function") stage.revalidate(event);
      else if (typeof router.revalidate === "function") router.revalidate(event);
      else stage?.render?.();
    } catch {
      // A failing re-validation still lets the route side effects run.
    }
  };
  const onPageShow = (event) => {
    if (!event?.persisted) return;
    revalidateStage(event);
    const id = currentRoute ?? routeFromUrl(currentUrl());
    if (!isValid(id)) return;
    if (tierNow() === "unavailable") {
      removeCanvas();
      showFallback(id);
      updateRoute(id);
      return;
    }
    hideFallback();
    if (router.current !== id) applyRoute(id, { immediate: true })?.catch?.(() => {});
  };
  const navigate = (id, { replace = false, immediate = false } = {}) => {
    if (!isValid(id)) return Promise.reject(new Error(`unknown route: ${id}`));
    const result = applyRoute(id, { immediate });
    const method = replace && originalReplace ? originalReplace : originalPush;
    try {
      method.call(history, { route: id }, "", urlFor(id));
    } catch {
      // A history write failing still leaves the in-memory route applied.
    }
    return result;
  };
  const sync = () => {
    const id = routeFromUrl(currentUrl());
    return isValid(id) ? applyRoute(id) : Promise.resolve(null);
  };
  const destroy = () => {
    history.pushState = originalPush;
    if (originalReplace) history.replaceState = originalReplace;
    win?.removeEventListener?.("popstate", onPop);
    win?.removeEventListener?.("pageshow", onPageShow);
    unsubscribe?.();
    hideFallback();
  };

  win?.addEventListener?.("popstate", onPop);
  win?.addEventListener?.("pageshow", onPageShow);
  const unsubscribe = typeof router.onChange === "function"
    ? router.onChange((id) => subscribe(id))
    : null;
  sync()?.catch?.(() => {});

  return {
    navigate,
    sync,
    apply: applyRoute,
    destroy,
    positions,
    get route() {
      return currentRoute;
    },
    get focused() {
      return focused;
    },
    get fallbackNode() {
      return lastFallback;
    },
  };
}

export const bindRouteHistory = createRouteHistory;
