const cron = require('node-cron');
const db = require('../db');
const { runReminderSweep } = require('../routes/reminders');

function startCron() {
  const timeRow = db.prepare("SELECT value FROM settings WHERE key = 'reminder_send_time'").get();
  const time = (timeRow && timeRow.value) || '09:00';
  const [hour, minute] = time.split(':').map((n) => parseInt(n, 10));
  const cronExpr = `${Number.isNaN(minute) ? 0 : minute} ${Number.isNaN(hour) ? 9 : hour} * * *`;

  console.log(`[cron] Reminder sweep scheduled daily at ${time} (cron: "${cronExpr}")`);

  cron.schedule(cronExpr, async () => {
    console.log('[cron] Running daily reminder sweep...');
    try {
      const result = await runReminderSweep();
      console.log(`[cron] Sweep complete: ${result.overdue_count} overdue, ${result.due_soon_count} due soon`);
    } catch (err) {
      console.error('[cron] Reminder sweep failed:', err);
    }
  });
}

module.exports = { startCron };
