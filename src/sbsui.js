// Modo 3D lado a lado (metade): tudo o que se lê sobre a cena (HUD, avisos, convite do banco, cartões, benchmark, controles
// de toque) aparece uma vez em cada metade, na profundidade da tela, comprimido à metade da largura como a imagem.
// A metade esquerda é a própria interface (#ui, comprimida pelo CSS de body.sbs); a direita (#ui2) é um espelho vivo dela:
// cada mudança no original é repetida no mesmo nó do espelho, e cliques, toques e escolhas feitos no espelho vão para o
// elemento original. Fora do modo lado a lado nada disto roda (#ui tem display: contents e a página é a de sempre).

const pathOf = (node, root) => { const p = []; for (let n = node; n !== root; n = n.parentNode) { if (!n?.parentNode) return null; p.unshift(Array.prototype.indexOf.call(n.parentNode.childNodes, n)); } return p; };
const nodeAt = (root, p) => { if (!p) return null; let n = root; for (const i of p) { n = n?.childNodes[i]; if (!n) return null; } return n; };

export class SbsMirror {
  constructor(src, dst) {
    this.src = src; this.dst = dst; this.on = false;
    this.mo = new MutationObserver((ms) => this.apply(ms));
    // Valores escolhidos pela pessoa no original (sem mutação de atributo) também vão para o espelho.
    src.addEventListener('change', (e) => { if (this.on && e.target.matches?.('select')) { const c = this.twin(e.target, src, dst); if (c) c.value = e.target.value; } });
    // Espelho → original. pointerdown vai com o mesmo ponteiro: o original o captura e recebe o resto do gesto direto.
    dst.addEventListener('pointerdown', (e) => {
      const o = this.twin(e.target, dst, src); if (!o) return;
      o.dispatchEvent(new PointerEvent('pointerdown', { pointerId: e.pointerId, pointerType: e.pointerType, isPrimary: e.isPrimary, clientX: e.clientX, clientY: e.clientY,
        button: e.button, buttons: e.buttons, bubbles: true, cancelable: true }));
      if (e.target.closest('#tc')) e.preventDefault();
    }, true);
    dst.addEventListener('click', (e) => {
      const el = e.target.closest('button, a, label, summary, [role="button"]'); if (!el) return;
      const o = this.twin(el, dst, src); if (!o) return;
      e.preventDefault(); e.stopPropagation(); o.click();
    }, true);
    dst.addEventListener('change', (e) => {
      const o = this.twin(e.target, dst, src); if (!o || !('value' in o)) return;
      o.value = e.target.value; o.dispatchEvent(new Event('change', { bubbles: true }));
    }, true);
  }

  /** Nó correspondente na outra árvore (mesmo caminho de índices). */
  twin(node, from, to) { return from.contains(node) ? nodeAt(to, pathOf(node, from)) : null; }

  set(on) {
    if (on === this.on) return;
    this.on = on;
    document.body.classList.toggle('sbs', on);
    this.dst.hidden = !on;
    if (on) { this.full(); this.mo.observe(this.src, { subtree: true, childList: true, attributes: true, characterData: true }); this.tick(); }
    else { this.mo.disconnect(); this.dst.replaceChildren(); }
  }

  full() {
    this.dst.replaceChildren(...[...this.src.childNodes].map((n) => n.cloneNode(true)));
    this.syncLive();
  }

  /** Valores que não são atributos: seleção dos <select>, rolagem dos cartões e o conteúdo dos <canvas> (gráfico do benchmark). */
  syncLive() {
    const s = this.src.querySelectorAll('select, canvas, .card'), d = this.dst.querySelectorAll('select, canvas, .card');
    if (s.length !== d.length) return;
    s.forEach((a, i) => {
      const b = d[i];
      if (a.tagName === 'SELECT') b.value = a.value;
      else if (a.tagName !== 'CANVAS') { if (b.scrollTop !== a.scrollTop) b.scrollTop = a.scrollTop; }
      else if (a.width && a.offsetParent !== null) {
        if (b.width !== a.width || b.height !== a.height) { b.width = a.width; b.height = a.height; }
        const c = b.getContext('2d'); c.clearRect(0, 0, b.width, b.height); c.drawImage(a, 0, 0);
      }
    });
  }

  apply(ms) {
    for (const m of ms) {
      if (!this.src.contains(m.target)) continue;   // nó já removido: a mutação do pai cobre
      const c = this.twin(m.target, this.src, this.dst);
      if (!c) { this.full(); return; }
      if (m.type === 'attributes') {
        const v = m.target.getAttribute(m.attributeName);
        if (v === null) c.removeAttribute(m.attributeName); else c.setAttribute(m.attributeName, v);
      } else if (m.type === 'characterData') c.data = m.target.data;
      else c.replaceChildren(...[...m.target.childNodes].map((n) => n.cloneNode(true)));
    }
  }

  tick() {
    if (!this.on) return;
    this.syncLive();
    requestAnimationFrame(() => this.tick());
  }
}
