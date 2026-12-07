/** Stock + dispatch messaging for the product page ("In Stock – order within 4 hrs 12 mins …"). */

export const stockStatus = (inventory) => {
  if (!(inventory > 0)) return { status: 'out_of_stock', message: 'Out of stock' };
  if (inventory <= 5) return { status: 'low_stock', message: `Only ${inventory} left` };
  return { status: 'in_stock', message: 'In Stock — ready to ship from our atelier' };
};

const partsIn = (date, timeZone) => {
  const f = new Intl.DateTimeFormat('en-GB', {
    timeZone, hour12: false, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit'
  });
  const o = Object.fromEntries(f.formatToParts(date).map((p) => [p.type, p.value]));
  return { y: +o.year, m: +o.month, d: +o.day, h: +o.hour % 24, min: +o.minute, s: +o.second };
};

const ymd = (y, m, d, addDays = 0) => {
  const t = new Date(Date.UTC(y, m - 1, d + addDays));
  return t.toISOString().slice(0, 10);
};

/**
 * Dispatch cut-off and delivery window, in the store's timezone.
 * Before the cut-off hour -> ships today (countdown given); after -> ships tomorrow.
 */
export const computeShipping = (settings, now = new Date()) => {
  const tz = settings.timezone || 'Asia/Kolkata';
  const t = partsIn(now, tz);
  const cutoffSec = settings.dispatchCutoffHour * 3600;
  const nowSec = t.h * 3600 + t.min * 60 + t.s;
  const beforeCutoff = nowSec < cutoffSec;
  const dispatchOffset = beforeCutoff ? 0 : 1;

  return {
    timezone: tz,
    cutoffHour: settings.dispatchCutoffHour,
    orderWithinSeconds: beforeCutoff ? cutoffSec - nowSec : null,
    dispatchDay: beforeCutoff ? 'today' : 'tomorrow',
    dispatchDate: ymd(t.y, t.m, t.d, dispatchOffset),
    deliveryMinDays: settings.deliveryDaysMin,
    deliveryMaxDays: settings.deliveryDaysMax,
    deliveryFrom: ymd(t.y, t.m, t.d, dispatchOffset + settings.deliveryDaysMin),
    deliveryTo: ymd(t.y, t.m, t.d, dispatchOffset + settings.deliveryDaysMax)
  };
};
