import './styles.css';
import { Game } from './game/game';
import { SettingsStore } from './core/settings';

const canvas = document.getElementById('renderCanvas');
if (!(canvas instanceof HTMLCanvasElement)) throw new Error('renderCanvas not found');

const settings = new SettingsStore();
const game = new Game(canvas, settings);
void game
  .init()
  .then(() => {
    game.render.start((dt) => game.frame(dt));
  })
  .catch((err) => {
    console.error('[main] ошибка запуска игры', err);
    if (!game.zone) game.loadTitleBackdrop();
    game.render.start((dt) => game.frame(dt));
  });

const rotateHint = document.getElementById('rotate-hint');
rotateHint?.classList.remove('hidden');

// Небольшая отладочная ручка для консоли браузера.
interface WindowWithGame extends Window {
  __riftline?: Game;
}
(window as WindowWithGame).__riftline = game;
