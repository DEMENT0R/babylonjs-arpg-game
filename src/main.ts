import './styles.css';
import { Game } from './game/game';
import { SettingsStore } from './core/settings';

const canvas = document.getElementById('renderCanvas');
if (!(canvas instanceof HTMLCanvasElement)) throw new Error('renderCanvas not found');

const settings = new SettingsStore();
const game = new Game(canvas, settings);
game.render.start((dt) => game.frame(dt));

const rotateHint = document.getElementById('rotate-hint');
rotateHint?.classList.remove('hidden');

// Небольшая отладочная ручка для консоли браузера.
interface WindowWithGame extends Window {
  __riftline?: Game;
}
(window as WindowWithGame).__riftline = game;
