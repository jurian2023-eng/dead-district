import './ui/styles.css';
import { Game } from './game/Game';
import { VERSION } from './config';

/** Three.js r163+ requires WebGL 2. Returns null if fine, otherwise a user-facing explanation. */
function webglProblem(): string | null {
  try {
    const c = document.createElement('canvas');
    if (c.getContext('webgl2')) return null;
    const hasWebGL1 = !!c.getContext('webgl');
    return hasWebGL1
      ? 'Your browser only supports WebGL 1. DEAD DISTRICT needs WebGL 2 (iOS/iPadOS 15+, current Chrome, Firefox, Edge or Samsung Internet). Please update your browser or system.'
      : 'WebGL is not available. It may be disabled, blocked by the browser, or not supported by this device. Try a current Chrome/Safari/Firefox and enable hardware acceleration.';
  } catch {
    return 'WebGL could not be initialised on this device.';
  }
}

function fatal(msg: string): void {
  document.getElementById('loading')?.classList.add('hidden');
  const el = document.getElementById('fatal')!;
  el.classList.remove('hidden');
  document.getElementById('fatal-msg')!.textContent = msg;
}

declare global {
  interface Window {
    __DD__?: Game;
  }
}

const problem = webglProblem();
if (problem) {
  fatal(problem);
} else {
  // let the loading text paint before the (synchronous) world generation
  requestAnimationFrame(() =>
    setTimeout(() => {
      try {
        const game = new Game(document.getElementById('stage')!);
        // Debug/test hook: only in dev server and the dedicated e2e build. Statically removed from the
        // public production build (verified by scripts/check-public-build.mjs).
        if (import.meta.env.DEV || import.meta.env.VITE_DD_DEBUG === 'true') window.__DD__ = game;
        else void game;
        console.info(`DEAD DISTRICT v${VERSION}`);
      } catch (e) {
        console.error(e);
        fatal('Failed to start: ' + (e instanceof Error ? e.message : String(e)));
      }
    }, 0),
  );
}
