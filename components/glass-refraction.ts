// Liquid-glass refraction for engines that can't do it in CSS (WAV: iOS).
//
// Chromium is the only engine that honours an SVG filter inside
// `backdrop-filter`, which is how <LiquidGlass> warps its backdrop on desktop.
// iOS mandates WebKit for EVERY browser, so on the phone that path is
// impossible — but the studio's backdrop is a KNOWN static layer (the photo +
// gradient in StudioScreen). So we cheat: a single shared WebGL renderer
// composites that layer once, then for each glass surface draws the patch of
// backdrop behind it *bent through the same displacement map* the Chromium
// path uses, into a small <canvas> that <LiquidGlass> layers under its tint.
// The math is identical to feDisplacementMap: offset_px = (channel - 0.5) × scale.
//
// What it can't do: refract live content (rows under the floating actions
// panel warp only the photo, not each other). Real content still gets the
// -webkit-backdrop-filter frost blur, so depth reads correctly.
//
// Lifecycle: StudioScreen registers its screen element + backdrop spec via
// registerGlassBackdrop(); each fallback <LiquidGlass> registers its element +
// canvas + map via registerGlassSurface(). A rAF loop polls surface rects
// (cheap) and re-renders only patches that moved/resized — idle costs nothing.

export type BackdropSpec = {
  /** Same-origin image URL, drawn cover-fit like the CSS `bg-cover bg-center`. */
  image: string;
  /** Vertical gradient stops layered over the photo: [offset 0..1, cssColor]. */
  gradient: Array<[number, string]>;
};

export type GlassSurface = {
  el: HTMLElement;
  canvas: HTMLCanvasElement;
  /** Displacement map (R/G = X/Y, 128 neutral) — buildDisplacementCanvas output. */
  map: HTMLCanvasElement;
  /** feDisplacementMap-equivalent scale in px. */
  refraction: number;
  /** Frost blur radius in px, approximated in-shader. */
  frost: number;
  /** Saturation multiplier (1 = neutral, 1.2 = the Chromium saturate(120%)). */
  saturation: number;
};

type SurfaceState = GlassSurface & {
  mapTex: WebGLTexture | null;
  mapRef: HTMLCanvasElement | null; // which map canvas mapTex was uploaded from
  last: { x: number; y: number; w: number; h: number; bgV: number } | null;
};

const VERT = `
attribute vec2 aPos;
varying vec2 vUv;
void main() {
  vUv = aPos;
  gl_Position = vec4(aPos.x * 2.0 - 1.0, 1.0 - aPos.y * 2.0, 0.0, 1.0);
}`;

// 8-tap poisson blur at the frost radius + displacement lookup. uv space:
// v=0 is the TOP row of the uploaded canvases (no UNPACK_FLIP, vertex shader
// flips clip-y instead, so the framebuffer's top-left matches 2D-canvas space).
const FRAG = `
precision mediump float;
varying vec2 vUv;
uniform sampler2D uMap;
uniform sampler2D uBg;
uniform vec2 uOriginPx;    // patch origin in container px
uniform vec2 uPatchPx;     // patch size in container px
uniform vec2 uContainerPx; // container size in px
uniform float uScale;      // refraction strength in px
uniform float uFrost;      // blur radius in px
uniform float uSat;        // saturation multiplier (mirrors saturate())
void main() {
  vec2 disp = (texture2D(uMap, vUv).rg - vec2(0.5)) * uScale;
  vec2 px = uOriginPx + vUv * uPatchPx + disp;
  vec2 inv = 1.0 / uContainerPx;
  vec2 uv = clamp(px * inv, 0.0, 1.0);
  vec4 c = texture2D(uBg, uv) * 0.235;
  vec2 r = inv * uFrost;
  c += texture2D(uBg, clamp(uv + vec2( 0.90,  0.44) * r, 0.0, 1.0)) * 0.115;
  c += texture2D(uBg, clamp(uv + vec2(-0.90, -0.44) * r, 0.0, 1.0)) * 0.115;
  c += texture2D(uBg, clamp(uv + vec2(-0.44,  0.90) * r, 0.0, 1.0)) * 0.115;
  c += texture2D(uBg, clamp(uv + vec2( 0.44, -0.90) * r, 0.0, 1.0)) * 0.115;
  c += texture2D(uBg, clamp(uv + vec2( 0.31,  0.31) * r, 0.0, 1.0)) * 0.08;
  c += texture2D(uBg, clamp(uv + vec2(-0.31, -0.31) * r, 0.0, 1.0)) * 0.08;
  c += texture2D(uBg, clamp(uv + vec2(-0.31,  0.31) * r, 0.0, 1.0)) * 0.08;
  c += texture2D(uBg, clamp(uv + vec2( 0.31, -0.31) * r, 0.0, 1.0)) * 0.08;
  float luma = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
  gl_FragColor = vec4(mix(vec3(luma), c.rgb, uSat), 1.0);
}`;

class GlassRefractionRenderer {
  private container: HTMLElement | null = null;
  private spec: BackdropSpec | null = null;
  private image: HTMLImageElement | null = null;

  private surfaces = new Set<SurfaceState>();

  private gl: WebGLRenderingContext | null = null;
  private glCanvas: HTMLCanvasElement | null = null;
  private program: WebGLProgram | null = null;
  private uniforms: Record<string, WebGLUniformLocation | null> = {};
  private bgTex: WebGLTexture | null = null;
  private glDead = false; // context creation failed — stay on plain frost

  private composite: HTMLCanvasElement | null = null;
  private compositeSize = { w: 0, h: 0 };
  private bgVersion = 0; // bumped whenever the composite re-renders

  private raf: number | null = null;
  private dpr = 1;

  setBackdrop(el: HTMLElement, spec: BackdropSpec) {
    this.container = el;
    this.spec = spec;
    this.image = null;
    const img = new Image();
    img.onload = () => {
      this.image = img;
      this.compositeSize = { w: 0, h: 0 }; // force recomposite
      this.schedule();
    };
    img.src = spec.image;
    this.schedule();
    return () => {
      if (this.container === el) {
        this.container = null;
        this.spec = null;
        this.image = null;
      }
    };
  }

  add(surface: GlassSurface) {
    const state: SurfaceState = { ...surface, mapTex: null, mapRef: null, last: null };
    this.surfaces.add(state);
    this.schedule();
    return () => {
      if (state.mapTex && this.gl) this.gl.deleteTexture(state.mapTex);
      this.surfaces.delete(state);
      if (this.surfaces.size === 0) this.stop();
    };
  }

  private schedule() {
    if (this.raf == null && this.surfaces.size > 0) {
      const loop = () => {
        this.raf = requestAnimationFrame(loop);
        this.tick();
      };
      this.raf = requestAnimationFrame(loop);
    }
  }

  private stop() {
    if (this.raf != null) {
      cancelAnimationFrame(this.raf);
      this.raf = null;
    }
  }

  private ensureGL(): boolean {
    if (this.gl) return true;
    if (this.glDead) return false;
    try {
      const canvas = document.createElement("canvas");
      const gl = canvas.getContext("webgl", {
        alpha: false,
        antialias: false,
        depth: false,
        stencil: false,
        preserveDrawingBuffer: false,
        powerPreference: "low-power",
      });
      if (!gl) throw new Error("no webgl");

      const compile = (type: number, src: string) => {
        const sh = gl.createShader(type)!;
        gl.shaderSource(sh, src);
        gl.compileShader(sh);
        if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
          throw new Error(gl.getShaderInfoLog(sh) ?? "shader error");
        }
        return sh;
      };
      const prog = gl.createProgram()!;
      gl.attachShader(prog, compile(gl.VERTEX_SHADER, VERT));
      gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, FRAG));
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
        throw new Error(gl.getProgramInfoLog(prog) ?? "link error");
      }
      gl.useProgram(prog);

      const buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
      const loc = gl.getAttribLocation(prog, "aPos");
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

      for (const name of ["uMap", "uBg", "uOriginPx", "uPatchPx", "uContainerPx", "uScale", "uFrost", "uSat"]) {
        this.uniforms[name] = gl.getUniformLocation(prog, name);
      }
      gl.uniform1i(this.uniforms.uMap, 0);
      gl.uniform1i(this.uniforms.uBg, 1);

      this.gl = gl;
      this.glCanvas = canvas;
      this.program = prog;
      return true;
    } catch {
      this.glDead = true; // no refraction — surfaces keep their frost blur
      return false;
    }
  }

  private uploadTexture(tex: WebGLTexture, source: TexImageSource) {
    const gl = this.gl!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  /** Photo (cover-fit) + gradient, rendered once per container size. */
  private recomposite(w: number, h: number) {
    if (!this.image || !this.spec || !this.gl) return;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cw = Math.max(1, Math.round(w * this.dpr));
    const ch = Math.max(1, Math.round(h * this.dpr));

    if (!this.composite) this.composite = document.createElement("canvas");
    this.composite.width = cw;
    this.composite.height = ch;
    const ctx = this.composite.getContext("2d");
    if (!ctx) return;

    const img = this.image;
    const scale = Math.max(cw / img.naturalWidth, ch / img.naturalHeight);
    const dw = img.naturalWidth * scale;
    const dh = img.naturalHeight * scale;
    ctx.drawImage(img, (cw - dw) / 2, (ch - dh) / 2, dw, dh);

    if (this.spec.gradient.length > 0) {
      const grad = ctx.createLinearGradient(0, 0, 0, ch);
      for (const [offset, color] of this.spec.gradient) grad.addColorStop(offset, color);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, cw, ch);
    }

    if (!this.bgTex) this.bgTex = this.gl.createTexture();
    this.gl.activeTexture(this.gl.TEXTURE1);
    this.uploadTexture(this.bgTex!, this.composite);

    this.compositeSize = { w, h };
    this.bgVersion++;
  }

  private tick() {
    const container = this.container;
    // Nothing to draw (no registered backdrop — e.g. the solid-color design —
    // or no image yet, or no surfaces): park the loop entirely. Every state
    // change that could make drawing possible (setBackdrop, image onload,
    // add) calls schedule(), so parking is always safe.
    if (!container || !this.image || this.surfaces.size === 0) {
      this.stop();
      return;
    }
    if (!this.ensureGL()) {
      this.stop();
      return;
    }
    const crect = container.getBoundingClientRect();
    if (crect.width < 1 || crect.height < 1) return;

    const cw = Math.round(crect.width);
    const chh = Math.round(crect.height);
    if (cw !== this.compositeSize.w || chh !== this.compositeSize.h) {
      this.recomposite(cw, chh);
    }
    if (!this.bgTex) return;

    for (const s of this.surfaces) {
      const r = s.el.getBoundingClientRect();
      const x = r.left - crect.left;
      const y = r.top - crect.top;
      const w = r.width;
      const h = r.height;
      if (w < 1 || h < 1) continue;
      const last = s.last;
      if (
        last &&
        last.bgV === this.bgVersion &&
        Math.abs(last.x - x) < 0.35 &&
        Math.abs(last.y - y) < 0.35 &&
        Math.abs(last.w - w) < 0.35 &&
        Math.abs(last.h - h) < 0.35
      ) {
        continue; // unchanged since last draw
      }
      s.last = { x, y, w, h, bgV: this.bgVersion };
      this.draw(s, x, y, w, h, crect.width, crect.height);
    }
  }

  private draw(s: SurfaceState, x: number, y: number, w: number, h: number, cw: number, ch: number) {
    const gl = this.gl!;
    const glCanvas = this.glCanvas!;
    const pw = Math.max(1, Math.round(w * this.dpr));
    const ph = Math.max(1, Math.round(h * this.dpr));

    if (glCanvas.width < pw || glCanvas.height < ph) {
      glCanvas.width = Math.max(glCanvas.width, pw);
      glCanvas.height = Math.max(glCanvas.height, ph);
    }

    if (s.mapRef !== s.map) {
      if (!s.mapTex) s.mapTex = gl.createTexture();
      gl.activeTexture(gl.TEXTURE0);
      this.uploadTexture(s.mapTex!, s.map);
      s.mapRef = s.map;
    } else {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, s.mapTex);
    }
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.bgTex);

    gl.uniform2f(this.uniforms.uOriginPx, x, y);
    gl.uniform2f(this.uniforms.uPatchPx, w, h);
    gl.uniform2f(this.uniforms.uContainerPx, cw, ch);
    gl.uniform1f(this.uniforms.uScale, s.refraction);
    gl.uniform1f(this.uniforms.uFrost, s.frost);
    gl.uniform1f(this.uniforms.uSat, s.saturation);

    // draw into the TOP-left of the framebuffer (GL y-origin is bottom-left)
    gl.viewport(0, glCanvas.height - ph, pw, ph);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    if (s.canvas.width !== pw || s.canvas.height !== ph) {
      s.canvas.width = pw;
      s.canvas.height = ph;
    }
    const out = s.canvas.getContext("2d");
    if (!out) return;
    out.clearRect(0, 0, pw, ph);
    // blit synchronously in the same frame (no preserveDrawingBuffer needed)
    out.drawImage(glCanvas, 0, 0, pw, ph, 0, 0, pw, ph);
  }
}

const renderer = typeof window !== "undefined" ? new GlassRefractionRenderer() : null;

/** StudioScreen calls this with its screen element + backdrop layers. */
export function registerGlassBackdrop(el: HTMLElement, spec: BackdropSpec): () => void {
  return renderer ? renderer.setBackdrop(el, spec) : () => {};
}

/** <LiquidGlass> calls this when the Chromium backdrop-filter path is out.
 *  Re-register (the returned cleanup + a fresh call) when the map changes. */
export function registerGlassSurface(surface: GlassSurface): () => void {
  return renderer ? renderer.add(surface) : () => {};
}
