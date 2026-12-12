import './ui/styles.css';
import { Game } from './game/Game';
import { VERSION } from './config';

function webglAvailable(): boolean {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch {
    return false;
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

if (!webglAvailable()) {
  fatal('WebGL is not available on this device/browser. DEAD DISTRICT needs WebGL to run.');
} else {
  // let the loading text paint before the (synchronous) world generation
  requestAnimationFrame(() =>
    setTimeout(() => {
      try {
        const game = new Game(document.getElementById('stage')!);
        // Exposed for automated browser tests and in-field debugging (single-player, no secrets).
        window.__DD__ = game;
        console.info(`DEAD DISTRICT v${VERSION}`);
      } catch (e) {
        console.error(e);
        fatal('Failed to start: ' + (e instanceof Error ? e.message : String(e)));
      }
    }, 0),
  );
}
