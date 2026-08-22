const cron = require('node-cron');
const { runReminderSweep } = require('../routes/reminders');

function startCron() {
  const cronExpr = '0 9 * * *';
  console.log(`[cron] Reminder sweep scheduled daily at 09:00 (cron: "${cronExpr}")`);

  cron.schedule(cronExpr, async () => {
    console.log('[cron] Running daily reminder sweep for all users...');
    try {
      const result = await runReminderSweep();
      console.log(`[cron] Sweep complete: ${result.overdue_count} overdue, ${result.due_soon_count} due soon, ${result.sent.length} sent`);
    } catch (err) {
      console.error('[cron] Reminder sweep failed:', err);
    }
  });
}

module.exports = { startCron };
