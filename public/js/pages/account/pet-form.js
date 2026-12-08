// Post a pet / Edit listing dialog, used by My Listings and the pet page.
import { $, $$, esc } from '../../core/dom.js';
import { api } from '../../core/api.js';
import { icon } from '../../core/icons.js';
import { TEMPERAMENTS, cap } from '../../core/format.js';
import { checkForm } from '../../core/validate.js';
import { barangayPicker } from '../../core/barangay-picker.js';
import { modal, toast, busy, errorBox } from '../../core/ui.js';

const BOOL_FIELDS = ['needsYard', 'specialNeeds', 'vaccinated', 'dewormed', 'neutered'];
const MAX_PHOTO_BYTES = 4 * 1024 * 1024;   // same limit as the server (config.uploads.maxBytes)
const MAX_PHOTO_SIDE = 1600;               // pixels; plenty for a listing photo

// Phone photos are often 5 to 12 MB. Large images are resized in the browser
// before uploading, so they fit the limit and upload quickly. Animated GIFs and
// anything the browser cannot draw are sent as they are.
async function shrinkPhoto(file) {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size < 1.5 * 1024 * 1024) return file;
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const scale = Math.min(1, MAX_PHOTO_SIDE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';                 // transparent PNG areas become white, not black
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close?.();
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85));
    if (!blob || blob.size >= file.size) return file;
    return new File([blob], file.name.replace(/\.[^.]+$/, '') + '.jpg', { type: 'image/jpeg' });
  } catch {
    return file;
  }
}
const opt = (pairs, current) => pairs.map(([v, t]) => `<option value="${v}" ${String(current) === v ? 'selected' : ''}>${t}</option>`).join('');
const sw = (name, text, on) => `<label class="switch"><input type="checkbox" name="${name}" ${on ? 'checked' : ''}><span class="track"></span>${text}</label>`;
// A switch in a small card with an icon, a title and a hint (the health checks).
const tile = (name, ic, title, hint, on) => `<label class="switch toggle-tile">
  <span class="tile-top"><span class="ico ico-sm">${icon(ic)}</span><input type="checkbox" name="${name}" ${on ? 'checked' : ''}><span class="track"></span></span>
  <b>${title}</b><span class="tile-hint">${hint}</span></label>`;

const DEFAULTS = { species: 'dog', sex: 'male', ageMonths: 12, size: 'medium', energy: 'moderate', aloneTolerance: 'medium', training: 'none', goodWithKids: 'unknown', goodWithDogs: 'unknown', goodWithCats: 'unknown', healthStatus: 'healthy', temperament: [] };

// pet: the listing to edit, or null to post a new one. `me` pre-fills the
// location of a new listing with the member's address.
export function openPetForm(pet, onSaved, me = null) {
  const d = pet ? { ...pet } : { ...DEFAULTS, location: me?.address || '' };
  const yn = [['unknown', 'Not sure yet'], ['yes', 'Yes'], ['no', 'No']];

  const dlg = modal({
    title: pet ? `Edit ${pet.name}` : 'Post a pet for adoption',
    body: `<form id="pet-form" novalidate>
      <div id="pet-err"></div>
      <h4 style="display:flex;align-items:center;gap:10px;margin-bottom:16px"><span class="ico ico-sm">${icon('paw-print')}</span>About the pet</h4>
      <div class="form-grid">
        <div class="field full"><span class="label">Photo</span>
          <div class="photo-field"><div class="photo-preview" id="photo-preview">${d.photo ? `<img src="${esc(d.photo)}" alt="">` : icon('image', 'icon-lg')}</div>
          <div class="stack-sm"><input type="file" id="f-photo" name="photo" accept="image/jpeg,image/png,image/webp,image/gif"><span class="hint">A clear, recent photo gets more interest. JPG, PNG, WebP or GIF; large phone photos are resized automatically.</span>
          ${d.photo ? '<label class="check small"><input type="checkbox" id="f-remove">Remove current photo</label>' : ''}</div></div></div>
        <div class="field"><label for="f-name">Name</label><input type="text" id="f-name" name="name" required maxlength="80" value="${esc(d.name || '')}"></div>
        <div class="field"><label for="f-breed">Breed <span class="faint">(optional)</span></label><input type="text" id="f-breed" name="breed" maxlength="80" placeholder="Aspin, Puspin, Shih Tzu mix" value="${esc(d.breed || '')}"></div>
        <div class="field"><label for="f-species">Species</label><select id="f-species" name="species">${opt([['dog', 'Dog'], ['cat', 'Cat']], d.species)}</select></div>
        <div class="field"><label for="f-sex">Sex</label><select id="f-sex" name="sex">${opt([['male', 'Male'], ['female', 'Female']], d.sex)}</select></div>
        <div class="field"><label for="f-age-y">Age</label>
          <div class="age-inputs">
            <input type="number" id="f-age-y" name="ageYears" min="0" max="25" step="1" inputmode="numeric" required value="${Math.floor((d.ageMonths ?? 0) / 12)}" aria-describedby="f-age-hint"><span>years</span>
            <input type="number" id="f-age-m" name="ageExtraMonths" min="0" max="11" step="1" inputmode="numeric" required value="${(d.ageMonths ?? 0) % 12}" aria-label="and months" aria-describedby="f-age-hint"><span>months</span>
          </div>
          <span class="hint" id="f-age-hint">For example 2 years and 3 months. For a puppy or kitten, leave years at 0.</span></div>
        <div class="field"><label for="f-size">Size</label><select id="f-size" name="size">${opt([['small', 'Small'], ['medium', 'Medium'], ['large', 'Large']], d.size)}</select></div>
        <div class="field"><label for="f-color">Colour or markings <span class="faint">(optional)</span></label><input type="text" id="f-color" name="color" maxlength="80" value="${esc(d.color || '')}"></div>
        <div class="field"><label for="f-loc">Location</label><input type="text" id="f-loc" name="location" required maxlength="160" placeholder="Barangay, Santa Maria" value="${esc(d.location || '')}"><span class="hint">Barangay and town only. Never your full address.</span></div>
        <div class="field full"><label for="f-desc">Description</label><textarea id="f-desc" name="description" maxlength="3000" placeholder="Personality, daily routine, what they love, and why they need a new home.">${esc(d.description || '')}</textarea></div>
      </div>

      <div class="form-section"><h4><span class="ico ico-sm">${icon('sparkles')}</span>Behaviour and lifestyle <span class="faint small">used by the matching rules</span></h4>
      <div class="form-grid">
        <div class="field"><label for="f-energy">Energy level</label><select id="f-energy" name="energy">${opt([['low', 'Low'], ['moderate', 'Moderate'], ['high', 'High']], d.energy)}</select></div>
        <div class="field"><label for="f-alone">Can be left alone</label><select id="f-alone" name="aloneTolerance">${opt([['low', 'Under 4 hours'], ['medium', '4 to 8 hours'], ['high', '8 hours or more']], d.aloneTolerance)}</select></div>
        <div class="field"><label for="f-training">Training</label><select id="f-training" name="training">${opt([['none', 'Not yet trained'], ['basic', 'Basic commands'], ['trained', 'House trained']], d.training)}</select></div>
        <div class="field"><label for="f-kids">Good with children</label><select id="f-kids" name="goodWithKids">${opt(yn, d.goodWithKids)}</select></div>
        <div class="field"><label for="f-dogs">Good with dogs</label><select id="f-dogs" name="goodWithDogs">${opt(yn, d.goodWithDogs)}</select></div>
        <div class="field"><label for="f-cats">Good with cats</label><select id="f-cats" name="goodWithCats">${opt(yn, d.goodWithCats)}</select></div>
        <div class="field full"><span class="label">Temperament</span><div class="chips">${TEMPERAMENTS.map((t) => `<label class="chip"><input type="checkbox" value="${t}" data-temp ${(d.temperament || []).includes(t) ? 'checked' : ''}><span>${cap(t)}</span></label>`).join('')}</div></div>
        <div class="field">${sw('needsYard', 'Needs a yard', d.needsYard)}</div>
        <div class="field">${sw('specialNeeds', 'Has special needs', d.specialNeeds)}</div>
        <div class="field full"><label for="f-snotes">Special needs notes</label><input type="text" id="f-snotes" name="specialNeedsNotes" maxlength="255" placeholder="Medication, disability or care the adopter should know about" value="${esc(d.specialNeedsNotes || '')}"></div>
      </div></div>

      <div class="form-section"><h4><span class="ico ico-sm ico-success">${icon('stethoscope')}</span>Health <span class="faint small">shown as the health checklist</span></h4>
      <div class="form-grid">
        <div class="field"><label for="f-health">Health status</label><select id="f-health" name="healthStatus">${opt([['healthy', 'Healthy'], ['recovering', 'Recovering'], ['under_treatment', 'Under treatment']], d.healthStatus)}</select></div>
        ${pet ? `<div class="field"><label for="f-status">Listing status</label><select id="f-status" name="status">${opt([['available', 'Available for adoption'], ['adopted', 'Adopted (found a home)']], d.status)}</select></div>` : '<div></div>'}
        <div class="field full"><span class="label">Health checks <span class="faint">(turn on what is true)</span></span>
          <div class="toggle-tiles">
            ${tile('vaccinated', 'syringe', 'Vaccinated', 'Has had the shots for its age', d.vaccinated)}
            ${tile('dewormed', 'pill', 'Dewormed', 'Treated for worms recently', d.dewormed)}
            ${tile('neutered', 'shield-check', 'Spayed or neutered', 'Cannot have a litter', d.neutered)}
          </div>
        </div>
      </div></div>

      ${pet ? '' : `<div class="form-section">
        <label class="check"><input type="checkbox" name="agree" value="true" required>I am not selling this pet or asking for a fee, and the details above are true to the best of my knowledge.</label>
      </div>`}
    </form>`,
    foot: `<button type="button" class="btn btn-soft" data-close>Cancel</button><button type="submit" form="pet-form" class="btn btn-primary" id="pet-save">${icon(pet ? 'check' : 'send')}${pet ? 'Save changes' : 'Post listing'}</button>`,
  });

  const form = $('#pet-form', dlg);
  barangayPicker($('#f-loc', dlg), { suffix: ', Santa Maria' }); // barangay and town only
  $('#f-photo', dlg).addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (file) $('#photo-preview', dlg).innerHTML = `<img src="${URL.createObjectURL(file)}" alt="">`;
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = $('#pet-err', dlg);
    err.innerHTML = '';
    const problem = checkForm(form, {
      name: 'Please enter the pet\'s name.',
      ageYears: 'Please enter the age in whole years, from 0 to 25.',
      ageExtraMonths: 'Please enter the extra months as a whole number from 0 to 11.',
      location: 'Please enter where the pet is (barangay and town).',
      agree: 'Please confirm that you are not selling the pet and the details are true.',
    });
    if (problem) { err.innerHTML = errorBox(problem); err.scrollIntoView({ block: 'nearest' }); return; }
    const fd = new FormData(form);
    // The listing stores the age in months: 2 years and 3 months → 27.
    fd.set('ageMonths', String(Number(fd.get('ageYears')) * 12 + Number(fd.get('ageExtraMonths'))));
    fd.delete('ageYears'); fd.delete('ageExtraMonths');
    BOOL_FIELDS.forEach((f) => fd.set(f, form.elements[f].checked ? 'true' : 'false'));
    fd.set('temperament', $$('[data-temp]:checked', form).map((c) => c.value).join(','));
    if ($('#f-remove', dlg)?.checked) fd.set('removePhoto', 'true');
    await busy($('#pet-save', dlg), async () => {
      try {
        const file = $('#f-photo', dlg).files[0];
        fd.delete('photo');
        if (file) {
          const photo = await shrinkPhoto(file);
          if (photo.size > MAX_PHOTO_BYTES) throw new Error('This photo is larger than 4 MB. Please choose a smaller photo.');
          fd.set('photo', photo, photo.name);
        }
        const { pet: saved } = await api(pet ? '/pets/' + pet.id : '/pets', { method: pet ? 'PUT' : 'POST', form: fd });
        dlg.close();
        toast(pet ? `${saved.name} was updated` : `${saved.name} is now listed for adoption`);
        onSaved?.(saved);
      } catch (ex) {
        err.innerHTML = errorBox(ex);
        err.scrollIntoView({ block: 'nearest' });
      }
    });
  });
}
