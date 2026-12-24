// Pick helpers: raycast hit ids, an optional flat-colour id buffer picker and DOM hover/select
// binding with aria-pressed proxies. No addon loaders; the DOM stays the accessible surface.
import {
  MeshBasicMaterial,
  NearestFilter,
  RGBAFormat,
  UnsignedByteType,
  WebGLRenderTarget,
} from "three";

const make = (Ctor, ...args) => new Ctor(...args);
const clamp = (value) => Math.min(1, Math.max(-1, Number(value) || 0));

/** Raycast `targets` from `pointer.normalized` and return the first pickId hit, or null. */
export function pick({ raycaster, targets = [], pointer, camera } = {}) {
  const point = pointer?.normalized ?? pointer ?? { x: 0, y: 0 };
  raycaster.setFromCamera({ x: Number(point.x) || 0, y: Number(point.y) || 0 }, camera);
  const hits = raycaster.intersectObjects(targets, true) ?? [];
  for (const hit of hits) {
    const id = hit.object?.userData?.pickId;
    if (id !== undefined && id !== null) return id;
  }
  return null;
}

const tierName = (tier) => (typeof tier === "string" ? tier : tier?.quality ?? tier?.tier ?? "high");

/**
 * Flat-colour id buffer picker. `pick(point, options)` takes normalized [-1, 1] coordinates;
 * click reads are immediate, move reads are throttled, and the static tier skips rendering.
 */
export function createIdPicker({
  renderer,
  scene,
  camera,
  size = 64,
  tier = "high",
  throttle = 100,
} = {}) {
  const width = Math.max(1, Math.floor(typeof size === "number" ? size : Number(size?.width) || 64));
  const height = Math.max(1, Math.floor(typeof size === "number" ? size : Number(size?.height) || 64));
  const target = make(WebGLRenderTarget, width, height, {
    minFilter: NearestFilter,
    magFilter: NearestFilter,
    format: RGBAFormat,
    type: UnsignedByteType,
  });
  const ids = [];
  const materials = [];
  let lastRead = null;
  let disposed = false;

  function materialFor(index) {
    if (!materials[index]) {
      const n = index + 1;
      const material = make(MeshBasicMaterial);
      material.color.setRGB((n & 255) / 255, ((n >> 8) & 255) / 255, ((n >> 16) & 255) / 255);
      material.toneMapped = false;
      materials[index] = material;
    }
    return materials[index];
  }

  function pick(point = { x: 0, y: 0 }, options = {}) {
    if (disposed || tierName(options.tier ?? tier) === "static") return null;
    const now = Number.isFinite(options.now) ? options.now : Date.now();
    if (options.move) {
      if (lastRead !== null && now - lastRead < throttle) return null;
      lastRead = now;
    }
    const px = Math.min(width - 1, Math.floor(((clamp(point.x) + 1) / 2) * width));
    const py = Math.min(height - 1, Math.floor(((clamp(point.y) + 1) / 2) * height));
    const entries = [];
    scene?.traverse?.((object) => {
      const id = object?.userData?.pickId;
      if (object?.material == null || id == null) return;
      let index = ids.indexOf(id);
      if (index < 0) index = ids.push(id) - 1;
      entries.push({ object, material: object.material });
      object.material = materialFor(index);
    });
    const previous = renderer.getRenderTarget?.() ?? null;
    const pixel = new Uint8Array(4);
    try {
      renderer.setRenderTarget(target);
      renderer.render(scene, camera);
      renderer.readRenderTargetPixels(target, px, py, 1, 1, pixel);
    } finally {
      for (const entry of entries) entry.object.material = entry.material;
      renderer.setRenderTarget(previous);
    }
    const n = pixel[0] | (pixel[1] << 8) | (pixel[2] << 16);
    return n > 0 ? ids[n - 1] ?? null : null;
  }

  function dispose() {
    disposed = true;
    target.dispose?.();
    for (const material of materials) material.dispose?.();
  }

  return { pick, dispose };
}

function normalizedPoint(root, event) {
  const rect = root.getBoundingClientRect?.() ?? {
    left: 0,
    top: 0,
    width: root.clientWidth ?? 1,
    height: root.clientHeight ?? 1,
  };
  const x = rect.width > 0 ? ((Number(event?.clientX) || 0) - rect.left) / rect.width * 2 - 1 : 0;
  const y = rect.height > 0 ? 1 - ((Number(event?.clientY) || 0) - rect.top) / rect.height * 2 : 0;
  return { x: clamp(x), y: clamp(y) };
}

const proxyId = (element) => element?.dataset?.pickId ?? element?.getAttribute?.("data-pick-id") ?? null;

/**
 * Bind hover (pointermove), select (click, keyboard Enter/Space on a focused data-pick-id
 * proxy) and mirrored aria-pressed state. Returns { destroy() }.
 */
export function bindHoverSelect({ picker, root, onHover, onSelect } = {}) {
  let hovered = null;

  function select(id) {
    if (id === null || id === undefined) return;
    for (const element of root.querySelectorAll?.("[data-pick-id]") ?? []) {
      element.setAttribute?.(
        "aria-pressed",
        String(proxyId(element)) === String(id) ? "true" : "false",
      );
    }
    onSelect?.(id);
  }

  function onMove(event) {
    const id = picker?.pick?.(normalizedPoint(root, event), { move: true }) ?? null;
    if (id === hovered) return;
    hovered = id;
    onHover?.(id);
  }

  function onClick(event) {
    const id = proxyId(event?.target)
      ?? picker?.pick?.(normalizedPoint(root, event))
      ?? null;
    select(id);
  }

  function onKey(event) {
    const key = event?.key;
    if ((key !== "Enter" && key !== " " && key !== "Spacebar") || event.repeat) return;
    const id = proxyId(event.target ?? root);
    if (id === null) return;
    event.preventDefault?.();
    select(id);
  }

  root.addEventListener("pointermove", onMove);
  root.addEventListener("click", onClick);
  root.addEventListener("keydown", onKey);

  function destroy() {
    root.removeEventListener("pointermove", onMove);
    root.removeEventListener("click", onClick);
    root.removeEventListener("keydown", onKey);
  }

  return { destroy, select };
}
