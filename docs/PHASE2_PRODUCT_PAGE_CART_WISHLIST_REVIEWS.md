# Velvet Tails – Phase 2 API: product page, variants, engraving, cart, wishlist, reviews

Builds on `CATALOG_AND_CHECKOUT_API.md`. Money is **integer paise** everywhere (`…Rupees` strings are provided for display; the **admin** API takes/returns **rupees**).
Postman: folders **16–19** (plus the updated 6 "Orders").

---
## 1. What changed for the frontend

| Area | Change |
|---|---|
| `GET /api/products/:slugOrId` | Now the **full product-page payload** (variants, options, content sections, engraving rules, rating summary, stock + dispatch messaging). List cards stay lean. |
| `rating` | Always the **plain number** (cards and product page). The star distribution is in `ratingSummary` on the product page. |
| `POST /api/orders`, `/quote` | Lines accept `variantId` and `personalization`. New `{ fromCart: true }` mode. Order lines now snapshot variant, SKU, image, engraving and MRP. |
| Cart | **Server-side cart per logged-in user** (replaces the client-only cart). Guests keep a local cart and call `POST /api/cart/merge` after login. |
| Admin product `PUT` | New content fields (see §6). `inventory` can no longer be edited directly on products that have variants. |
| Order/invoice/Shiprocket | Show the option (e.g. "Royal Purple / M") and the engraving text. Shiprocket gets the engraving in the shipment `comment`. |

---
## 2. Product page — `GET /api/products/:slugOrId`
```jsonc
{
  "product": {
    "_id": "…", "slug": "velvet-luxe-…", "title": "Velvet Luxe Adjustable Cat Collar",
    "brandLine": "FELINE SIGNATURE",              // eyebrow ("THE VELVET TAILS ATELIER")
    "shortDescription": "Royal purple velvet & silent brass",
    "description": "…", "price": 240000, "originalPrice": 320000, "discountPercent": 25, "saveAmount": 80000,
    "rating": 4.9, "reviewCount": 128,
    "ratingSummary": { "average": 4.9, "count": 128, "breakdown": { "5": { "count": 118, "percent": 92 }, "4": { … }, … } },
    "highlights": [ { "label": "Breakaway Safety Clasp" } ],           // chips under Add to Cart
    "sections":   [ { "key": "materials", "title": "Materials & Craftsmanship", "body": "…" } ],   // accordions, in order
    "images": [ { "url": "…", "publicId": "…" } ],
    "hasVariants": true,
    "options": { "colors": [ { "name": "Royal Purple", "hex": "#5C3975", "image": "…" } ],         // swatches ("4 Artisan Shades")
                 "sizes":  [ { "label": "S", "range": "8\" – 11\"" } ] },                          // size chips
    "variants": [ { "id": "…", "sku": "VT-…", "label": "Royal Purple / S (8\" – 11\")",
                    "color": { "name": "…", "hex": "…" }, "size": { "label": "S", "range": "…" },
                    "price": 240000, "originalPrice": 320000, "discountPercent": 25,
                    "inventory": 10, "available": 10, "inStock": true, "lowStock": false,
                    "stockStatus": "in_stock | low_stock | out_of_stock", "stockMessage": "In Stock — ready to ship from our atelier",
                    "image": "…" } ],
    "defaultVariantId": "…",                      // first in-stock variant: pre-select this
    "personalization": { "enabled": true, "label": "Engraving", "maxLines": 2, "maxCharsPerLine": 20, "required": false,
                         "fee": 0, "feeRupees": "0.00", "instructions": "…" },
    "availability": { "status": "in_stock", "message": "…" },
    "shipping": { "timezone": "Asia/Kolkata", "cutoffHour": 14,
                  "orderWithinSeconds": 15120,    // null after the cut-off -> show "ships tomorrow"
                  "dispatchDay": "today | tomorrow", "dispatchDate": "2026-11-17",
                  "deliveryMinDays": 3, "deliveryMaxDays": 5, "deliveryFrom": "2026-11-20", "deliveryTo": "2026-11-22" }
  },
  "breadcrumb": [ … ]
}
```
* **Selecting options:** the customer picks colour + size → find the matching entry in `variants` → show its price/stock/image → send its `id` as `variantId`. A product with `hasVariants` **requires** `variantId` to add to cart/order.
* **"Order within 4 hrs 12 mins"** = count down `shipping.orderWithinSeconds`; when it is `null`, say it dispatches tomorrow.
* Product **cards** add: `hasVariants`, `variantCount`, `swatches`, `priceFrom` (set only when an option is cheaper → "From ₹X"), `personalizable`, `colors`, `sizes`.
* List filters `?color=` / `?size=` now also match variants; `facets=color,size` count them.

---
## 3. Engraving ("Engraving: "Luna • 555-0192"")
* Enabled per product by the admin (lines, characters per line, optional per-unit **fee**, optional "required").
* Send `personalization: { lines: ["Luna", "555-0192"] }` (or `{ text: "Luna\n555-0192" }`) with an add-to-cart / order line. Letters (any language), digits, spaces and `. , ' & - • @ # / ( ) + ! ? :` are allowed. Errors are 400 with a readable message.
* The fee is added to the **unit price**; the same product with different engraving is a **separate line**; identical engraving merges.
* The engraving text is stored on the order line (`personalization.lines`) and printed on the invoice and the shipment comment.
* ⚠ Business decision: personalised items are normally **non-returnable** — the return flow does not exclude them yet.

---
## 4. Cart — all endpoints need login
| Call | Purpose |
|---|---|
| `GET /api/cart` | `{ items[], saved[], summary, promo, canCheckout, itemCount, savedCount }` |
| `POST /api/cart/items` | `{ productId, variantId?, quantity?, personalization? }` → 201 + full cart |
| `PATCH /api/cart/items/:lineId` | `{ quantity?, personalization? }` (0 removes) |
| `DELETE /api/cart/items/:lineId` · `DELETE /api/cart` | remove / clear |
| `POST /api/cart/items/:lineId/save-for-later` · `/move-to-cart` | "Save for Later" |
| `POST /api/cart/promo {code}` · `DELETE /api/cart/promo` | promo box ("VELVET10 applied (−10% Atelier Welcome)") |
| `POST /api/cart/merge` | guest cart → account after login (trims to stock, reports `skipped`) |
| `GET /api/cart/recommendations` | "Complete Your Pet's Set" (hand-picked related first, then bestsellers; never items already in cart) |

Every mutating call returns the **whole refreshed cart**, so the page just re-renders from the response.

**Line** (`items[]` / `saved[]`): `id, productId, variantId, slug, title, eyebrow, image, color, size, sizeRange, variantLabel, sku, highlights[], badges[], personalization{lines,text,fee}, qty, available, unitPrice, originalUnitPrice, lineTotal, issues[], canCheckout`.
`issues[]` explains problems **live** (`out_of_stock`, `insufficient_stock` + `available`, `max_qty`, `variant_unavailable`, `unavailable`, `personalization`): show them on the line; `canCheckout` is false until fixed. Prices always reflect the current catalogue.

**Summary** (Order Summary card + free-shipping bar): `subtotal, discount, tax, shippingCost, total, savings (promo + sale MRP, for "You are saving …"), itemCount, freeShippingThreshold, amountToFreeShipping, qualifiesForFreeShipping, freeShippingProgress (0-100)`.

### Checkout from the cart
`POST /api/orders/quote { fromCart: true }` → same numbers as the cart summary.
`POST /api/orders { fromCart: true, shippingAddress }` → order from the active lines + cart promo; then the existing PayU flow. When the payment **succeeds**, the bought lines and the used promo leave the cart (saved-for-later lines stay). "Buy it now" = `POST /api/orders` with an explicit `items` array.

---
## 5. Wishlist — needs login
`GET /api/wishlist` (cards, newest first) · `GET /api/wishlist/ids` (fill all heart icons with one call) · `POST /api/wishlist/:productId` · `DELETE /api/wishlist/:productId` (both idempotent) · `POST /api/wishlist/merge { productIds }` (guest hearts after login). Max 200 items; hidden products drop out.

---
## 6. Reviews
| Call | |
|---|---|
| `GET /api/products/:slug/reviews?page&limit&sort=newest\|highest\|lowest&rating=5` | public: `{ summary, items[], total, page, totalPages, hasMore }`. Items: `name` ("Elena M."), `initials`, `petName`, `petBreed`, `rating`, `title`, `body`, `verified`, `variantLabel` (the option they bought), `createdAt`. No emails/ids. |
| `GET /api/products/:slug/reviews/eligibility` | `{ canReview, reason?: not_purchased \| already_reviewed, verified }` → show/hide "Write a Review" |
| `POST /api/products/:slug/reviews` | `{ rating 1-5, body 10-2000 chars, title?, petName?, petBreed? }` → 201 (409 if already reviewed) |
| `GET /api/reviews/mine` · `PUT/DELETE /api/reviews/:id` | the customer's own reviews |

Rules (admin-configurable in **Settings**): by default only customers with a **delivered, paid** order for the product can review (`reviewsRequirePurchase`) and reviews go live immediately (`reviewsAutoApprove`). The product's `rating`, `reviewCount` and star distribution are recomputed automatically on every change.
Admin moderation: `GET /api/admin/reviews?status=pending` (with `pendingCount`), `PATCH /api/admin/reviews/:id {status}`, `DELETE`.

---
## 7. Admin panel screens this enables
* **Product → Variants tab:** table of colour × size rows (colour name + hex picker, size label + range, optional price/MRP in ₹, stock, which product image to show, active toggle, SKU auto-generated). Endpoints under `/api/admin/products/:id/variants` (single or `{variants:[…]}` bulk, PUT, DELETE). Stock edits per variant: `POST /api/admin/inventory { updates:[{ id, variantId, inventory }] }`. The product's total stock is the sum of its active variants.
* **Product → Page content tab:** short description, brand line, highlight chips (≤ 8), accordion sections (≤ 10), hand-picked related products (≤ 12), **Engraving** settings. All via `PUT /api/admin/products/:id` (JSON, or JSON strings inside multipart).
* **Reviews:** moderation queue with approve / reject / delete.
* **Settings:** new switches `reviewsRequirePurchase`, `reviewsAutoApprove`, plus `timezone`, `maxCartLines`, `dispatchCutoffHour`, `deliveryDaysMin/Max`.
* Creating a product with variants is two steps: create the product (images + details), then add variants.

---
## 8. Deploy
1. Deploy the code. Nothing breaks if you skip step 2: existing products keep working as single-option products.
2. `node scripts/migratePhase2.js` (dry run) → `--apply`: backfills colour/size arrays and the rating-distribution field, and **creates the new indexes** (variant SKUs, colours, sizes, reviews, cart, wishlist). Safe to re-run.
3. In **Settings**, check `freeShippingThreshold`, `flatShippingRate`, `dispatchCutoffHour`, `deliveryDaysMin/Max`, `timezone`.
4. Run the tests against a **test database** any time: `TEST_MONGO_URI=mongodb://127.0.0.1:27017/velvet_tails_test npm test` (it refuses any database whose name doesn't contain "test").
