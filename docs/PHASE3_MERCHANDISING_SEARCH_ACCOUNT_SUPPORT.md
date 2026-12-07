# Velvet Tails – Phase 3 API: collections, home feed, search, waitlist, account, support

Builds on the Phase 1 and Phase 2 docs. Money is integer paise (admin API: rupees). Postman folders **20–25**.

---
## 1. What changed for the frontend

| Area | Change |
|---|---|
| **Checkout address** | `POST /api/orders` accepts `addressId` (a saved address) **or** a full `shippingAddress`. Both are now **validated**: 10-digit Indian mobile (`+91 98765-43210` is accepted and normalised to `9876543210`), 6-digit pincode, street ≥ 5 chars. Bad values return 400 with a readable message instead of failing later at the courier. |
| **Sessions** | Changing or resetting a password signs the user out of every *other* device (their access and refresh tokens stop working). Existing logged-in users are not affected by the deploy. |
| `GET /api/products?availability=waitlist` | New: sold-out items ("Atelier Waitlist" filter). `facets.availability.waitlist` gives the count. |
| `GET /api/products?q=…` | A search with **no results** may now carry `didYouMean` ("collar"). Searches are counted for "Popular searches". |
| Product page | New flags `canJoinWaitlist` (per variant, and on simple products). |

---
## 2. Collections (New Arrivals, Sale / Offers, Gift Sets, …)
Cross-animal groupings, independent of Animal → Category. Two kinds, both managed in admin:
* **rule** – saved filters, so it stays up to date by itself. Keys: `pet, category, subcategory, group, badge (new|sale|bestseller|featured), tag, lifeStage, material, size, color, minPrice, maxPrice (paise), featured, availability`.
* **manual** – an ordered list of products (max 200).

Optional `badgeLabel` ("NEW", "Up to 30%"), `showInMenu`, `showOnHome`, an image, and an optional `startsAt`/`endsAt` window (seasonal collections appear and disappear by themselves).

| Call | |
|---|---|
| `GET /api/collections?menu=true` / `?home=true` | list for the mega menu / homepage: `name, slug, description, eyebrow, image, badgeLabel, productCount` |
| `GET /api/collections/:slug` | `{ collection, items, total, page, totalPages, hasMore, facets? }` — takes the **same query string as `/api/products`** (filters, `sort`, `page`, `limit`, `facets`), applied *inside* the collection. A shopper's filter can only narrow it. Manual collections default to the admin's order (`sort=manual`). |

`npm run seed:content` creates the Figma starter set (New Arrivals, Bestsellers, Sale / Offers, Atelier Gift Sets, Organic Botanical Care, Play & Adventure, Comfort & Rest, Everyday Essentials). Notes: **Bestsellers** needs products flagged *Bestseller*; **Gift Sets** / **Botanical Care** use the tags `gift-sets` / `botanical`.

---
## 3. Homepage feed — `GET /api/content/home` (cached 60 s)
One call for the whole homepage:
`announcements[]` (top bar) · `hero` · `promoCarousel[]` ("UP TO 30% OFF") · `menuPromo` (the card inside the Shop mega menu) · `categoryTiles[]` · `homeBanners[]` ("Pamper Your Pet…") · `collections[]` (showOnHome) · `bestsellers[]` · `newArrivals[]` (product cards) · `testimonials[]` (verified 4–5★ reviews, masked names).

Banner fields: `eyebrow, title, subtitle, body, ctaLabel, ctaUrl, image{url}, imageAlt`. Text may contain **`{freeShipping}`**, replaced with the live threshold ("Free shipping on orders over ₹999") so the bar never goes stale. Links must be a site path (`/cats`) or `https://…`. Banners can be scheduled (`startsAt`/`endsAt`) and switched off. Also `GET /api/content/banners?placement=menu_promo,announcement`.
*Instagram grid and the "Over 50,000+ royal pets" counter are not backend-driven.*

---
## 4. Search
| Call | |
|---|---|
| `GET /api/search/suggest?q=cat coll&limit=5` | type-ahead: `products[]` (title/tag word-prefix match: id, title, slug, image, price) and `matches[]` — animals, categories and collections with a label like `Cats › Cat Collars` (`type`, `slug`, `pet`) to link straight to a category page. `q` shorter than 2 characters returns only `popular`. |
| `GET /api/search/popular?limit=8` | `{ terms: [...] }` — admin-pinned terms first (Settings → `popularSearches`, ≤ 12), then real searches that found products. |
| `GET /api/products?q=colar` | `{ items: [], total: 0, didYouMean: "collar" }` — only suggested when the corrected search actually finds products. Use it for the "Couldn't find an exact match?" panel. |

---
## 5. Waitlist ("notify me when it's back")
* `POST /api/waitlist { productId, variantId?, email? }` — login optional (guests give an email). **Only for out-of-stock items** (409 `{ inStock: true }` otherwise); products with variants need `variantId`. Idempotent; joining again re-arms an entry that was already notified.
* `GET /api/waitlist` · `DELETE /api/waitlist/:id` (login) · `POST /api/waitlist/unsubscribe { id, token }` (the signed link inside the email, no login).
* A job runs **every 10 minutes**, emails each waiting person **once** when the item is in stock again (it catches admin restocks, cancelled orders and returns alike) and cleans up old entries.
* Email links use `FRONTEND_URL`: product → `/products/<slug>`, unsubscribe → `/waitlist/unsubscribe?id=…&token=…`. **Adjust these paths in `services/notifyEmails.js` / `jobs/backInStockNotifier.js` if your routes differ.**
* Admin: `GET /api/admin/waitlist` (demand per product/option, counts only), `POST /api/admin/waitlist/notify` (run now).

---
## 6. Account
**Password**
* `POST /api/auth/forgot-password { email }` — **always** answers 200 with the same text (never reveals whether an account exists). Email link: `FRONTEND_URL/reset-password?token=…` (valid 60 min, only a hash is stored).
* `POST /api/auth/reset-password { token, password }` — single-use; returns `{ user, accessToken }` and sets the refresh cookie (the user is signed in); every other session is revoked; a "password changed" email is sent.
* `POST /api/auth/change-password { currentPassword, newPassword }` — returns a fresh `accessToken` for this device; other devices are signed out.
* `PATCH /api/auth/me { name?, phone? }` — `phone: ""` clears it.

**Address book** (`/api/account/addresses`, login): `GET` (default first) · `POST` · `PUT /:id` (send only the fields to change) · `POST /:id/default` · `DELETE /:id`. First address is the default; deleting the default promotes another; max 10. Fields: `label, name, phone, street, city, state, pincode, country, isDefault`.

---
## 7. Contact & guest tracking
* `POST /api/contact { name, email, message, topic?, phone?, orderNumber?, website? }` → `{ ok, reference: "VT-C-A1B2C3" }`. `topic`: order | shipping | returns | product | sizing | other. **Keep the hidden `website` input empty** (bots fill it and are silently ignored). The team gets an email (`SUPPORT_EMAIL`), the customer an acknowledgement. Rate limited (5/hour/IP in production).
* `POST /api/track { orderNumber, email }` — "Track Your Order" without login. Email must match the account that placed the order; a wrong email and an unknown order return the **identical** 404. Returns `status`, `timeline[]` (`placed → paid → processing → shipped → out_for_delivery → delivered`, each `{ done, at }`), `tracking { courier, awb, status }`, `estimatedDelivery { from, to }`, items (with engraving) and only city/state — never street, phone or payment details. Rate limited (20 / 15 min / IP).
* Admin inbox: `GET /api/admin/contact?status=new` (with `newCount` for the badge), `PATCH /:id { status: new|read|resolved, adminNote }`, `DELETE /:id`.

---
## 8. Admin screens this enables
**Collections** (list, rule builder or product picker with drag-order, badge label, schedule, image) · **Banners** (grouped by placement, schedule, image, link) · **Contact inbox** (with unread badge) · **Waitlist demand** (restock planning) · **Settings → Popular searches**.

---
## 9. Deploy
1. Deploy the code, then run **`node scripts/migratePhase3.js`** (dry run) → `--apply`. Production runs with `autoIndex` off, so this step creates the new indexes: unique waitlist entries, unique collection slugs, contact references, the 90-day search-log expiry. It only *creates* indexes; nothing is dropped or changed.
2. `node scripts/seedContent.js` (dry run) → `--apply` for the starter collections / banners / popular searches, then upload images and adjust links in the admin panel.
3. Environment: `SUPPORT_EMAIL` (where contact messages go; falls back to `EMAIL_FROM`), `FRONTEND_URL`. Optional rate-limit overrides: `RATE_LIMIT_FORGOT`, `RATE_LIMIT_CONTACT`, `RATE_LIMIT_TRACK`.
4. `TEST_MONGO_URI=mongodb://127.0.0.1:27017/velvet_tails_test npm test` runs all 390+ checks against a throw-away database.
