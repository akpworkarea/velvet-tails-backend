# Velvet Tails – Catalog & Checkout API (Phase 0 + 1)

Everything the frontend needs to build the Figma flow. All money is **integer paise** (`priceRupees` strings are provided as a convenience).
Base URL: `{{baseUrl}}`. Postman collection folders **14** and **15** (and the updated 6 and 8) contain every request below.

---
## 1. Breaking changes (frontend must adapt)

| Area | Before | Now |
|---|---|---|
| **Orders** | open to anyone (userId was random) | **login required** (`Authorization: Bearer <token>`); users only ever see their own orders. No guest checkout. |
| `POST /api/orders` | client sent `shippingCost` | **ignored**. Server calculates tax + shipping. Response has `breakdown`. |
| **Payments** `initiate` / `status` | unauthenticated | **login required**, owner only. (PayU `success`/`failure` callbacks unchanged.) |
| `GET /api/products` | `{ items }` only | `{ items, total, page, limit, totalPages, hasMore, facets? }` |
| Product `category` | free-text string | **object** `{ _id, name, slug }`; plus `petType` and `subcategory` objects |
| `?category=` filter | category name | category **slug** (also accepts id). New: `pet`, `subcategory`, `group`, … (see §3) |
| `GET /api/products/categories` | names | still works (names + `items`), but use `/api/catalog/menu` instead |
| Admin create/update product | `category` = text | `petType` + `category` (+ optional `subcategory`) = **ids** |
| Product list items | lean docs, no computed fields | include `discountPercent`, `saveAmount`, `inStock`, `lowStock`, `isNewArrival`, `priceRupees`, `originalPriceRupees` |

---
## 2. Catalog structure (admin-managed)

```
Animal (Dogs, Cats, …)                         <- /api/admin/catalog/pet-types
  └─ Category      e.g. "Cat Accessories"      <- /api/admin/catalog/categories   (parent = null)
       └─ Subcategory  e.g. "Cat Collars"      <- same endpoint, with parent = <category id>   (max depth 2)
            └─ Product  (petType + category + optional subcategory)
```
* Slugs are unique **per animal** (`toys` can exist under Dogs and Cats). Renaming keeps the slug (stable URLs).
* `group` (optional string on a category, e.g. `toys`) lets the **Shop All** page show one "Toys" pill covering Dog Toys + Cat Toys.
* Inactive animals/categories disappear from public APIs; deleting is blocked (409) while products/children exist.
* Products with `isActive:false` are hidden everywhere in the storefront and cannot be ordered.

---
## 3. Public endpoints → Figma screens

| Screen / element | Call |
|---|---|
| **Header mega menu** (Cats / Dogs columns, Collections) | `GET /api/catalog/menu` → `{ petTypes:[{ name, slug, image, categories:[{ name, slug, image, children:[…] }] }] }` |
| **/dogs, /cats "Shop by category"** tile grid | `GET /api/catalog/pets/:petSlug` → `{ pet, productCount, categories:[{ name, slug, image, productCount }] }` |
| **/cats/cat-accessories** 18 subcategory tiles + breadcrumb | `GET /api/catalog/pets/:petSlug/categories/:categorySlug` → `{ pet, category, children:[…with productCount], breadcrumb }` (works for a subcategory slug too) |
| **Product grid** (collection pages, Shop All, search) | `GET /api/products?…` (below) |
| **Product page** + breadcrumb | `GET /api/products/:slugOrId` → `{ product, breadcrumb:[{type,label,pet,category}] }` |
| "Complete the look" / "You may also like" | `GET /api/products/:slugOrId/related?limit=8` |
| **Cart summary**, free-shipping bar, promo preview | `POST /api/orders/quote` `{ items:[{productId,quantity}], discountCode? }` → `{ breakdown:{ subtotal, discount, tax, shippingCost, total, freeShippingThreshold, amountToFreeShipping } }` |

### `GET /api/products` query
| Param | Notes |
|---|---|
| `pet` | animal slug(s): `cats` / `dogs,cats` |
| `category`, `subcategory` | slug(s) or id(s). Category includes its subcategories' products |
| `group` | cross-animal group key (Shop All pills) |
| `q` | text search over title, tags, **animal/category names** (so "cat accessories" works) |
| `lifeStage`, `material`, `size`, `color`, `tag` | comma-separated, case-insensitive exact match |
| `badge` | `bestseller,new,sale,featured` (OR). `new` = created < 30 days ago |
| `availability` | `in_stock` / `out_of_stock` |
| `minPrice`, `maxPrice` | paise |
| `featured` | `true` |
| `sort` | `featured` (default) · `newest` · `price_asc` · `price_desc` · `bestselling` · `rating` · `relevance` (default when `q` is set) |
| `page`, `limit` | default 1 / 20, max limit 100 |
| `facets` | `all` or a list: `petType,category,subcategory,lifeStage,material,size,color,availability,badges,price`. Omit for no facets |

**Facet counts exclude their own filter** (ticking "Collars" doesn't zero the other categories), so the filter sidebar can show counts like `Cats & Felines 42`.
`facets.price = { min, max }` (paise) drives the price slider bounds; `facets.badges = { bestseller, new, sale }`; `facets.availability = { in_stock, out_of_stock }`.

Example – the Cat Accessories "All products" section:
`/api/products?pet=cats&category=cat-accessories&sort=featured&page=1&limit=12&facets=all`

---
## 4. Checkout flow

1. Cart is client-side for now (see §6). On each change call **`POST /api/orders/quote`** for the totals.
2. **`POST /api/orders`** `{ items, shippingAddress, discountCode? }` → `201 { order, breakdown }`. Stock is reserved atomically; the order is `pending` and **expires after 15 minutes** if unpaid (stock + discount use are returned).
3. **`POST /api/payments/:orderId/initiate`** → `paymentData` (post it as a form to `payuUrl`).
4. PayU redirects through the backend and then to `FRONTEND_URL/payment/success?orderId=…` or `/payment/failure?orderId=…&error_Message=…`.
   * If a payment lands **after** the order expired, the money is kept as `paid`, a refund is queued automatically and the user is sent to `/payment/failure` with an explanatory message.
5. Errors come as `{ error: "message" }` with 400 (validation / stock / discount), 401, 404.

Shipping rule (admin-configurable, `GET/PUT /api/admin/settings`): free at/above `freeShippingThreshold` (after discount), otherwise `flatShippingRate`. **Defaults are placeholders (₹999 / ₹99)** – set real values.

---
## 5. Admin panel screens this enables
* **Animals**: list/create/edit/toggle/reorder (image upload optional, `multipart/form-data`).
* **Categories**: tree per animal (list with `?petType=<id>&parent=root`, children with `?parent=<id>`), create/edit/toggle/reorder, `group` field.
* **Product form**: cascading dropdowns Animal → Category → Subcategory; new fields `originalPrice` (rupees), `isFeatured`, `isBestseller`, `badges`, `lifeStage`, `material`, `isActive`.
* **Settings**: free-shipping threshold, flat rate, max qty per item.
* **Hidden legacy products** (see §7) show up with `isActive:false` and no category: assign them and switch them on.

---
## 6. Not built yet (next phases)
Variants (size/colour with own stock & price) · personalization/engraving on order lines · reviews & rating distribution · server-side cart, save-for-later & wishlist · promo preview inside a persistent cart · collections (New Arrivals, Sale, gift sets) and homepage banners · search suggestions / popular searches · waitlist · forgot/reset password, saved addresses · contact form & guest order tracking · checkout page design (not in the Figma).

---
## 7. Deploy / migration (do once, in this order)
1. Deploy the new code. *(Until step 3, un-migrated products are simply hidden from the storefront – nothing errors.)*
2. `npm run migrate:catalog` → **dry run**: prints exactly what will be created and where each product lands, and writes the list of products it can't place.
3. Review, then `node scripts/migrateCatalog.js --apply` (add `--i-know-this-is-prod` in production). It: creates animals/categories from `scripts/catalog-tree.json` (edit that file first if the tree differs from Figma), assigns existing products, backs up everything it touches to `scripts/out/`, rebuilds search text and **syncs indexes** (the old text index is replaced). Safe to re-run.
4. Products it can't place (no clear dog/cat signal, no matching category) are **hidden, not guessed** – list in `scripts/out/catalog-unassigned-*.json`; assign them in the admin panel.
5. Set real shipping values in `PUT /api/admin/settings`.
