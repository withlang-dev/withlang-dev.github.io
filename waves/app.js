import {loadEngine} from './engine.js';
import {createRenderer} from './gpu.js?v=2';

const canvas = document.querySelector('canvas');
const error = document.querySelector('#error');
const loading = document.querySelector('#loading');
const manual = new URLSearchParams(location.search).has('uat');
let frameId;

function stop(reason) {
  cancelAnimationFrame(frameId);
  loading.remove();
  canvas.hidden = true;
  error.hidden = false;
  error.textContent = reason.message;
  console.error(reason);
}

canvas.addEventListener('webglcontextlost', () => stop(new Error('The browser lost its WebGL context.')));

async function start() {
  const engine = await loadEngine();
  const {draw, compact} = await createRenderer(canvas, engine, manual);
  const gl = canvas.getContext('webgl2');
  const [maxW, maxH] = gl.getParameter(gl.MAX_VIEWPORT_DIMS);
  const maxBuffer = gl.getParameter(gl.MAX_RENDERBUFFER_SIZE);
  function render(dt) {
    const w = Math.max(1, canvas.clientWidth), h = Math.max(1, canvas.clientHeight);
    // Bound the ray count on high-DPI phones without changing the viewport.
    const scale = compact ? Math.min(1, Math.sqrt(360000 / (w * h))) : devicePixelRatio;
    const ratio = Math.min(scale, maxW / w, maxH / h, maxBuffer / Math.max(w, h));
    const width = Math.max(1, Math.round(w * ratio)), height = Math.max(1, Math.round(h * ratio));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    engine.step(dt, gl.drawingBufferWidth, gl.drawingBufferHeight);
    draw();
  }
  render(0);
  loading.remove();
  // Browser acceptance uses the same GL pipeline on a deterministic clock.
  if (manual) {
    window.waveTest = {engine, render};
    return;
  }
  let previous = performance.now();
  function tick(now) {
    try {
      render(Math.min(.1, Math.max(0, now - previous) / 1000));
      previous = now;
      frameId = requestAnimationFrame(tick);
    } catch (reason) {
      stop(reason);
    }
  }
  // An embedded showcase should not keep drawing once it scrolls offscreen.
  if (window.self !== window.top && 'IntersectionObserver' in window) {
    new IntersectionObserver(([entry]) => {
      cancelAnimationFrame(frameId);
      if (entry.isIntersecting && !canvas.hidden) {
        previous = performance.now();
        frameId = requestAnimationFrame(tick);
      }
    }).observe(canvas);
  } else {
    frameId = requestAnimationFrame(tick);
  }
}

start().catch(stop);
