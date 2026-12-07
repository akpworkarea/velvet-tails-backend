# Backend Findings & Known Hazards (Backlog)

This document tracks known frozen behaviors and hazards identified in the backend repository during the storefront redesign preparation.
As mandated by the redesign brief, these behaviors are parked and reported without modifying existing business logic or service behavior.

---

### Hazard Log

| ID | Hazard Summary | Location | Effect / Impact | Recommended Action / Follow-up |
|---|---|---|---|---|
| **H1** | 10s product cache ignores `limit`; only bypassed when `q` or `category` is present | `routes/products.js` (cache block) | Frontend always requests `limit=100`. Low risk. | Apply conditional BE-D3 patch only if catalog exceeds 100 products. |
| **H2** | Discount preview filters `endsAt $gt now`, so codes without an end date return 404 on `GET /discounts/:code` (while order route still accepts them) | `routes/discounts.js` | Frontend cart shows a neutral message and lets the user enter the code at checkout. | Standardize discount query to handle null/undefined `endsAt` in a future backend release. |
| **H3** | Order total calculation trusts `shippingCost` sent directly by the client | `routes/orders.js:20-21, 117` | Frontend mirrors shipping tiers, but a malicious client could tamper with the value. | Recalculate shipping cost server-side based on cart subtotal tiers in a dedicated security pass. |
| **H4** | `authenticate` middleware is commented out for `/api/orders`; guest orders receive a random `userId` | `routes/orders.js:15` | Checkout stays protected behind `ProtectedRoute` on the frontend. | Re-enable auth or implement formal guest-checkout handling in follow-up. |
| **H5** | Tax is added on top of subtotal using active `TaxConfig`; admin default creates GST at 0% when none exists; seed sets 18% | `routes/orders.js:116`, `routes/admin.js:512` | Cart displays "Tax calculated at checkout". | Confirm and configure a valid TaxConfig document in the production database. |
| **H6** | Discount `usedCount` is incremented before `Order.create`; a failed order still consumes a coupon use | `routes/orders.js:108-111` | No frontend impact, but coupon usage count can leak on failed order creation. | Wrap order creation and discount increment in an atomic transaction or roll back on error. |
| **H7** | Inventory is decremented with `bulkWrite` before the order document is created (no multi-document transaction) | `routes/orders.js` (steps 4-5) | In the event of order creation failure, inventory decrements are not rolled back. | Migrate checkout pipeline to use Mongoose/MongoDB sessions and transactions. |
| **H8** | `Category` model and route are CommonJS and unmounted; home route references missing `showInNavbar` field | `models/Category.js`, `routes/categories.js`, `routes/home.js` | Importing these crashes in an ES module project. | Do not use or mount. Redesign uses static menu configuration. Retain unmounted or deprecate cleanly. |
| **H9** | `public/razorpayTest.js` contains a JWT-like token (starting with `eyJ`), and `public/` is statically served | `public/razorpayTest.js` | Publicly exposed test credentials/tokens could be downloaded. | Rotate/revoke the exposed token and remove test files in a dedicated security task. |
| **H10** | `.env` file containing secrets was included in the repository | `backend/.env` | Potential credential leak if repository is public or shared. | Ensure `.env` is git-ignored, and rotate all keys (Mongo, JWT, SMTP, PayU, Shiprocket, Cloudinary). |
| **H11** | No rate limiter on `/api/orders` and `/api/payments`; limiter values on other routes are set very high | `server.js:117-125`, `middleware/rateLimiter.js` | Endpoint abuse potential on order and payment initiation. | Add dedicated order/payment rate limiters in follow-up. |
| **H12** | `seed.js` is destructive (wipes users, "Pet Accessories" products, and TaxConfigs) and `package.json` script path is incorrect | `seed.js`, `package.json:9` | Running `seed.js` causes catastrophic data loss in development/staging. | Never run `seed.js`. Update or remove the script in a planned maintenance cycle. |
