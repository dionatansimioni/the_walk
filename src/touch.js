// Controles de toque (celular/tablet): joystick flutuante à esquerda, arrastar à direita para olhar e botões de ação.
// A lógica numérica (zona morta, curva do joystick, sensibilidade do olhar) é pura e testável; a interface é montada por DOM.

/** Converte o deslocamento do dedo (px) em comando de caminhada. `radius` = curso máximo do joystick. */
import { t } from './i18n.js';

export function joystickVector(dx, dy, radius = 56, dead = 0.14) {
  const len = Math.hypot(dx, dy);
  let m = Math.min(1, len / radius);
  if (m < dead) return { fwd: 0, strafe: 0, mag: 0, kx: 0, ky: 0 };
  m = (m - dead) / (1 - dead);
  m = m * m * (3 - 2 * m);                                  // curva suave: controle fino perto do centro
  const ux = dx / len, uy = dy / len;
  return { fwd: -uy * m, strafe: ux * m, mag: m, kx: ux * Math.min(len, radius), ky: uy * Math.min(len, radius) };
}

/** Deslocamento do dedo à direita → variação de yaw/pitch (rad). Arrastar para a direita gira para a direita. */
export function lookDelta(dx, dy, sens = 0.0042) { return { yaw: -dx * sens, pitch: -dy * sens }; }

/** O aparelho tem tela de toque como entrada principal? (`?touch=1`/`?touch=0` força.) */
export function isTouchDevice(win = globalThis) {
  const q = new URLSearchParams(win.location?.search || '').get('touch');
  if (q === '1') return true; if (q === '0') return false;
  const mm = win.matchMedia?.bind(win);
  if (mm && mm('(pointer: fine)').matches && mm('(hover: hover)').matches) return false;
  return !!(mm && mm('(pointer: coarse)').matches) || (win.navigator?.maxTouchPoints || 0) > 0;
}

const CSS = `
#tc { position: fixed; inset: 0; z-index: 5; pointer-events: none; display: none; -webkit-user-select: none; user-select: none; touch-action: none; }
#tc.on { display: block; }
#tc .zone { position: absolute; top: 0; bottom: 0; pointer-events: auto; touch-action: none; }
#tc .zl { left: 0; width: 42%; } #tc .zr { right: 0; width: 58%; }
#tc .stick { position: absolute; width: 124px; height: 124px; margin: -62px 0 0 -62px; border-radius: 50%; border: 2px solid rgba(255,255,255,.28); background: rgba(255,255,255,.06); backdrop-filter: blur(3px); opacity: .55; transition: opacity .2s; }
#tc .stick i { position: absolute; left: 50%; top: 50%; width: 54px; height: 54px; margin: -27px 0 0 -27px; border-radius: 50%; background: rgba(255,255,255,.32); border: 1px solid rgba(255,255,255,.5); }
#tc .stick.act { opacity: 1; }
#tc .btns { position: absolute; right: max(14px, env(safe-area-inset-right)); bottom: max(18px, env(safe-area-inset-bottom)); display: grid; grid-template-columns: repeat(2, 52px); gap: 10px; pointer-events: none; }
#tc .btn { pointer-events: auto; width: 52px; height: 52px; border-radius: 50%; padding: 0; display: grid; place-items: center; font-size: 11px; font-weight: 600; letter-spacing: .02em; color: var(--fg); background: rgba(14,18,26,.55); border: 1px solid rgba(255,255,255,.25); backdrop-filter: blur(8px); box-shadow: none; touch-action: none; }
#tc .btn.on { background: var(--accent); color: #1a1408; }
#tc .btn[hidden] { display: none; }
#tc .menu { position: absolute; left: max(14px, env(safe-area-inset-left)); top: max(14px, env(safe-area-inset-top)); width: 44px; height: 44px; }
`;

/**
 * Monta os controles. `api` recebe as ações: { look(yaw,pitch), key(code,down), press(name), menu(), isFlying() }.
 * Estado analógico lido por quadro em `.fwd`, `.strafe`, `.run`.
 */
export class TouchControls {
  constructor(api, root = document.body) {
    this.api = api; this.fwd = 0; this.strafe = 0; this.run = false; this.enabled = false;
    const st = document.createElement('style'); st.textContent = CSS; document.head.append(st);
    const el = this.el = document.createElement('div'); el.id = 'tc';
    el.innerHTML = `<div class="zone zl"><div class="stick"><i></i></div></div><div class="zone zr"></div>
      <button class="btn menu" data-a="menu" aria-label="${t('tMenu')}">☰</button>
      <div class="btns">
        <button class="btn" data-a="up" hidden aria-label="${t('tUp')}">▲</button><button class="btn" data-a="down" hidden aria-label="${t('tDown')}">▼</button>
        <button class="btn" data-a="run" aria-label="${t('tRun')}">${t('tRun')}</button><button class="btn" data-a="fly" aria-label="${t('tFly')}">${t('tFly')}</button>
        <button class="btn" data-a="view" aria-label="${t('tView')}">${t('tView')}</button><button class="btn" data-a="weather" aria-label="${t('tWeather')}">${t('tWeather')}</button>
      </div>`;
    root.append(el);
    this.stick = el.querySelector('.stick'); this.thumb = this.stick.firstElementChild;
    this.stick.style.left = '90px'; this.stick.style.bottom = ''; this.stick.style.top = 'calc(100% - 160px)';
    this.bindStick(el.querySelector('.zl')); this.bindLook(el.querySelector('.zr')); this.bindButtons();
  }
  show(on) { this.enabled = on; this.el.classList.toggle('on', on); if (!on) { this.fwd = this.strafe = 0; this.api.key('KeyE', false); this.api.key('KeyQ', false); } }
  /** Mostra os botões de subir/descer só no voo. */
  setFlying(f) { for (const b of this.el.querySelectorAll('[data-a=up],[data-a=down]')) b.hidden = !f; this.el.querySelector('[data-a=fly]').classList.toggle('on', f); }
  bindStick(zone) {
    let id = null, ox = 0, oy = 0;
    const X = (e) => (this.mapX ? this.mapX(e.clientX) : e.clientX);   // 3D lado a lado: a posição na metade, em coordenadas da interface
    const set = (e) => { const v = joystickVector(X(e) - ox, e.clientY - oy); this.fwd = v.fwd; this.strafe = v.strafe; this.thumb.style.transform = `translate(${v.kx}px,${v.ky}px)`; };
    zone.addEventListener('pointerdown', (e) => {
      if (id !== null) return; id = e.pointerId; zone.setPointerCapture(id); ox = X(e); oy = e.clientY;
      this.stick.style.left = ox + 'px'; this.stick.style.top = oy + 'px'; this.stick.classList.add('act'); set(e); e.preventDefault();
    });
    zone.addEventListener('pointermove', (e) => { if (e.pointerId === id) set(e); });
    const end = (e) => { if (e.pointerId !== id) return; id = null; this.fwd = this.strafe = 0; this.thumb.style.transform = ''; this.stick.classList.remove('act'); this.stick.style.left = '90px'; this.stick.style.top = 'calc(100% - 160px)'; };
    zone.addEventListener('pointerup', end); zone.addEventListener('pointercancel', end);
  }
  bindLook(zone) {
    let id = null, lx = 0, ly = 0;
    zone.addEventListener('pointerdown', (e) => { if (id !== null) return; id = e.pointerId; zone.setPointerCapture(id); lx = e.clientX; ly = e.clientY; e.preventDefault(); });
    zone.addEventListener('pointermove', (e) => {
      if (e.pointerId !== id) return;
      const d = lookDelta(e.clientX - lx, e.clientY - ly); lx = e.clientX; ly = e.clientY; this.api.look(d.yaw, d.pitch);
    });
    const end = (e) => { if (e.pointerId === id) id = null; };
    zone.addEventListener('pointerup', end); zone.addEventListener('pointercancel', end);
  }
  bindButtons() {
    for (const b of this.el.querySelectorAll('[data-a]')) {
      const a = b.dataset.a;
      if (a === 'up' || a === 'down') {                       // segurar
        const code = a === 'up' ? 'KeyE' : 'KeyQ';
        b.addEventListener('pointerdown', (e) => { b.setPointerCapture(e.pointerId); this.api.key(code, true); e.preventDefault(); });
        const up = () => this.api.key(code, false); b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up);
        continue;
      }
      b.addEventListener('click', () => {
        if (a === 'run') { this.run = !this.run; b.classList.toggle('on', this.run); }
        else if (a === 'menu') this.api.menu();
        else this.api.press(a);
      });
    }
  }
}
