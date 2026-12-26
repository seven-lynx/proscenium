// The field: one WebGL2 surface between the plates. Step 03 reserves the box and paints the cab
// ground; the four station figures and the 1600 ms moment are written in step 05.

const PALETTE = {
  cab: [0x06 / 255, 0x09 / 255, 0x0e / 255],
  rule: [0x22 / 255, 0x30 / 255, 0x3a / 255],
};

function rendererInfo(gl) {
  try {
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    if (ext) return gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '';
  } catch {
    // A browser that hides the extension reports nothing rather than throwing twice.
  }
  return '';
}

export function createField(canvas) {
  let gl = null;
  try {
    gl = canvas.getContext('webgl2', { antialias: true, alpha: false, depth: false, stencil: false, preserveDrawingBuffer: true });
  } catch {
    gl = null;
  }
  const renderer = gl ? rendererInfo(gl) : '';
  let draws = 0;

  function resize() {
    if (!gl) return { width: 0, height: 0, dpr: 1 };
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = Math.max(1, Math.round(rect.width * dpr));
    const height = Math.max(1, Math.round(rect.height * dpr));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    gl.viewport(0, 0, width, height);
    return { width, height, dpr };
  }

  function draw({ station = null } = {}) {
    if (!gl) return false;
    const { width, height } = resize();
    gl.clearColor(PALETTE.cab[0], PALETTE.cab[1], PALETTE.cab[2], 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    // A reserved field with a baseline at four fifths, the figure's ground.
    const y = Math.round(height * 0.8);
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(0, height - y, width, Math.max(1, Math.round((height / 900) * 1)));
    gl.clearColor(PALETTE.rule[0], PALETTE.rule[1], PALETTE.rule[2], 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.disable(gl.SCISSOR_TEST);
    draws += 1;
    return true;
  }

  window.addEventListener('resize', () => draw({ station: null }), { passive: true });

  return {
    ok: Boolean(gl),
    renderer,
    get draws() { return draws; },
    resize,
    draw,
    destroy() {
      if (gl) gl.getExtension('WEBGL_lose_context')?.loseContext();
    },
  };
}
