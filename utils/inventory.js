import Product from '../models/Product.js';
import Order from '../models/Order.js';
import Discount from '../models/Discount.js';

/**
 * Atomically reserve stock for every item (all-or-nothing).
 * Each decrement only succeeds if enough stock remains, so concurrent checkouts can never oversell.
 * Variant lines decrement the variant AND the product total in one atomic update.
 * @returns {{ok: true} | {ok: false, title: string}}
 */
export const reserveStock = async (items) => {
  const reserved = [];
  for (const item of items) {
    const res = item.variantId
      ? await Product.updateOne(
          { _id: item.productId, variants: { $elemMatch: { _id: item.variantId, isActive: { $ne: false }, inventory: { $gte: item.qty } } } },
          { $inc: { 'variants.$.inventory': -item.qty, inventory: -item.qty } }
        )
      : await Product.updateOne(
          { _id: item.productId, inventory: { $gte: item.qty } },
          { $inc: { inventory: -item.qty } }
        );
    if (res.modifiedCount !== 1) {
      await releaseStock(reserved);
      return { ok: false, title: item.title };
    }
    reserved.push(item);
  }
  return { ok: true };
};

export const releaseStock = async (items) => {
  for (const i of items) {
    if (!i.variantId) {
      await Product.updateOne({ _id: i.productId }, { $inc: { inventory: i.qty } });
      continue;
    }
    // active variant: variant + total move together
    const r = await Product.updateOne(
      { _id: i.productId, variants: { $elemMatch: { _id: i.variantId, isActive: { $ne: false } } } },
      { $inc: { 'variants.$.inventory': i.qty, inventory: i.qty } }
    );
    // variant hidden meanwhile: it is not part of the total, so only its own count changes
    if (r.modifiedCount === 0) {
      await Product.updateOne({ _id: i.productId, 'variants._id': i.variantId }, { $inc: { 'variants.$.inventory': i.qty } });
    }
  }
};

/**
 * Put an order's stock back (once only, even under concurrent calls).
 * Does NOT save the order: callers save afterwards.
 */
export const restoreInventory = async (order) => {
  if (!order || !order.items?.length) return;
  if (order.inventoryRestored) return;

  const claim = await Order.updateOne(
    { _id: order._id, inventoryRestored: { $ne: true } },
    { $set: { inventoryRestored: true } }
  );
  if (claim.modifiedCount === 1) {
    await releaseStock(order.items);
  }
  order.inventoryRestored = true;
};

/**
 * Give a discount-code use back (once only). Does NOT save the order.
 */
export const releaseDiscount = async (order) => {
  if (!order?.discountId || order.discountReleased) return;

  const claim = await Order.updateOne(
    { _id: order._id, discountReleased: { $ne: true } },
    { $set: { discountReleased: true } }
  );
  if (claim.modifiedCount === 1) {
    await Discount.updateOne(
      { _id: order.discountId, usedCount: { $gt: 0 } },
      { $inc: { usedCount: -1 } }
    );
  }
  order.discountReleased = true;
};

/**
 * Call whenever an order is voided (cancelled, expired, payment failed):
 * returns stock and the discount use. Callers must save the order afterwards.
 */
export const voidOrderHolds = async (order) => {
  await restoreInventory(order);
  await releaseDiscount(order);
};

/**
 * Atomically claim one use of a discount (respects usageLimit under concurrency).
 * @returns the updated discount doc, or null if the limit was just reached.
 */
export const claimDiscountUse = async (discountId, userId) => {
  return Discount.findOneAndUpdate(
    {
      _id: discountId,
      $expr: {
        $or: [
          { $eq: [{ $ifNull: ['$usageLimit', null] }, null] },
          { $lt: ['$usedCount', '$usageLimit'] }
        ]
      }
    },
    { $inc: { usedCount: 1 }, $addToSet: { usedBy: userId } },
    { new: true }
  );
};
