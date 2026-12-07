import Order from '../models/Order.js';
import { voidOrderHolds } from '../utils/inventory.js';

const EXPIRY_MINUTES = 15;

export const expirePendingOrders = async () => {
  const expiryTime = new Date(Date.now() - EXPIRY_MINUTES * 60 * 1000);

  const pendingOrders = await Order.find({
    status: 'pending',
    'payment.status': 'pending',
    createdAt: { $lt: expiryTime }
  });

  for (const order of pendingOrders) {
    try {
      order.payment.status = 'failed';
      order.status = 'cancelled';
      order.cancelledBy = 'system';
      order.cancelledAt = new Date();
      order.cancellationReason = 'Payment not completed in time';

      await voidOrderHolds(order); // stock + discount use go back, exactly once
      await order.save();

      console.log(`Order ${order.orderNumber} auto-expired`);
    } catch (err) {
      console.error(`Failed to expire order ${order.orderNumber}:`, err.message);
    }
  }
};
