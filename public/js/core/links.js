// Addresses of the pages shared by the website and the member dashboard.
// The same page script runs in both places, so links are built for the area
// the page is in: the website for guests (/pets) or the dashboard (/account/pets).
const AREA = document.body.dataset.portal || null; // 'account' | null
const BASE = AREA ? `/${AREA}` : '';

export const area = AREA;
export const inPortal = AREA !== null;

export const links = {
  home: () => `${BASE}/`,
  pets: (query = '') => `${BASE}/pets${query}`,
  pet: (id) => `${BASE}/pet?id=${encodeURIComponent(id)}`,
  match: () => `${BASE}/match`,
  rules: () => `${BASE}/rules`,
  applications: () => '/account/applications',
  listings: (query = '') => `/account/listings${query}`,
  requests: (query = '') => `/account/requests${query}`,
};
