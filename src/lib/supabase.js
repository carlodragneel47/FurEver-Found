// Supabase clients. The server uses the project's secret key, so it can read
// and write every table and manage accounts. Never send this key to the
// browser: it stays in .env locally and in Vercel's environment variables.
const { createClient } = require('@supabase/supabase-js');
const { supabase: cfg } = require('../config');

const OPTIONS = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };

function assertConfigured() {
  if (!cfg.url || !cfg.secretKey) {
    throw new Error('Supabase is not configured. Set SUPABASE_URL and SUPABASE_SECRET_KEY (in .env locally, or in the Vercel project settings).');
  }
}

let adminClient = null;
// Shared client for database, storage and account management. Nobody ever
// signs in on this client, so it always acts with the secret key.
function admin() {
  assertConfigured();
  if (!adminClient) adminClient = createClient(cfg.url, cfg.secretKey, OPTIONS);
  return adminClient;
}

// A throwaway client for one sign-in or token refresh. Signing in attaches the
// user's session to a client, so it must never be the shared one.
function freshClient() {
  assertConfigured();
  return createClient(cfg.url, cfg.secretKey, OPTIONS);
}

module.exports = { admin, freshClient, assertConfigured };
