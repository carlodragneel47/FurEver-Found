// Rehome a Pet (website): how posting works, the listing rules, and pets that
// recently found a home.
import { $ } from '../core/dom.js';
import { api } from '../core/api.js';
import { initPublic } from '../core/layout.js';
import { petCard } from '../core/components.js';
import { skeletonCards, emptyState } from '../core/ui.js';
import { onLiveChange } from '../core/live.js';

const list = $('#adopted');
list.innerHTML = skeletonCards(3);
await initPublic('rehome');

async function load() {
  try {
    const { pets } = await api('/pets?status=adopted');
    list.innerHTML = pets.length
      ? pets.slice(0, 6).map((p) => petCard(p, { showStatus: true })).join('')
      : `<div class="card full">${emptyState({ ic: 'heart-handshake', title: 'The first happy ending is yet to come', text: 'Adopted pets will appear here.' })}</div>`;
  } catch {
    // Optional section: hide it rather than show an error.
    $('#homes-title')?.closest('section')?.remove();
  }
}

await load();
onLiveChange(load);
