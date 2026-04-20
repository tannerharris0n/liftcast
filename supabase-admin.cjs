// Server-side Supabase admin utilities.
// Uses the SERVICE_ROLE key to create/lookup users by email. This key
// MUST NEVER be sent to the client.

var SupabaseClient = require('@supabase/supabase-js');

var SUPABASE_URL = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || null;
var SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || null;
var ANON_KEY = process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY || null;

var admin = null;
function getAdmin() {
  if (admin) return admin;
  if (!SUPABASE_URL || !SERVICE_ROLE_KEY) return null;
  admin = SupabaseClient.createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false }
  });
  return admin;
}

/** Lookup auth user by email. Returns { id, email } or null. */
async function findUserByEmail(email) {
  var a = getAdmin();
  if (!a) return null;
  // admin.listUsers doesn't support filter param directly in all sdk
  // versions; fetch a page and filter client-side. With ~2 household
  // users this is trivially fast; if we ever grow past 50 users we
  // switch to a dedicated RPC.
  var pageNum = 1;
  while (true) {
    var result = await a.auth.admin.listUsers({ page: pageNum, perPage: 100 });
    if (result.error) throw result.error;
    var users = result.data && result.data.users ? result.data.users : [];
    if (users.length === 0) return null;
    var match = users.find(function (u) {
      return u.email && u.email.toLowerCase() === email.toLowerCase();
    });
    if (match) return { id: match.id, email: match.email };
    if (users.length < 100) return null;
    pageNum += 1;
    if (pageNum > 10) return null; // hard cap: 1000 users
  }
}

/** Create an auth user by email. Auto-confirms. Random password. */
async function createUserByEmail(email) {
  var a = getAdmin();
  if (!a) throw new Error('supabase admin client not configured');
  // Supabase requires a password. We make it long and random; the user
  // never sees or uses it because they auth via CF Access, not password.
  var randomPw = 'liftcast-' + Math.random().toString(36).slice(2) +
                 Math.random().toString(36).slice(2) +
                 Date.now().toString(36);
  var result = await a.auth.admin.createUser({
    email: email,
    password: randomPw,
    email_confirm: true,
    app_metadata: { source: 'cf_access_auto_provision' }
  });
  if (result.error) throw result.error;
  return { id: result.data.user.id, email: result.data.user.email };
}

/** Find or create; idempotent. */
async function ensureUser(email) {
  var existing = await findUserByEmail(email);
  if (existing) return existing;
  return await createUserByEmail(email);
}

/**
 * Mint a fresh Supabase session for a given user. Returns
 * { access_token, refresh_token } that the browser can feed into
 * supabase.auth.setSession so all client-side data queries work with
 * the correct auth.uid() context for RLS.
 *
 * We do this by generating a magic link via admin API and extracting
 * the embedded token. This is the standard pattern for "passwordless
 * login by external authentication provider" on Supabase.
 */
async function issueSessionTokens(email) {
  var a = getAdmin();
  if (!a) throw new Error('supabase admin client not configured');

  // generateLink with type=magiclink returns an action_link that
  // contains an OTP. We exchange it server-side for a session.
  var linkResult = await a.auth.admin.generateLink({
    type: 'magiclink',
    email: email
  });
  if (linkResult.error) throw linkResult.error;

  // The hashed token is returned in the response (newer SDKs) under
  // properties.hashed_token. Exchange it via verifyOtp.
  var hashed = linkResult.data && linkResult.data.properties
    ? linkResult.data.properties.hashed_token
    : null;
  if (!hashed) {
    throw new Error('could not extract hashed token from magic link');
  }

  // Use an anon client (not admin) to actually consume the OTP - the
  // admin client has service role which bypasses auth anyway.
  var anon = SupabaseClient.createClient(SUPABASE_URL, ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false }
  });
  var verify = await anon.auth.verifyOtp({
    type: 'magiclink',
    token_hash: hashed
  });
  if (verify.error) throw verify.error;
  var session = verify.data && verify.data.session;
  if (!session) throw new Error('verifyOtp succeeded but returned no session');
  return {
    access_token: session.access_token,
    refresh_token: session.refresh_token,
    expires_in: session.expires_in,
    expires_at: session.expires_at
  };
}

/** Update profile row with email/display_name via RPC. */
async function upsertProfileIdentity(userId, email, displayName) {
  var a = getAdmin();
  if (!a) return null;
  var result = await a.rpc('upsert_profile_identity', {
    p_user_id: userId,
    p_email: email,
    p_display_name: displayName || null
  });
  if (result.error) {
    console.warn('[admin] upsert_profile_identity failed', result.error);
    return null;
  }
  return result.data;
}

function isConfigured() {
  return Boolean(SUPABASE_URL && SERVICE_ROLE_KEY && ANON_KEY);
}

module.exports = {
  getAdmin,
  findUserByEmail,
  createUserByEmail,
  ensureUser,
  issueSessionTokens,
  upsertProfileIdentity,
  isConfigured
};
