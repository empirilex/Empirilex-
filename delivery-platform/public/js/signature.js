// Signature pad (finger / stylus / mouse via Pointer Events) + capture dialog.
import { html, modal, toast, getLocation } from './ui.js';

export class SignaturePad {
  constructor(canvas) {
    this.c = canvas; this.ctx = canvas.getContext('2d'); this.strokes = 0; this.drawing = false;
    this.resize();
    canvas.addEventListener('pointerdown', (e) => this.start(e));
    canvas.addEventListener('pointermove', (e) => this.move(e));
    ['pointerup', 'pointerleave', 'pointercancel'].forEach((t) => canvas.addEventListener(t, () => { this.drawing = false; }));
    this._ro = new ResizeObserver(() => { if (!this.strokes) this.resize(); });
    this._ro.observe(canvas);
  }
  resize() {
    const r = this.c.getBoundingClientRect();
    const dpr = Math.max(1, window.devicePixelRatio || 1);
    this.c.width = Math.max(1, r.width * dpr); this.c.height = Math.max(1, r.height * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    Object.assign(this.ctx, { lineWidth: 2.4, lineCap: 'round', lineJoin: 'round', strokeStyle: '#0f1a52' });
  }
  pos(e) { const r = this.c.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top, p: e.pressure || 0.5 }; }
  start(e) {
    e.preventDefault(); this.c.setPointerCapture(e.pointerId);
    this.drawing = true; this.last = this.pos(e); this.strokes++;
    this.ctx.beginPath(); this.ctx.arc(this.last.x, this.last.y, 1.1, 0, Math.PI * 2); this.ctx.fillStyle = '#0f1a52'; this.ctx.fill();
  }
  move(e) {
    if (!this.drawing) return;
    e.preventDefault();
    const p = this.pos(e);
    this.ctx.lineWidth = e.pointerType === 'pen' ? 1.2 + p.p * 2.6 : 2.4;
    this.ctx.beginPath(); this.ctx.moveTo(this.last.x, this.last.y);
    const mx = (this.last.x + p.x) / 2, my = (this.last.y + p.y) / 2;
    this.ctx.quadraticCurveTo(this.last.x, this.last.y, mx, my); this.ctx.lineTo(p.x, p.y); this.ctx.stroke();
    this.last = p;
  }
  clear() { this.ctx.clearRect(0, 0, this.c.width, this.c.height); this.strokes = 0; }
  isEmpty() { return this.strokes === 0; }
  /** Trimmed, size-limited PNG data URL. */
  toDataURL() {
    const { width: w, height: h } = this.c;
    const data = this.ctx.getImageData(0, 0, w, h).data;
    let x0 = w, y0 = h, x1 = 0, y1 = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (data[(y * w + x) * 4 + 3]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    const pad = 8; x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(w, x1 + pad); y1 = Math.min(h, y1 + pad);
    const scale = Math.min(1, 600 / (x1 - x0), 200 / (y1 - y0));
    const out = Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round((x1 - x0) * scale)), height: Math.max(1, Math.round((y1 - y0) * scale)) });
    out.getContext('2d').drawImage(this.c, x0, y0, x1 - x0, y1 - y0, 0, 0, out.width, out.height);
    return out.toDataURL('image/png');
  }
  destroy() { this._ro.disconnect(); }
}

/**
 * Open the signing dialog for one party. `submit(payload)` performs the API call.
 * Resolves true when signed.
 */
export function openSignDialog({ party, cfg, shipmentNumber, defaultName = '', submit }) {
  return new Promise((resolve) => {
    let pad; let signed = false;
    const m = modal({
      title: `${cfg.label} signature`,
      body: html`<form class="sign-form">
        <p class="muted small">Shipment <b>${shipmentNumber}</b>${cfg.mode === 'optional' ? ' · optional' : ''}</p>
        ${cfg.statement ? html`<p class="statement">${cfg.statement}</p>` : ''}
        <label class="field"><span>Printed name *</span><input class="input" name="signer_name" required autocomplete="name" value="${defaultName}"></label>
        <div class="sign-area"><canvas aria-label="Signature area"></canvas><span class="sign-hint">Sign here</span><div class="sign-line"></div></div>
        <div class="row-between"><button type="button" class="btn btn-ghost btn-sm" data-clear>Clear</button><span class="muted small">Date &amp; time are recorded automatically</span></div>
        ${party === 'receiver' ? html`<label class="field"><span>Exceptions / remarks (shortage, damage)</span><textarea class="input" name="remarks" rows="2" placeholder="Leave blank if received in good condition"></textarea></label>` : ''}
        <div class="modal-actions"><button type="button" class="btn" data-close>Cancel</button><button class="btn btn-primary btn-lg" type="submit">Confirm signature</button></div>
      </form>`,
      onClose: () => { pad?.destroy(); resolve(signed); },
    });
    const canvas = m.el.querySelector('canvas');
    const hint = m.el.querySelector('.sign-hint');
    requestAnimationFrame(() => { pad = new SignaturePad(canvas); canvas.addEventListener('pointerdown', () => hint.classList.add('hide')); });
    m.el.querySelector('[data-clear]').onclick = () => { pad.clear(); hint.classList.remove('hide'); };
    m.el.querySelector('form').onsubmit = async (e) => {
      e.preventDefault();
      const f = e.target;
      if (pad.isEmpty()) return toast('Please sign in the box.', 'err');
      const btn = f.querySelector('[type=submit]'); btn.disabled = true; btn.textContent = 'Saving…';
      const loc = await getLocation(2500);
      try {
        await submit({ party, signer_name: f.signer_name.value, remarks: f.remarks?.value || '', image: pad.toDataURL(), ...(loc || {}) });
        signed = true; toast(`${cfg.label} signature saved`); m.close();
      } catch (err) { toast(err.message, 'err'); btn.disabled = false; btn.textContent = 'Confirm signature'; }
    };
  });
}
