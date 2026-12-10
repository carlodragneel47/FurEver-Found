// The photo adjuster: before a pet photo or a profile photo is uploaded, the
// member moves it and makes it bigger or smaller inside a square frame, and
// only what is inside the frame is kept. Used by the Post a pet form and the
// Profile page.
//
//   const file = await adjustPhoto(fileOrUrl, { kind: 'pet' });
//     → a square JPG File, or null when the member cancelled.
//   await adjustPhoto(file, { kind: 'avatar', name, current, onSave });
//     → a second step shows the result next to the current picture, and
//       onSave(file) uploads it once the member confirms.
import { $, $$, esc } from './dom.js';
import { icon } from './icons.js';
import { avatar } from './components.js';
import { modal, busy, errorBox } from './ui.js';

const STAGE = 840;       // pixels drawn in the frame (CSS scales it to fit)
const WORK = 1400;       // longest side of the copy used while adjusting, so large photos move smoothly
const MAX_ZOOM = 4;
const OUTPUT = { pet: 1200, avatar: 512 }; // longest side of the saved photo

const CANNOT_OPEN = 'That file could not be opened as a picture. Please choose a JPG, PNG or WebP photo.';

// Loads a File, or the address of a photo already on the site, as an image.
// The browser turns sideways phone photos upright by itself.
async function loadImage(source) {
  let blob = source;
  if (typeof source === 'string') {
    try {
      const res = await fetch(source);
      if (!res.ok) throw new Error();
      blob = await res.blob();
    } catch { throw new Error('The current photo could not be opened. Please choose a photo from your device instead.'); }
  }
  const url = URL.createObjectURL(blob);
  const img = new Image();
  img.src = url;
  try { await img.decode(); } catch { URL.revokeObjectURL(url); throw new Error(CANNOT_OPEN); }
  if (!img.naturalWidth || !img.naturalHeight) { URL.revokeObjectURL(url); throw new Error(CANNOT_OPEN); }
  return { img, w: img.naturalWidth, h: img.naturalHeight, release: () => URL.revokeObjectURL(url) };
}

function newCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h));
  return c;
}

function smooth(canvas) {
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  return ctx;
}

// Where the photo sits in the frame. zoom 1 fills the frame exactly; below 1
// the whole photo fits with space around it. cx, cy: the point of the photo
// (in its own pixels) at the centre of the frame.
function createView(w, h) {
  const short = Math.min(w, h);
  const minZoom = short / Math.max(w, h);
  const view = { w, h, minZoom, zoom: 1, cx: w / 2, cy: h / 2, side: short };
  const limit = (c, size) => (view.side >= size ? size / 2 : Math.min(size - view.side / 2, Math.max(view.side / 2, c)));
  view.settle = () => { view.side = short / view.zoom; view.cx = limit(view.cx, w); view.cy = limit(view.cy, h); };
  // fx, fy: the point of the frame (0 to 1) that stays where it is.
  view.zoomTo = (zoom, fx = 0.5, fy = 0.5) => {
    const x = view.cx + (fx - 0.5) * view.side; const y = view.cy + (fy - 0.5) * view.side;
    view.zoom = Math.min(MAX_ZOOM, Math.max(minZoom, zoom));
    view.side = short / view.zoom;
    view.cx = x - (fx - 0.5) * view.side; view.cy = y - (fy - 0.5) * view.side;
    view.settle();
  };
  // dx, dy: how far the photo moves, as a part of the frame.
  view.move = (dx, dy) => { view.cx -= dx * view.side; view.cy -= dy * view.side; view.settle(); };
  return view;
}

// Draws what the frame shows onto a size × size canvas. `source` is the photo
// at any resolution; `tiny` is a 12px copy, stretched as a soft background
// when the photo does not cover the frame.
function drawFrame(ctx, size, source, view, tiny) {
  const k = size / view.side;
  ctx.fillStyle = '#fff'; // transparent PNGs get a white background
  ctx.fillRect(0, 0, size, size);
  if (view.side > view.w + 0.5 || view.side > view.h + 0.5) {
    ctx.drawImage(tiny, 0, 0, size, size);
    ctx.fillStyle = 'rgba(251, 251, 245, .35)';
    ctx.fillRect(0, 0, size, size);
  }
  ctx.drawImage(source, (view.side / 2 - view.cx) * k, (view.side / 2 - view.cy) * k, view.w * k, view.h * k);
}

async function exportPhoto(photo, view, tiny, kind) {
  // Never larger than the part of the photo being kept, so nothing is blown up.
  const size = Math.max(1, Math.round(Math.min(OUTPUT[kind], view.side)));
  const canvas = newCanvas(size, size);
  drawFrame(smooth(canvas), size, photo.img, view, tiny);
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.88));
  if (!blob) throw new Error('The photo could not be prepared. Please try another photo.');
  return new File([blob], `${kind === 'avatar' ? 'avatar' : 'photo'}.jpg`, { type: 'image/jpeg' });
}

// Dragging (mouse or one finger), pinching, the mouse wheel and the keyboard.
function wireStage(stage, view, changed) {
  const pointers = new Map();
  const at = (e) => { const r = stage.getBoundingClientRect(); return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height }; };
  const pinch = () => {
    const [a, b] = [...pointers.values()];
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) || 0.001 };
  };
  stage.addEventListener('pointerdown', (e) => {
    if (e.button > 0 || pointers.size >= 2) return;
    stage.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, at(e));
    stage.classList.add('dragging');
  });
  stage.addEventListener('pointermove', (e) => {
    if (!pointers.has(e.pointerId)) return;
    const now = at(e);
    if (pointers.size === 2) {
      const before = pinch();
      pointers.set(e.pointerId, now);
      const after = pinch();
      view.move(after.x - before.x, after.y - before.y);
      view.zoomTo(view.zoom * (after.d / before.d), after.x, after.y);
    } else {
      const before = pointers.get(e.pointerId);
      pointers.set(e.pointerId, now);
      view.move(now.x - before.x, now.y - before.y);
    }
    changed();
  });
  const up = (e) => { pointers.delete(e.pointerId); if (!pointers.size) stage.classList.remove('dragging'); };
  stage.addEventListener('pointerup', up);
  stage.addEventListener('pointercancel', up);
  stage.addEventListener('wheel', (e) => {
    e.preventDefault();
    const p = at(e);
    view.zoomTo(view.zoom * Math.exp(-Math.max(-100, Math.min(100, e.deltaY)) * 0.002), p.x, p.y);
    changed();
  }, { passive: false });
  const KEYS = { ArrowLeft: [-0.03, 0], ArrowRight: [0.03, 0], ArrowUp: [0, -0.03], ArrowDown: [0, 0.03] };
  stage.addEventListener('keydown', (e) => {
    if (KEYS[e.key]) view.move(...KEYS[e.key]);
    else if (e.key === '+' || e.key === '=') view.zoomTo(view.zoom * 1.08);
    else if (e.key === '-') view.zoomTo(view.zoom / 1.08);
    else return;
    e.preventDefault();
    changed();
  });
}

const adjustBody = (kind, view) => `<div class="photo-editor" data-step="adjust">
  <div class="photo-stage photo-stage-${kind}" data-stage tabindex="0" role="application" aria-label="Photo. Use the arrow keys to move it, and plus or minus to change its size.">
    <canvas width="${STAGE}" height="${STAGE}" data-canvas></canvas><span class="photo-frame" aria-hidden="true"></span>
  </div>
  <p class="hint photo-hint">Drag the photo to move it. Use the slider, the mouse wheel or two fingers to change its size.${kind === 'pet' ? ' Browse Pets cards show the part between the dashed lines.' : ''}</p>
  <div class="photo-zoom">${icon('image')}<input type="range" data-zoom min="0" max="100" step="0.5" aria-label="Photo size">${icon('image', 'icon-lg')}</div>
  ${view.minZoom < 0.98 ? `<div class="photo-fit"><button type="button" class="btn btn-soft btn-sm" data-fit="min">Show whole photo</button><button type="button" class="btn btn-soft btn-sm" data-fit="1">Fill the frame</button></div>` : ''}
  ${kind === 'pet' ? `<div class="photo-previews"><span class="label">How it will look in Browse Pets</span><canvas width="320" height="240" data-card aria-hidden="true"></canvas></div>` : ''}
</div>`;

// Step 2 for a profile photo: the result at the sizes the site shows it.
const confirmBody = (url, { name, current }) => `<div class="photo-confirm" data-step="confirm">
  <p>Do you want to use this as your profile photo?</p>
  <div class="photo-compare">
    <figure>${avatar(name, 'avatar-photo', current || null)}<figcaption>${current ? 'Current photo' : 'No photo yet'}</figcaption></figure>
    <span class="photo-arrow">${icon('arrow-right')}</span>
    <figure>${avatar(name, 'avatar-photo', url)}<figcaption><b>New photo</b></figcaption></figure>
  </div>
  <div class="photo-small">${avatar(name, 'avatar-sm', url)}<span><b>${esc(name)}</b><span class="small muted">How it looks in messages and lists</span></span></div>
  ${current ? '<p class="small muted">Your current photo is deleted when you save the new one.</p>' : ''}
</div>`;

// kind: 'pet' or 'avatar'. With onSave, a confirm step comes before it.
export async function adjustPhoto(source, { kind = 'pet', name = '', current = null, onSave = null } = {}) {
  const photo = await loadImage(source);
  const shrink = Math.min(1, WORK / Math.max(photo.w, photo.h));
  const work = newCanvas(photo.w * shrink, photo.h * shrink);
  smooth(work).drawImage(photo.img, 0, 0, work.width, work.height);
  const tiny = newCanvas(12, 12);
  smooth(tiny).drawImage(work, 0, 0, 12, 12);
  const view = createView(photo.w, photo.h);

  return new Promise((resolve) => {
    let result = null;
    let file = null;        // what the confirm step is showing
    let resultUrl = null;
    const dlg = modal({
      title: 'Adjust photo',
      size: 'sm photo-dialog',
      body: `<div data-msg aria-live="polite"></div>${adjustBody(kind, view)}<div data-confirm-host hidden></div>`,
      foot: '<button type="button" class="btn btn-soft" data-back></button><button type="button" class="btn btn-primary" data-next></button>',
    });
    const step1 = $('[data-step="adjust"]', dlg);
    const host = $('[data-confirm-host]', dlg);
    const stage = $('[data-stage]', dlg);
    const ctx = smooth($('[data-canvas]', dlg));
    const card = $('[data-card]', dlg);
    const slider = $('[data-zoom]', dlg);
    const back = $('[data-back]', dlg);
    const next = $('[data-next]', dlg);
    const say = (err) => { $('[data-msg]', dlg).innerHTML = err ? errorBox(err) : ''; };

    // The slider moves evenly from the whole photo to the largest size.
    const range = Math.log(MAX_ZOOM / view.minZoom);
    let queued = false;
    const changed = () => {
      slider.value = String((Math.log(view.zoom / view.minZoom) / range) * 100);
      slider.setAttribute('aria-valuetext', `${Math.round(view.zoom * 100)}%`);
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => {
        queued = false;
        drawFrame(ctx, STAGE, work, view, tiny);
        // Cards are 4:3, so they show the middle of the square.
        if (card) smooth(card).drawImage(ctx.canvas, 0, STAGE / 8, STAGE, STAGE * 0.75, 0, 0, card.width, card.height);
      });
    };
    wireStage(stage, view, changed);
    slider.addEventListener('input', () => { view.zoomTo(view.minZoom * Math.exp((Number(slider.value) / 100) * range)); changed(); });
    $$('[data-fit]', dlg).forEach((b) => b.addEventListener('click', () => { view.zoomTo(b.dataset.fit === 'min' ? view.minZoom : 1); changed(); }));

    function showStep(confirming) {
      step1.hidden = confirming;
      host.hidden = !confirming;
      $('.dlg-head h3', dlg).textContent = confirming ? 'Confirm your new photo' : kind === 'avatar' ? 'Adjust your profile photo' : 'Adjust the photo';
      back.textContent = confirming ? 'Go back' : 'Cancel';
      next.innerHTML = confirming ? `${icon('check')}Yes, save photo` : onSave ? `Next${icon('arrow-right')}` : `${icon('check')}Use this photo`;
      say(null);
      dlg.scrollTop = 0;
    }

    back.addEventListener('click', () => { if (step1.hidden) showStep(false); else dlg.close(); });
    next.addEventListener('click', () => busy(next, async () => {
      back.disabled = true; // not while a photo is being saved
      try {
        if (!step1.hidden) {
          file = await exportPhoto(photo, view, tiny, kind);
          if (!onSave) { result = file; dlg.close(); return; }
          if (resultUrl) URL.revokeObjectURL(resultUrl);
          resultUrl = URL.createObjectURL(file);
          host.innerHTML = confirmBody(resultUrl, { name, current });
          showStep(true);
        } else {
          say(null);
          await onSave(file);
          result = file;
          dlg.close();
        }
      } catch (err) { say(err); } finally { back.disabled = false; }
    }));
    dlg.addEventListener('close', () => {
      photo.release();
      if (resultUrl) URL.revokeObjectURL(resultUrl);
      resolve(result);
    });

    showStep(false);
    view.settle();
    changed();
    stage.focus({ preventScroll: true });
  });
}
