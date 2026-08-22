require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');
const session = require('express-session');
const SQLiteStore = require('connect-sqlite3')(session);

const clientsRouter = require('./routes/clients');
const invoicesRouter = require('./routes/invoices');
const settingsRouter = require('./routes/settings');
const remindersRouter = require('./routes/reminders');
const lineItemsRouter = require('./routes/line-items');
const backupRouter = require('./routes/backup');
const authRouter = require('./routes/auth');
const usersRouter = require('./routes/users');
const { requireLogin, requireAdmin, requireUser } = require('./middleware/auth');
const { startCron } = require('./services/cron');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());

// Session middleware
app.use(session({
  store: new SQLiteStore({ db: 'sessions.db', dir: DATA_DIR }),
  secret: process.env.SESSION_SECRET || 'invosis-secret-change-me-in-production',
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    maxAge: 7 * 24 * 60 * 60 * 1000 // 7 days
  }
}));

// Public pages (no auth required) — served before requireLogin
// login.html and setup.html are served as static files

// Auth routes — public (no requireLogin)
app.use('/api/auth', authRouter);

// All other API routes require login
app.use('/api/clients', requireLogin, requireUser, clientsRouter);
app.use('/api/invoices', requireLogin, requireUser, invoicesRouter);
app.use('/api/settings', requireLogin, requireUser, settingsRouter);
app.use('/api/reminders', requireLogin, requireUser, remindersRouter);
app.use('/api/line-items', requireLogin, requireUser, lineItemsRouter);
app.use('/api/backup', requireLogin, requireUser, backupRouter);
app.use('/api/users', requireLogin, requireAdmin, usersRouter);

app.get('/api/health', (req, res) => res.json({ ok: true, time: new Date().toISOString() }));

// Protected HTML pages — redirect to login if not authenticated
app.get('/users.html', requireLogin, requireAdmin, (req, res, next) => next());

const protectedUserPages = ['/index.html', '/clients.html', '/invoice-form.html', '/settings.html', '/help.html'];
protectedUserPages.forEach(page => {
  app.get(page, requireLogin, requireUser, (req, res, next) => next());
});

// Static files served after auth checks
app.use(express.static(path.join(__dirname, '..', 'public')));

// Root redirect
app.get('/', (req, res) => {
  if (req.session && req.session.userId) {
    if (req.session.role === 'admin') return res.redirect('/users.html');
    return res.redirect('/index.html');
  }
  res.redirect('/login.html');
});

app.listen(PORT, () => {
  console.log(`Invosis listening on http://localhost:${PORT}`);
  startCron();
});
