// CF Access JWT validator.
// CF Access signs a JWT with a short-lived key and puts it in the
// Cf-Access-Jwt-Assertion header. We validate signature against the
// JWKs endpoint, check the audience (AUD) matches our app, and extract
// the email claim.
//
// Docs: https://developers.cloudflare.com/cloudflare-one/identity/authorization-cookie/validating-json/

var jwtLib;
try {
  jwtLib = require('jsonwebtoken');
} catch (err) {
  console.warn('[cf-access] jsonwebtoken not installed - install it for prod');
}
var jwksClient;
try {
  jwksClient = require('jwks-rsa');
} catch (err) {
  console.warn('[cf-access] jwks-rsa not installed - install it for prod');
}

var TEAM = process.env.CF_ACCESS_TEAM_DOMAIN || null;       // e.g. "acme" for acme.cloudflareaccess.com
var AUD = process.env.CF_ACCESS_AUD || null;                // per-app AUD tag from Zero Trust
var DEV_BYPASS_EMAIL = process.env.CF_ACCESS_DEV_BYPASS_EMAIL || null;

var jwksCache = null;
function getJwks() {
  if (!TEAM) return null;
  if (jwksCache) return jwksCache;
  if (!jwksClient) return null;
  jwksCache = jwksClient({
    jwksUri: 'https://' + TEAM + '.cloudflareaccess.com/cdn-cgi/access/certs',
    cache: true,
    cacheMaxAge: 6 * 60 * 60 * 1000, // 6 hours
    rateLimit: true,
    jwksRequestsPerMinute: 10
  });
  return jwksCache;
}

function getKey(header, cb) {
  var client = getJwks();
  if (!client) return cb(new Error('jwks client not available'));
  client.getSigningKey(header.kid, function (err, key) {
    if (err) return cb(err);
    var signing = key.getPublicKey();
    cb(null, signing);
  });
}

/**
 * Express middleware that requires a valid CF Access JWT.
 * On success attaches req.cfAccess = { email, identity, iss, aud, exp }.
 */
function requireCfAccess(req, res, next) {
  // Local dev bypass: set CF_ACCESS_DEV_BYPASS_EMAIL to simulate an
  // authenticated user without Cloudflare in front. NEVER set this in prod.
  if (DEV_BYPASS_EMAIL) {
    req.cfAccess = {
      email: DEV_BYPASS_EMAIL,
      identity: DEV_BYPASS_EMAIL,
      dev_bypass: true
    };
    return next();
  }

  if (!TEAM || !AUD) {
    return res.status(500).json({
      error: 'cf_access_not_configured',
      message: 'Set CF_ACCESS_TEAM_DOMAIN and CF_ACCESS_AUD env vars on the server'
    });
  }
  if (!jwtLib || !jwksClient) {
    return res.status(500).json({
      error: 'cf_access_deps_missing',
      message: 'jsonwebtoken + jwks-rsa are required'
    });
  }

  var token = req.headers['cf-access-jwt-assertion'] ||
              (req.cookies && req.cookies['CF_Authorization']) ||
              null;

  if (!token) {
    return res.status(401).json({
      error: 'cf_access_token_missing',
      message: 'No Cf-Access-Jwt-Assertion header present'
    });
  }

  jwtLib.verify(
    token,
    getKey,
    {
      algorithms: ['RS256'],
      audience: AUD,
      issuer: 'https://' + TEAM + '.cloudflareaccess.com'
    },
    function (err, payload) {
      if (err) {
        console.warn('[cf-access] verify failed:', err.message);
        return res.status(401).json({
          error: 'cf_access_invalid',
          message: 'CF Access token did not validate: ' + err.message
        });
      }
      var email = payload.email || payload.identity || null;
      if (!email) {
        return res.status(401).json({
          error: 'cf_access_no_email',
          message: 'CF Access token missing email claim'
        });
      }
      req.cfAccess = {
        email: String(email).toLowerCase(),
        identity: payload.identity || email,
        iss: payload.iss,
        aud: payload.aud,
        exp: payload.exp
      };
      next();
    }
  );
}

module.exports = { requireCfAccess };
