require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');

const clientsRouter = require('./routes/clients');
const invoicesRouter = require('./routes/invoices');
const settingsRouter = require('./routes/settings');
const remindersRouter = require('./routes/reminders');
const lineItemsRouter = require('./routes/line-items');
const backupRouter = require('./routes/backup');
const { startCron } = require('./services/cron');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, '..', 'public')));

app.use('/api/clients', clientsRouter);
app.use('/api/invoices', invoicesRouter);
app.use('/api/settings', settingsRouter);
app.use('/api/reminders', remindersRouter);
app.use('/api/line-items', lineItemsRouter);
app.use('/api/backup', backupRouter);

app.get('/api/health', (req, res) => res.json({ ok: true, time: new Date().toISOString() }));

app.listen(PORT, () => {
  console.log(`Invosis listening on http://localhost:${PORT}`);
  startCron();
});
