const cron = require('node-cron');
const db = require('../db');
const { runReminderSweep } = require('../routes/reminders');

function startCron() {
  // We'll schedule the sweep to run daily at a fixed time (e.g. 09:00 system time).
  const cronExpr = `0 9 * * *`;

  console.log(`[cron] Reminder sweep scheduled daily (cron: "${cronExpr}")`);

  cron.schedule(cronExpr, async () => {
    console.log('[cron] Running daily reminder sweep...');
    try {
      const result = await runReminderSweep();
      console.log(`[cron] Sweep complete for all users`);
    } catch (err) {
      console.error('[cron] Reminder sweep failed:', err);
    }
  });
}

module.exports = { startCron };
