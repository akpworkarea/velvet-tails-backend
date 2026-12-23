# Bulk product import

Admin uploads **one Excel file** (recommended) or **CSV files**, plus an optional **ZIP of photos**. The server checks everything first (nothing is saved), shows every problem with a fix suggestion, and only then imports.

Animals, categories and subcategories can be created from the same file. Products, variants and photos too.

## Setup

1. `npm install` (adds `exceljs`, `csv-parse`, `adm-zip`).
2. Restart the server. No new environment variables.
3. On startup Mongoose builds one new index: `Product.productCode` (unique, sparse). Existing products have no code and are unaffected.
4. The router is mounted at `/api/admin/import` behind `authenticate` + `requireAdmin` (see `server.js`).

## Files

New: `routes/adminImport.js`, `models/ImportJob.js`, `utils/bulkImport/` (`columns`, `text`, `parse`, `validate`, `snapshot`, `images`, `run`, `template`).
Changed: `models/Product.js` (+ `productCode`), `server.js` (import + mount), `package.json`.

## The sheets

| Excel tab | CSV file | Purpose | Read on upload |
|---|---|---|---|
| Guide | guide.csv | All rules, limits, examples | no |
| Existing catalog | existing_catalog.csv | Animals, categories and subcategories that exist now | no |
| Existing products | existing_products.csv | Every product (active and inactive) with its product_code | no |
| Existing variants | existing_variants.csv | Every colour / size option with exact spelling, SKU, stock, price | no |
| Animals | animals.csv | NEW animals | yes |
| Categories | categories.csv | NEW categories | yes |
| Subcategories | subcategories.csv | NEW subcategories | yes |
| Products | products.csv | One row per product | yes |
| Variants | variants.csv | One row per colour/size option | yes |

Every fill-in tab: row 1 = column names, rows 2 to 4 = help lines (Required?, Rule, Example) starting with `#` (ignored), real data from row 5. All columns, limits and rules live in `utils/bulkImport/columns.js`, which feeds the template, the Guide and the validator, so they cannot disagree.

## Modes (chosen on the upload page)

| Mode | New items | Existing items | Review |
|---|---|---|---|
| A | created | never touched | needed only for "confirm" items |
| B | created | updated, shown as before -> after | admin approves |
| C | created | updated automatically | none |

* Existing items are matched by name (animals, categories, subcategories; capitals and spacing ignored), by `product_code` (products), by `product_code + colour + size` (options).
* A blank cell never erases anything.
* Filling `image_1..5` on an existing product replaces ALL its photos (old ones are deleted only after the save succeeds).
* Stock of existing products/options changes only if `updateStock=true` was sent with the check. New products and new options always take the stock from the file.
* Nothing is ever deleted. Products without a `productCode` (made by hand) are never changed.
* Mode C does not apply rows that need a human decision (similar names, possible duplicates) or rows with errors. They are reported as skipped. Before/after values of every update are stored in the job results (kept ~30 days).

## How names are checked

Order: animal -> category (inside that animal) -> subcategory (inside that category) -> product. A name must exist already OR be defined on its own tab in the same file. Only the Animals / Categories / Subcategories tabs create anything, so a typo on the Products tab can never create a category.

* Unknown name -> **error** with up to 3 suggestions (`kang` -> Kangaroo, `Ca` -> Cat, `Dogg` -> Dog).
* A NEW name that looks like an existing one -> **confirm** ("`Ca` is new but looks like `Cat`. Create anyway?").
* A name can be used once per animal (a subcategory cannot reuse a category name of that animal).

## API (all under `/api/admin/import`, admin token required)

### `GET /template?format=xlsx|csv`
Downloads the template (xlsx, or a ZIP of CSV files). Built from the live catalog.

### `POST /check`  (multipart/form-data)
| Field | Notes |
|---|---|
| `workbook` | the .xlsx file, **or** |
| `animals`, `categories`, `subcategories`, `products`, `variants` | the .csv files (any subset) |
| `images` | optional .zip of photos (max 150 MB, 1 GB unpacked) |
| `mode` | `A` (default), `B` or `C` |
| `updateStock` | `true` / `false` |

Returns `201 { job }` (checked, nothing saved). In **mode C** it imports immediately and returns `202 { job }` with `status: "importing"`.
Errors: `400` bad input, `413` file too large.

### `GET /jobs/:id`  (`?full=1` adds each row's normalised `data`)
Poll this for progress.

```jsonc
{ "job": {
  "id": "…", "mode": "B", "status": "checked|importing|done|failed|discarded",
  "canImport": true,                 // checked + no blocking file error + images still available
  "fileIssues": [{ "level": "error|warning", "sheet": "products", "message": "…" }],
  "summary": { "total": { "rows": 60, "ready": 10, "warning": 1, "confirm": 3, "error": 11, "exists": 5, "skipped": 0, "toCreate": 14, "toUpdate": 0 }, "bySheet": { … } },
  "progress": { "total": 8, "done": 3, "created": 3, "updated": 0, "unchanged": 0, "skipped": 0, "failed": 0 },
  "items": [{
    "id": "products:7", "sheet": "products", "row": 7, "kind": "product", "label": "HAR-001 - Velvet harness",
    "action": "create|update|exists|skip", "status": "ready|warning|confirm|error|exists|skipped",
    "needsApproval": false,
    "issues": [{ "level": "error|confirm|warning|info", "field": "category", "message": "…", "suggestions": ["Harnesses"] }],
    "changes": [{ "field": "price", "label": "Price", "before": "₹499", "after": "₹599", "stock": false }]
  }],
  "results": [{ "id": "products:7", "outcome": "created|updated|unchanged|skipped|failed|not-imported", "message": "…", "changes": [] }]
} }
```
`row` is the real row number in the admin's file. `results` appears when the job is done.

### `POST /jobs/:id/commit`  `{ "approve": "all" | ["products:3", …], "exclude": ["…"] }`
Starts importing a `checked` job (`202`). In modes A and B, rows with `needsApproval` run only if listed in `approve` (or `approve: "all"`) and not in `exclude`.
Errors: `409` already started / another import running, `410` the uploaded photos expired, `400` blocking file error.

### `GET /jobs/:id/report.csv`
Problems (before import) or outcomes (after), as a CSV.

### `DELETE /jobs/:id`
Discards a checked draft.

### `GET /jobs`
Last 20 imports.

### On-screen fixing (drafts with `status: "checked"` and `canEdit: true`)

The draft keeps the admin's raw cells (`rawSheets`). Every change below re-runs the **whole** check, so fixing "Dogg" -> "Dog" also clears the categories and products that depended on it. The admin's original file is never touched. All of them return the same **edit response**: `{ version, canImport, summary, items: [changed rows, with data + cells], removedIds, ...extra }`.

| Endpoint | Purpose |
|---|---|
| `PATCH /jobs/:id/rows` `{ edits: [{ sheet, row, field, value }], baseVersion? }` | Change cells (max 100 per call). Extra: `edited` (with `before`/`after`, for Undo) |
| `POST /jobs/:id/rows` `{ sheet, cells, baseVersion? }` | Add a row (for "Create it as a new animal / category / subcategory"). Extra: `added` |
| `DELETE /jobs/:id/rows/:sheet/:row?baseVersion=` | Remove a row from the draft. Extra: `deleted` (with its old cells) |
| `PATCH /jobs/:id/settings` `{ mode?, updateStock?, baseVersion? }` | Switch mode / stock tick without uploading again |
| `GET /jobs/:id/edits` | Change log (kept for the draft's lifetime) |
| `GET /jobs/:id/corrected-file` | The data with all fixes in the template layout (xlsx, or a ZIP of CSVs) |
| `GET /schema` | Column definitions (kind, limits, enum values) for rendering inputs |
| `GET /catalog` | Existing animals > categories > subcategories (for autocomplete) |

`version` goes up by one on every change. Send it back as `baseVersion` so two admins cannot overwrite each other (`409` with the current `version`). Drafts made before this feature have no stored rows (`409`: check the file again). `GET /jobs/:id?full=1` also returns each row's raw `cells`. Issues now carry a stable `code` where it matters (`NOT_FOUND`, `PARENT_ERROR`, `IS_SUBCATEGORY`, `SIMILAR_NAME`, `POSSIBLE_DUPLICATE`).

## Suggested screens

1. **Upload**: download template buttons, file pickers (Excel *or* CSV files, optional ZIP), mode choice (A default), "Also update stock" checkbox, **Check file**.
2. **Review**: summary tiles (`summary.total`), table of `items` with status chips, `issues` + `suggestions`, before/after for `changes`, tick boxes for rows with `needsApproval`, **Download report**, **Import** (calls commit).
3. **Progress**: poll `GET /jobs/:id` while `status === "importing"` and draw `progress.done / progress.total`.
4. **Done**: `results`, counts, **Download report**.

## Known limits (be aware)

* **Each on-screen fix re-checks the whole file** (it re-reads the catalog and existing product titles). That is fast for normal shops but grows with the number of products. The screen should send one edit at a time, when the admin leaves a field.
* **A finished or running import cannot be edited**, and an edited draft cannot be reverted on the server (Undo is done on the client from the `before` values).
* **Drafts live on the server's disk.** The photo ZIP is kept in the OS temp folder for 24 h. If the server restarts, or you run several server instances behind a load balancer, a draft's photos may be gone: commit then returns `410` and the admin checks again. A job that was importing when the server stopped is marked `failed` after 10 minutes without progress; rows already created stay.
* One import runs at a time.
* Photos given as `https://` links are fetched by Cloudinary at import time, not checked earlier.
* Excel dropdowns for category and subcategory list all names (they are not filtered by the chosen animal). The checker is the real authority. Pasting values bypasses Excel's in-cell checks.
* The Excel file was verified structurally (validations, formulas, notes), opened in LibreOffice and read back by the parser. Please also open it once in Microsoft Excel.
* Photos for products on update are replaced as a whole set; individual photo edits stay in the dashboard.


## Product codes and related products (added)

* Every product has a **product code**. Products made in the admin get one automatically (`VT-0001`, ...) unless the admin types their own; products from a bulk file use the `product_code` column. A code is set once and never changes. New products cannot use a code starting with `VT-` (reserved for automatic ones), but an existing `VT-` code can be used to point at that product.
* Run `node scripts/backfillProductCodes.js --apply` once to give codes to products created before this feature (dry run without `--apply`).
* **`related_codes`** (Products tab): product codes separated with `|`, up to 12. A code may belong to an existing product or to another row of the same file. A code that exists nowhere is an error. A blank cell changes nothing. In modes B and C a changed list is shown as before -> after.
* Excel template: the category dropdown shows only the chosen animal's categories, and the subcategory dropdown only the chosen animal + category. Wrong values are blocked, and a cell that stops matching turns red. CSV files have no dropdowns.
