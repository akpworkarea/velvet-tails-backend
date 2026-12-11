/** Helpers shared by collections, banners and the home feed. */

/** Mongo filter for "active and inside its schedule window" (startsAt/endsAt are optional). */
export const liveFilter = (now = new Date()) => ({
  isActive: true,
  $and: [
    { $or: [{ startsAt: null }, { startsAt: { $lte: now } }] },
    { $or: [{ endsAt: null }, { endsAt: { $gte: now } }] }
  ]
});

export const formatRupees = (paise) => {
  const r = paise / 100;
  return `₹${Number.isInteger(r) ? r.toLocaleString('en-IN') : r.toFixed(2)}`;
};

/** Banner copy may contain {freeShipping}; it is replaced with the live threshold so the bar never goes stale. */
export const fillTokens = (text, settings) =>
  String(text ?? '').replace(/\{freeShipping\}/g, formatRupees(settings.freeShippingThreshold));

export const presentBanner = (b, settings) => ({
  id: b._id,
  placement: b.placement,
  eyebrow: b.eyebrow || '',
  title: fillTokens(b.title, settings),
  titleAccent: fillTokens(b.titleAccent, settings),
  subtitle: fillTokens(b.subtitle, settings),
  body: fillTokens(b.body, settings),
  ctaLabel: b.ctaLabel || '',
  ctaUrl: b.ctaUrl || '',
  image: b.image?.url ? { url: b.image.url } : null,
  imageAlt: b.imageAlt || ''
});

export const presentCollection = (c, productCount) => ({
  id: c._id,
  name: c.name,
  slug: c.slug,
  description: c.description || '',
  eyebrow: c.eyebrow || '',
  image: c.image?.url ? { url: c.image.url } : null,
  badgeLabel: c.badgeLabel || '',
  type: c.type,
  showInMenu: c.showInMenu,
  showOnHome: c.showOnHome,
  ...(productCount !== undefined ? { productCount } : {})
});
