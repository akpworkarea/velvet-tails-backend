# Testing product codes, the product picker and the new bulk features

Use a **test database**. Start from a clean one.

## 0. Set up
1. `node scripts/seedContent.js --apply`
2. `node scripts/seedDemoCatalog.js --apply` (add `--no-images` if you have no Cloudinary). Run this **before** the backfill: the 52 demo products get the codes DEMO-001 ... DEMO-052.
3. If you also have older products without a code: `node scripts/backfillProductCodes.js` (dry run), then `--apply`.
4. Deploy/restart the **backend first**, then the frontend.

## 1. Admin product list (Products)
- Tabs **All / Active / Inactive** show counts. Inactive shows DEMO-013 "Senior Joint Care Chews".
- Every row shows its product code (and an Inactive tag).
- Search `DEMO-013`, `joint`, `demo-0` : all find products. Search is by part of name or code.
- Open an inactive product with **Edit**: the form opens (before, it said "not found"). Switch it on, save, check it appears in the shop.
- **Delete** asks with name + code. Deleting a product that is in a manual collection or a related list removes it from both (open the collection afterwards and save: no error).

## 2. Product code on the form
- **New product:** "Product code (optional)" says it is generated if left empty and can't be changed later. Create one with the field empty: it gets `VT-nnnn`. Create another typing `col-001`: saved as `COL-001`.
- Typing `VT-0099`, `bad code!`, or an already used code is refused with a clear message.
- **Edit:** the code is shown locked with a **Copy** button. It cannot be edited.

## 3. Related products and collections
- Edit a product, open "Shipping dimensions & related": type part of a name or code, click a result. Reorder with the arrows, remove with X. Inactive products are marked. The product itself is not offered. Max 12.
- **Save, reopen: the related products are still there** (this used to erase them).
- Collections > New/Edit > type "Manual": same search picker (max 200), no product IDs anywhere.

## 4. Bulk import
- Download the Excel template. Tabs: Guide, Existing catalog, **Existing products**, **Existing variants**, Animals, Categories, Subcategories, Products, Variants.
- In Excel: on Products choose animal **Dogs**: the category list shows only Dogs categories. Choose a category: the subcategory list shows only its subcategories. Typing a wrong name is blocked. Change the animal afterwards: the category cell turns **red**.
- New animal case: type `Monkey` on Animals, `Monkey` + `Monkey Toys` on Categories, then pick them on Products.
- Run `node scripts/verifyBulkImportPack.js bulk-import-test-pack --file 06` on the fresh seeded data: all three modes should say 14/14 as expected. Then upload `excel/06_codes_and_related_products.xlsx` with `images/images.zip` and follow its **Test Plan** tab.
- Clean up afterwards: `node scripts/cleanupBulkImportDemo.js --apply` (it also puts DEMO-001's related products back).
- Regenerate sheet 06 (after template changes): `node scripts/buildTestSheet06.js`.

## 5. Automated
- Backend: `TEST_MONGO_URI=mongodb://127.0.0.1:27017/velvet_tails_test npm test` (phase 4 covers all of the above).
- Frontend: `npm run lint && npm run build && npm run test:smoke`.
- Known: one older backend test ("deleted hero falls back to the seeded one") already failed before these changes.
