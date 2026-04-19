var express = require('express');
var path = require('path');
var pkg = require('./package.json');

var app = express();
var PORT = process.env.PORT || 8080;

app.use(express.json({ limit: '1mb' }));

// health check for Railway + uptime pings
app.get('/api/health', function (req, res) {
  res.json({
    status: 'ok',
    version: pkg.version,
    name: pkg.name,
    uptime: process.uptime()
  });
});

// expose safe public config to the SPA
// (Supabase anon key is meant to be public; RLS does the actual protection)
app.get('/api/config', function (req, res) {
  res.json({
    supabaseUrl: process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || '',
    supabaseAnonKey: process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY || '',
    appName: 'LiftCast',
    version: pkg.version
  });
});

// static frontend
var DIST_DIR = path.join(__dirname, 'dist');
app.use(express.static(DIST_DIR, {
  maxAge: '1h',
  setHeaders: function (res, filePath) {
    if (filePath.endsWith('index.html')) {
      res.setHeader('Cache-Control', 'no-cache');
    }
  }
}));

// SPA fallback - any non-api route gets the index.html
app.get(/^\/(?!api\/).*/, function (req, res) {
  res.sendFile(path.join(DIST_DIR, 'index.html'));
});

app.listen(PORT, function () {
  console.log('LiftCast v' + pkg.version + ' listening on port ' + PORT);
});
