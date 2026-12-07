import cron from 'node-cron';
import { expirePendingOrders } from './jobs/expirePendingOrders.js';
import { notifyBackInStock } from './jobs/backInStockNotifier.js';

cron.schedule('*/5 * * * *', async () => {
  console.log('Running pending order expiry job...');
  await expirePendingOrders();
});

// "Back in stock" emails for the waitlist
cron.schedule('*/10 * * * *', async () => {
  try {
    const n = await notifyBackInStock();
    if (n) console.log(`Back-in-stock notifications sent: ${n}`);
  } catch (err) {
    console.error('Back-in-stock job failed:', err);
  }
});
