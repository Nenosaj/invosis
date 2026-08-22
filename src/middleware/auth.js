function requireLogin(req, res, next) {
  if (req.session && req.session.userId) return next();
  if (req.originalUrl.startsWith('/api/')) {
    return res.status(401).json({ error: 'Not authenticated' });
  }
  res.redirect('/login.html');
}

function requireAdmin(req, res, next) {
  if (req.session && req.session.role === 'admin') return next();
  if (req.originalUrl.startsWith('/api/')) {
    return res.status(403).json({ error: 'Admin access required' });
  }
  res.redirect('/index.html');
}

function requireUser(req, res, next) {
  if (req.session && req.session.userId && req.session.role !== 'admin') return next();
  if (req.originalUrl.startsWith('/api/')) {
    return res.status(403).json({ error: 'Admin accounts do not have a workspace' });
  }
  res.redirect('/users.html');
}

module.exports = { requireLogin, requireAdmin, requireUser };
