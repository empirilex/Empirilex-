'use strict';
const express = require('express');
const path = require('node:path');
const { requireAuth } = require('./auth');

function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 'loopback');
  app.use(express.json({ limit: '15mb' }));
  app.use((req, res, next) => {
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    next();
  });

  // Public API (no session): presets, sign-up, login, secure share links
  app.use('/api', require('./routes/auth'));
  app.use('/api', require('./routes/public'));

  // Authenticated, tenant-scoped API
  app.use('/api', requireAuth);
  app.use('/api', require('./routes/company'));
  app.use('/api', require('./routes/shipments').router);
  app.use('/api', require('./routes/reports'));
  app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

  app.use(express.static(path.join(__dirname, '..', 'public'), { index: 'index.html', maxAge: '1h' }));

  // Errors → JSON
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    const status = err.status || err.statusCode || 500;
    if (status >= 500) console.error(err);
    res.status(status).json({ error: status >= 500 ? 'Something went wrong. Please try again.' : err.message });
  });
  return app;
}

if (require.main === module) {
  const port = Number(process.env.PORT) || 3000;
  createApp().listen(port, () => console.log(`ShipDesk running on http://localhost:${port}`));
}

module.exports = { createApp };
