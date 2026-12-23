# Bulk Import: Test Plan

Everything in this pack was **run against your own backend code** (`services.zip`): your real parser, validator, snapshot loader, import runner and Express router, on a database built by **your own `seedDemoCatalog.js`** (3 animals, 28 categories, 52 products). Cloudinary was replaced by a fake server and MongoDB by a Mongo-compatible server, so see "What I could not verify" at the end.

## 1. What is in the pack

| Folder / file | Purpose |
|---|---|
| `excel/01_master_scenarios.xlsx` | **The main file.** 214 rows covering every validation rule: new / existing / duplicate / similar-name / typo / boundary / warning / error / dependency cases. Upload in **Mode A**. |
| `excel/02_update_existing_modeB.xlsx` | Updates to things 01 created (review-and-approve flow), incl. "Update stock" on/off. Run **after** 01. |
| `excel/03_update_existing_modeC.xlsx` | Same idea in the automatic Mode C (no review). Run **after** 01. |
| `excel/04_image_links.xlsx` | Photos given as `https://` links (needs the server to reach the internet). |
| `excel/05_excel_quirks.xlsx` | Formulas, hyperlinks, real booleans, currency formats, hidden characters. |
| `excel/06_codes_and_related_products.xlsx` | **New.** `related_codes`, the reserved `VT-` prefix, a new animal + category ("Demo Monkeys"), and updating a seeded product by its code. Needs the freshly seeded demo data. Has its own Test Plan tab. |
| `images/images.zip` | **Required for every file above.** `image_1` is mandatory, so without the ZIP every product errors. 70 pictures plus deliberate traps (6 MB file, duplicate names in two folders, a corrupt "jpg", macOS junk). |
| `csv/` | The same data as CSV in 6 formats (comma+BOM, semicolon, tab, LF/no BOM, bare header, UTF-16). |
| `broken_files/` | 15 files that are wrong on purpose (not an Excel file, missing column, 501 rows, corrupt ZIP, ...). |
| `tools/cleanupBulkImportDemo.js` | Removes everything the tests created so you can start over. |
| `tools/verifyBulkImportPack.js` + `expected.json` | Read-only regression check: re-verifies every row's status after you change the importer. |

Each Excel file has a **"Test Plan" tab** (ignored by the importer) listing every row with the expected result. The same tables are in section 6 of this document.

**Naming, so you can recognise test data:** products have codes `BIT-...`; new animals start with `Demo ...` (plus a few boundary names such as `Ox`, `Dog`).

## 2. Before you start
1. Database: the seeded demo data (you already have it). Use a **dev/test database**, never production.
2. Cloudinary credentials configured (Import uploads real pictures).
3. Log in as admin, open the Bulk Import screen. For every upload choose the Excel file **and** `images/images.zip`.
4. To start over at any time: `node scripts/cleanupBulkImportDemo.js` (dry run) then add `--apply`.
   I tested it: after 53 products / 18 categories / 6 animals of test data it returns the database to **exactly** the freshly seeded state (and puts back the one seeded category description that file 02 changes). It refuses databases whose name does not look like dev/test/demo/staging/local.

## 3. Run order

### Stage 1: Check only (file 01, Mode A)
Upload `01_master_scenarios.xlsx` + `images.zip`, Mode A. **Do not import yet.**
- Summary must read: **90 ready, 5 warnings, 7 need confirmation, 103 errors, 5 already exist, 4 skipped = 214 rows** (per tab: Animals 22, Categories 20, Subcategories 19, Products 114, Variants 39). 102 items would be created.
- The page may show **428** rows in the headline total. That is finding **F-04** (the per-tab numbers are right).
- Walk the Test Plan tab and compare status and message of each row. Pay special attention to the suggestions (`Dogg` suggests `Dogs`, `Demo Rabits` suggests `Demo Rabbits`) and to the multi-error rows PR-ER-040, PR-ER-044, PR-ER-052 (all errors must be listed, none hidden behind the first).
- Download the **report CSV** and open it in Excel: the animal named `=2+2` must show as text (finding **F-02**: today it does not).

### Stage 2: Fix on screen (same draft)
I ran these through the real edit endpoints; all behaved as below.
| Do this | Expect |
|---|---|
| Categories row 11: animal `dogg` to `Dogs` | row turns READY, version number goes up |
| Animals row 19: clear `display_order` (`abc`) | AN-15 turns READY and Categories row 13 (Ferret Tubes) turns READY; the product PR-ER-033 gets a *different* error (its category belongs to Dogs, not to the ferrets) |
| Delete Animals row 26 (`=2+2`) | row disappears |
| Add an animal row `Demo Added On Screen` | READY |
| Change the mode to B and back to A | summary recalculated each time |
| Open the same draft in two browser tabs, edit in tab 1, then edit in tab 2 without reloading | tab 2 gets "Someone else changed this draft" (409) |
| Download the corrected file | opens as a valid workbook that contains your fixes |
Skip stage 2 if you want to keep the draft pristine; the counts in stages 3-4 assume you **did not** edit. (Re-upload the file to get a fresh draft.)

### Stage 3: Import #1 (Mode A, approve nothing)
Click Import without ticking any "needs confirmation" row. Result I recorded: **90 created, 1 failed, 5 unchanged, 118 skipped / not imported**.
- The **one failure** is `BIT-RT-001` (corrupt photo): "Picture upload failed". **Apply `crash-fix/` first**, otherwise this row crashes your server (F-07). It must be the *only* failure, nothing half-saved, everything else unaffected.
- The 7 confirm rows are skipped ("Not confirmed by the admin").
- `Dog Hats` and `BIT-CF-006` are skipped because they hang on the unapproved animal `Dog` ("does not exist (it was not created)"), although the check showed them READY.
- Open the checklist in section 4 and confirm the data in the database/storefront.

### Stage 4: Re-check, then Import #2 (approve all)
Upload 01 again (new draft). Expected summary: **95 exist, 12 to create (the held-back ones), 7 confirm, 103 errors**. This proves the check recognises its own earlier work. Tick all confirm rows and import: **9 created** (`Dog`, `Dog Bed`, `Dog Collar`, `Squeaky Toyz`, `BIT-CF-001/002/004/006`, `Dog Hats`), the corrupt photo fails again, everything else unchanged.

### Stage 5: Race / idempotency
Upload 01 twice (two drafts), import draft 1, then draft 2. Draft 2 must add **nothing** (I verified the product count is unchanged) and must not create duplicates. Also: clicking Import twice on one draft gives 409.

### Stage 6: Updates (files 02 and 03)  *DB must contain 01's data (Stage 4 done)*
**File 02, Mode B, "Update stock" OFF.** *Step a:* import once with **nothing** approved: nothing is updated, only the new product BIT-NW-001 is created. *Step b:* upload the file again (new draft). Expected check: 13 ready, 1 confirm, 6 errors, 4 exist; 11 updates + 3 creates. Import with everything approved **except** the category move (BIT-UP-004). Recorded: 10 updated, 1 created. Then verify:
- BIT-UP-001 renamed, price 500→550, MRP 600→650, tags, featured; **stock still 20**; material "Cotton" untouched.
- BIT-UP-002: price 720; Blue/M price 800; **new option Blue/L**; Red/M switched off; Red/S stock still 10.
- BIT-UP-003: photos 2→**1** (a filled image column replaces all photos) and engraving on, fee 49.
- BIT-UP-004 **not** moved. BIT-UP-006: only price changed, **short text, brand, material, tags, highlight and info box all survive** (blank never erases).
- BIT-UP-007 / -099 / -011 unchanged and not created; BIT-NW-001 created; the repeated BIT-UP-001 row (price 999) ignored.
- Demo Rabbits updated (hidden, order 15, photo kept); Dog Raincoats group `outerwear`; seeded "Dog Health & Wellness" description changed (cleanup restores it).
- First try Import with **no** approvals: nothing is updated (only the new product is created).

**File 02 again, "Update stock" ON, approve all.** Recorded: 6 updated. BIT-UP-001 stock 35, Red/S stock 15, BIT-UP-004 now moved.
**File 02 in Mode A:** zero updates (existing items are never touched).
**File 03, Mode C:** starts importing by itself the moment it is checked. Recorded: 4 updated, 1 created. Similar-name category `Dog Toy` and duplicate-title `BIT-NW-003` are **skipped**; the error row is left alone; stock unchanged (switch OFF).

### Stage 7: Files 04 and 05
- **04:** UL-02 (unreachable link) must be the only failure on Import; UL-01/03 need internet on the server. UL-04 (link without extension) and UL-05 (plain `http://`) are accepted by the check (observation).
- **05:** see the Test Plan tab. **PR-XQ-02 (a formula price) is rejected**: finding **F-03**.

### Stage 8: CSV and broken files
Upload the five CSVs of a folder (`animals, categories, products, variants`) with `images.zip`. Each of the first five variants must give **5 importable (4 ready + 1 warning), 1 error**. Verified results:

| Test | Result I recorded |
|---|---|
| B01 not an excel file | as expected: blocked: cannot import / error: This file could not be read as an Excel workbook (.xlsx). Please use the downloaded template. |
| B02 old .xls extension | as expected: rejected / HTTP 400: The workbook must be an .xlsx file. Use the downloaded template. |
| B03 empty template | as expected: blocked: cannot import / error: No rows were found. Fill in at least one tab, starting from row 5, and upload again. |
| B04 missing product_code column | as expected: blocked: cannot import / error: The "Products" tab is missing required column(s): product_code. Use the downloaded template. |
| B05 Products tab renamed -> silently ignored | as expected: accepted / file accepted: 1 ready (the Products tab was ignored WITHOUT any warning: F-06) |
| B06 unknown + duplicate column | as expected: accepted / warning: Unknown column(s) on "Products" will be ignored: colour_theme // warning: Column(s) appear twice on "Products", only the first is used: price |
| B07 header on row 3 | as expected: accepted / file accepted: 1 ready |
| B08 no help rows | as expected: accepted / file accepted: 1 ready |
| B09 501 rows | as expected: blocked: cannot import / error: The "Animals" tab has 501 rows. The maximum is 500 per upload. Please split the file. |
| B10 friendly header names (Product Code, TITLE, Image 1) | as expected: accepted / file accepted: 1 ready |
| B11 wrong header names | as expected: blocked: cannot import / error: Could not find the column names on the "Products" tab. Use the downloaded template and keep row 1 as it is. |
| B12 blank rows between data | as expected: accepted / file accepted: 2 ready |
| Z1 corrupt images zip | as expected: blocked: cannot import / error: The images file could not be read as a ZIP. Please upload a .zip file. |
| Z2 zip with no pictures | as expected: accepted / warning: The images ZIP does not contain any jpg, png or webp pictures. |
| Z3 images file is .rar | as expected: rejected / HTTP 400: The images file must be a .zip. |
| product row but NO images zip at all | as expected: accepted / file accepted: 1 error |
| CSV 1_comma_utf8_bom | as expected: accepted / file accepted: 4 ready, 1 warning, 1 error (error row is reported by text-line number) |
| CSV 2_semicolon_utf8_bom | as expected: accepted / file accepted: 4 ready, 1 warning, 1 error |
| CSV 3_tab_separated | as expected: accepted / file accepted: 4 ready, 1 warning, 1 error |
| CSV 4_comma_no_bom_lf | as expected: accepted / file accepted: 4 ready, 1 warning, 1 error |
| CSV 5_bare_header_only | as expected: accepted / file accepted: 4 ready, 1 warning, 1 error |
| CSV 6 UTF-16 "Unicode text" (negative: expected to be rejected cleanly) | FINDING: accepted / file accepted: 1 ready, 21 error (garbage rows instead of a clear rejection: F-05) |
| CSV 7 only products + variants | as expected: accepted / file accepted: 1 ready, 3 error |

Notes: in CSV files the reported row number is the **text line** (a description with line breaks moves the next record down), not the row Excel would show. Rows of the Excel files are real Excel rows.

### Stage 9: API-level checks (Postman / curl)
All verified against the real router: bad id -> 400, commit twice -> 409, mode X -> 400, no files -> 400, report.csv works, unknown id -> 404. Edit endpoints: stale baseVersion -> 409, unknown column -> 400, unknown tab -> 400, row that does not exist -> 404, value over the length limit -> 400, empty edits list -> 400, POST with unknown column -> 400, POST with no values -> 400, DELETE unknown row -> 404, settings: bad mode -> 400, settings: updateStock "maybe" -> 400, after import the draft can no longer be edited -> 409, commit after the ZIP vanished -> 410, edit after the ZIP vanished -> 410, commit of a discarded draft -> 409/404.

## 4. Database / storefront checklist after Import #1 and #2 (all verified)
- [x] import finished "done"
- [x] Demo Rabbits created with all fields
- [x] Demo Reptiles created hidden
- [x] Demo Birds created (name only)
- [x] "Ox" (2 chars) and 40-char animal created
- [x] "Dog" NOT created (needs approval)
- [x] rejected animals not created (Demo Ferrets, Demo Hamsters, =2+2)
- [x] Dental Care exists once under Dogs AND once under Cats
- [x] Cat Gift Sets created hidden
- [x] "Dog Bed" NOT created (needs approval)
- [x] Indoor Hutches is a child of Rabbit Hutches
- [x] BIT-OK-001: 5 photos, 6 variants, stock 40, engraving on
- [x] BIT-OK-001 variant Brown/L own price 1699
- [x] BIT-OK-001 explicit SKU BIT-SKU-001 kept; others get auto SKU
- [x] BIT-OK-001 price stored in paise (149900)
- [x] BIT-OK-004 inventory 13 (5+8+0)
- [x] BIT-OK-011 sold out (0)
- [x] BIT-OK-012 inventory 5 (inactive option not counted)
- [x] BIT-OK-006 price 89950 and MRP 119900
- [x] BIT-OK-015 has ONE photo (duplicate ignored)
- [x] BIT-OK-010 hidden + featured
- [x] BIT-OK-017 stored with capitals
- [x] BIT-OK-007 unicode title stored exactly
- [x] BIT-OK-008 200-char title / 2000-char description
- [x] BIT-OB-001 free product (price 0) imported
- [x] BIT-WN-003 created with 1 photo (bad extras skipped)
- [x] BIT-WN-001 (no stock typed) inventory 0
- [x] BIT-WN-004 engraving NOT created
- [x] BIT-WN-005 variants win: inventory 4
- [x] BIT-OK-021 under Dogs, BIT-OK-022 under Cats
- [x] BIT-RT-001 (corrupt photo) NOT saved at all
- [x] BIT-CF-* not created yet (unapproved) except control rows
- [x] BIT-CF-006 (depends on unapproved "Dog") NOT created
- [x] error products not created (ER-001..052, VE blocked)
- [x] BIT-VE-006 (control) created
- [x] BIT-ER-005 duplicate-code row did not overwrite BIT-OK-002
- [x] seeded products untouched (52 originals, each with its DEMO-nnn code)
- [x] every created product has a slug and images with url
- [x] re-check: created things now show as "exists"
- [x] Dog animal now created
- [x] Dog Bed / Dog Collar / Squeaky Toyz created after approval
- [x] BIT-CF-001/002/004/006 created after approval
- [x] CF-006 lives under Dog > Dog Hats
- [x] no duplicate BIT-OK-001 was created by the 2nd run
- [x] no duplicate animals/categories
- [x] second draft adds nothing

## 5. Findings (things the tests exposed)

| # | Severity | Finding | Where to see it |
|---|---|---|---|
| **F-07** | **High** | **A picture that Cloudinary refuses shuts the whole server down.** `cloudinary@1.41.3` leaves an internal promise rejected and its `q` library then emits `unhandledRejection` by hand; the handler in `server.js` treats it as fatal. It is a **backend bug**, not a test-pack problem: it happens on every admin upload route too (product images, banners, category covers), and also kills a running bulk import. Found on your real server; my first test rig had no such handler, so I wrongly reported this row as a graceful failure. **Fix:** `crash-fix/server.js.patch` (verified: server survives, real bugs still shut it down). | master PR-RT-001, links UL-02, any admin image upload |
| **F-08** | Medium (usability) | After a crash the screen freezes on "Importing... 13 of 15" for up to 10 minutes (the stale timer), because nothing is polling a running import any more and nothing marks it interrupted on restart. **Fix:** `crash-fix/recover.js`, called once at startup (verified). | any crash during import |
| **F-01** | Low | A subcategory name used under two different categories of the same animal in one file is **silently ignored as a "duplicate"** instead of raising the intended error ("already listed under another category in this file"). The error branch in `validate.js` can never be reached because the earlier "same subcategory" check runs first. The admin is not told the second subcategory was not created. | master SU-15 |
| **F-02** | Low (admin-only data) | `report.csv` writes names starting with `=`, `+`, `-`, `@` unescaped, so Excel may evaluate them (CSV/formula injection). Prefix such cells with a `'` or a tab. | master AN-22, download report |
| **F-03** | Medium (usability) | A price that is an Excel **formula** is rejected: `=899*1.1` is stored as `988.9000000000001` and fails "not a valid amount" although Excel shows `988.9`. Round the number in the parser (e.g. to 2 decimals) or tell users to paste values. | quirks XQ-02 |
| **F-04** | Low (cosmetic) | `summarize()` in `validate.js` initialises `total.rows` with `items.length` **and then increments it per row**, so the headline total is always **double** (214 rows shown as 428). Per-tab counts are correct. Fix: start at `0`. | any check |
| **F-05** | Low | Excel's **"Unicode Text (.txt)"** export (UTF-16) is read as UTF-8: the preview fills with NUL-character garbage rows and the file is *not* rejected. Detect the UTF-16 BOM and show "save as CSV UTF-8". | csv/6_utf16... |
| **F-06** | Low (usability) | A tab with a wrong name (e.g. `Product list`) is **silently ignored**: no warning, the other tabs import normally and the admin may not notice the products are missing. | broken_files/B05 |

**Observations (work as coded, but you may want to decide):** price `0` is accepted (BIT-OB-001); a product can be placed in an *inactive* category/animal without warning, so customers will not see it (BIT-OB-002/003); a new category/product that depends on an unapproved "needs confirmation" row looks READY in the check but is skipped on Import; partial update rows that touch the category must still include `animal`; one bad option blocks its **whole** product (including unrelated price changes); a SKU repeated inside the file is reported as "used twice" before the database owner is looked up; a product whose options change shows "update" with an empty change list (deliberate, per a code comment); categories and subcategories can be matched by slug and animals by slug (undocumented); per-colour images, `relatedProducts` and variant `imagePublicId` cannot be imported at all.

## 6. Every scenario

### File 01: master (Mode A)

| ID | Tab | Row | What it tests | Expected in the check | What happens on Import |
|---|---|---|---|---|---|
| AN-01 | Animals | 5 | NEW animal, every column filled (description, cover image from the ZIP, order 10, visible). | READY (will be created) | #1 (approve nothing): Created |
| AN-02 | Animals | 6 | NEW animal with ONLY the required name. Blank order = placed after the existing ones, blank active = visible. | READY (will be created) | #1 (approve nothing): Created |
| AN-03 | Animals | 7 | NEW animal that is hidden (is_active FALSE) with a PNG cover. | READY (will be created) | #1 (approve nothing): Created |
| AN-04 | Animals | 8 | Same animal as AN-01 typed with other capitals and spaces: duplicate inside the file is ignored with a warning. | SKIPPED (ignored row) - "Same animal as row" | #1 (approve nothing): Skipped: Same animal as row 5. This row is ignored. |
| AN-05 | Animals | 9 | EXISTING animal. Mode A: left alone ("already exists"). Nothing else filled, so B/C also change nothing. | EXISTS (left alone) - "already exists" | #1 (approve nothing): Unchanged |
| AN-06 | Animals | 10 | EXISTING animal typed in capitals: still matched. | EXISTS (left alone) - "already exists" | #1 (approve nothing): Unchanged |
| AN-07 | Animals | 11 | EXISTING animal matched by its SLUG (the real name is "Small Pets (inactive demo)"). Observed behaviour, not in the guide. | EXISTS (left alone) - "already exists" | #1 (approve nothing): Unchanged |
| AN-08 | Animals | 12 | NEW name that looks like the existing "Dogs": needs the admin to confirm (SIMILAR_NAME). Created only if approved. | NEEDS CONFIRMATION - animal_name: "looks like" (suggests Dogs) | #1 (approve nothing): Skipped: Not confirmed by the admin / #2 (approve all): Created |
| AN-09 | Animals | 13 | Name too short (1 character, minimum 2). | ERROR (not imported) - animal_name: "too short" | #1 (approve nothing): Not imported (error) |
| AN-10 | Animals | 14 | Boundary: exactly 2 characters is allowed. | READY (will be created) | #1 (approve nothing): Created |
| AN-11 | Animals | 15 | Boundary: exactly 40 characters is allowed. | READY (will be created) | #1 (approve nothing): Created |
| AN-12 | Animals | 16 | Name too long (41 characters, maximum 40). | ERROR (not imported) - animal_name: "too long" | #1 (approve nothing): Not imported (error) |
| AN-13 | Animals | 17 | Name has no letter or number, so no usable slug can be made. | ERROR (not imported) - animal_name: "at least one letter or number" | #1 (approve nothing): Not imported (error) |
| AN-14 | Animals | 18 | Description of 501 characters (maximum 500). | ERROR (not imported) - description: "too long" | #1 (approve nothing): Not imported (error) |
| AN-15 | Animals | 19 | display_order is not a number. This bad row is also used later to show PARENT_ERROR on categories and products. | ERROR (not imported) - display_order: "not a whole number" | #1 (approve nothing): Not imported (error) |
| AN-16 | Animals | 20 | display_order above 9999. | ERROR (not imported) - display_order: "between 0 and 9999" | #1 (approve nothing): Not imported (error) |
| AN-17 | Animals | 21 | is_active must be TRUE or FALSE. | ERROR (not imported) - is_active: "TRUE or FALSE" | #1 (approve nothing): Not imported (error) |
| AN-18 | Animals | 22 | Required name is empty. | ERROR (not imported) - animal_name: "required" | #1 (approve nothing): Not imported (error) |
| AN-19 | Animals | 23 | Cover image filename that is not in the ZIP. | ERROR (not imported) - image: "not found in the images ZIP" | #1 (approve nothing): Not imported (error) |
| AN-20 | Animals | 24 | Cover image is a .gif (only jpg, jpeg, png, webp allowed). | ERROR (not imported) - image: "must be a jpg" | #1 (approve nothing): Not imported (error) |
| AN-21 | Animals | 25 | Cover image link that is not a valid URL. | ERROR (not imported) - image: "not a valid link" | #1 (approve nothing): Not imported (error) |
| AN-22 | Animals | 26 | SECURITY PROBE: a name that starts with "=" (spreadsheet formula injection). It has an error on purpose so it is never created. Download the report CSV and open it in Excel: the cell must NOT be evaluated. | ERROR (not imported) - is_active: "TRUE or FALSE" | #1 (approve nothing): Not imported (error) |
| CA-01 | Categories | 5 | NEW category under an EXISTING animal, every column filled. | READY (will be created) | #1 (approve nothing): Created |
| CA-02 | Categories | 6 | NEW category, only required columns. | READY (will be created) | #1 (approve nothing): Created |
| CA-03 | Categories | 7 | Same category NAME under a different animal is allowed (names are unique per animal only). | READY (will be created) | #1 (approve nothing): Created |
| CA-04 | Categories | 8 | NEW category under a NEW animal defined in this same file (AN-01). | READY (will be created) | #1 (approve nothing): Created |
| CA-05 | Categories | 9 | Second category under the new animal. | READY (will be created) | #1 (approve nothing): Created |
| CA-06 | Categories | 10 | Category under the new animal that has only a name (AN-02). | READY (will be created) | #1 (approve nothing): Created |
| CA-07 | Categories | 11 | Animal typo: not found, the check suggests "Dogs". | ERROR (not imported) - animal: "was not found" (suggests Dogs) | #1 (approve nothing): Not imported (error) |
| CA-08 | Categories | 12 | Typo of an animal that is NEW in this file: suggestion comes from the file too ("Demo Rabbits"). | ERROR (not imported) - animal: "was not found" (suggests Demo Rabbits) | #1 (approve nothing): Not imported (error) |
| CA-09 | Categories | 13 | Parent animal row (AN-15) has an error, so this row says "fix it first" (PARENT_ERROR). | ERROR (not imported) - animal: "has a problem" | #1 (approve nothing): Not imported (error) |
| CA-10 | Categories | 14 | "Dog Collars" is already a SUBCATEGORY of Dogs. One name can be used once per animal. | ERROR (not imported) - category_name: "already used as a SUBCATEGORY" | #1 (approve nothing): Not imported (error) |
| CA-11 | Categories | 15 | NEW name very close to the existing "Dog Beds": needs confirmation. | NEEDS CONFIRMATION - category_name: "looks like" (suggests Dog Beds) | #1 (approve nothing): Skipped: Not confirmed by the admin / #2 (approve all): Created |
| CA-12 | Categories | 16 | EXISTING category, nothing else filled. Mode A: unchanged. | EXISTS (left alone) - "already exists" | #1 (approve nothing): Unchanged |
| CA-13 | Categories | 17 | Duplicate of CA-01 (other capitals): ignored with a warning. | SKIPPED (ignored row) - "Same category as row" | #1 (approve nothing): Skipped: Same category as row 5. This row is ignored. |
| CA-14 | Categories | 18 | group contains characters that are not allowed. Also used later to show PARENT_ERROR on a subcategory and a product. | ERROR (not imported) - group: "letters, numbers and dashes" | #1 (approve nothing): Not imported (error) |
| CA-15 | Categories | 19 | Required category_name is empty. | ERROR (not imported) - category_name: "required" | #1 (approve nothing): Not imported (error) |
| CA-16 | Categories | 20 | Required animal is empty. | ERROR (not imported) - animal: "required" | #1 (approve nothing): Not imported (error) |
| CA-17 | Categories | 21 | category_name too short. | ERROR (not imported) - category_name: "too short" | #1 (approve nothing): Not imported (error) |
| CA-18 | Categories | 22 | NEW category that is hidden (is_active FALSE). | READY (will be created) | #1 (approve nothing): Created |
| CA-19 | Categories | 23 | NEW category under the INACTIVE existing animal, animal given by slug. No warning is shown that it will be hidden. | READY (will be created) | #1 (approve nothing): Created |
| CA-20 | Categories | 24 | DEPENDS ON AN-08. The animal "Dog" is only a pending "confirm". The check shows this row as Ready (it sees AN-08), but if AN-08 is NOT approved when you Import, this row is skipped ("Animal does not exist (it was not created)"). | READY (will be created) | #1 (approve nothing): Skipped: Animal "dog" does not exist (it was not created) / #2 (approve all): Created |
| SU-01 | Subcategories | 5 | NEW subcategory under an EXISTING category, all columns filled. | READY (will be created) | #1 (approve nothing): Created |
| SU-02 | Subcategories | 6 | NEW subcategory under a category that is NEW in this file (CA-01). | READY (will be created) | #1 (approve nothing): Created |
| SU-03 | Subcategories | 7 | Whole chain new: new animal > new category > new subcategory. | READY (will be created) | #1 (approve nothing): Created |
| SU-04 | Subcategories | 8 | Second subcategory in the same new chain. | READY (will be created) | #1 (approve nothing): Created |
| SU-05 | Subcategories | 9 | NEW subcategory under an existing category that already has 2 subcategories. | READY (will be created) | #1 (approve nothing): Created |
| SU-06 | Subcategories | 10 | Category typo: not found, suggests "Dog Toys". | ERROR (not imported) - category: "was not found" (suggests Dog Toys) | #1 (approve nothing): Not imported (error) |
| SU-07 | Subcategories | 11 | The "category" given is actually a subcategory. | ERROR (not imported) - category: "is a subcategory" | #1 (approve nothing): Not imported (error) |
| SU-08 | Subcategories | 12 | Subcategory name equals an existing CATEGORY of the same animal. | ERROR (not imported) - subcategory_name: "already used as a CATEGORY" | #1 (approve nothing): Not imported (error) |
| SU-09 | Subcategories | 13 | Subcategory name already exists under ANOTHER category of Dogs. | ERROR (not imported) - subcategory_name: "already exists under another category" | #1 (approve nothing): Not imported (error) |
| SU-10 | Subcategories | 14 | EXISTING subcategory under its correct parent. Mode A: unchanged. | EXISTS (left alone) - "already exists" | #1 (approve nothing): Unchanged |
| SU-11 | Subcategories | 15 | NEW name very close to the existing sibling "Dog Collars". | NEEDS CONFIRMATION - subcategory_name: "looks like" (suggests Dog Collars) | #1 (approve nothing): Skipped: Not confirmed by the admin / #2 (approve all): Created |
| SU-12 | Subcategories | 16 | Duplicate of SU-01 (other capitals): ignored with a warning. | SKIPPED (ignored row) - "Same subcategory as row" | #1 (approve nothing): Skipped: Same subcategory as row 5. This row is ignored. |
| SU-13 | Subcategories | 17 | Parent category row (CA-14) has an error: PARENT_ERROR. | ERROR (not imported) - category: "has a problem" | #1 (approve nothing): Not imported (error) |
| SU-14 | Subcategories | 18 | NEW subcategory under the new category "Dental Care" of Dogs (not the one of Cats). | READY (will be created) | #1 (approve nothing): Created |
| SU-15 | Subcategories | 19 | FINDING F-01. "Waterproof Coats" is already listed under ANOTHER category in this file (SU-02). The code has an error message for exactly this, but it can never be reached: the row is silently IGNORED as a "duplicate" instead, so the admin is not told the subcategory was not created under "Dental Care". | SKIPPED (ignored row) - "Same subcategory as row" | #1 (approve nothing): Skipped: Same subcategory as row 6. This row is ignored. |
| SU-16 | Subcategories | 20 | Required subcategory_name is empty. | ERROR (not imported) - subcategory_name: "required" | #1 (approve nothing): Not imported (error) |
| SU-17 | Subcategories | 21 | Both animal and category are empty (two errors on one row). | ERROR (not imported) - animal: "required"; category: "required" | #1 (approve nothing): Not imported (error) |
| SU-18 | Subcategories | 22 | Invalid group. Also used later to show PARENT_ERROR on a product. | ERROR (not imported) - group: "letters, numbers and dashes" | #1 (approve nothing): Not imported (error) |
| SU-19 | Subcategories | 23 | NEW name very close to a subcategory that is NEW in this file ("Squeaky Toys"). | NEEDS CONFIRMATION - subcategory_name: "looks like" (suggests Squeaky Toys) | #1 (approve nothing): Skipped: Not confirmed by the admin / #2 (approve all): Created |
| PR-OK-001 | Products | 5 | EVERY column filled: 5 photos (jpg/png/webp), subcategory, 4 highlights, 4 info boxes, engraving with fee, 6 variants (see VA-001..006). Stock cell is empty on purpose (stock comes from the variants). | READY (will be created) | #1 (approve nothing): Created |
| PR-OK-002 | Products | 6 | MINIMAL product: only the required columns + stock. Category chosen WITHOUT a subcategory although Cat Toys has subcategories. | READY (will be created) | #1 (approve nothing): Created |
| PR-OK-003 | Products | 7 | Product in an EXISTING subcategory. | READY (will be created) | #1 (approve nothing): Created |
| PR-OK-004 | Products | 8 | Product in a category AND subcategory that are NEW in this file (CA-01, SU-02). Size-only variants (VA-007..009). | READY (will be created) | #1 (approve nothing): Created |
| PR-OK-005 | Products | 9 | Whole chain new (animal, category, subcategory) + a heavy, large parcel. | READY (will be created) | #1 (approve nothing): Created |
| PR-OK-006 | Products | 10 | Price with paise (899.50 becomes 89950 paise) and an MRP higher than the price (a discount shows). | READY (will be created) | #1 (approve nothing): Created |
| PR-OK-007 | Products | 11 | Hindi, emoji, curly quotes, < > & %, a line break and HTML-looking text. Check the product page shows it exactly as typed (no HTML injected, no double escaping) and search finds it. | READY (will be created) | #1 (approve nothing): Created |
| PR-OK-008 | Products | 12 | Boundary: title of exactly 200 characters and description of exactly 2000. | READY (will be created) | #1 (approve nothing): Created |
| PR-OK-009 | Products | 13 | Smallest allowed values: 3-character title, 10-character description, price 1 rupee, stock 0 (out of stock, no warning because 0 was typed). | READY (will be created) | #1 (approve nothing): Created |
| PR-OK-010 | Products | 14 | Product that is HIDDEN (is_active FALSE) but featured and bestseller. life_stage typed in capitals is accepted. | READY (will be created) | #1 (approve nothing): Created |
| PR-OK-011 | Products | 15 | All variants have stock 0 (VA-010, VA-011): the product total is 0, sold out although it has options. | READY (will be created) | #1 (approve nothing): Created |
| PR-OK-012 | Products | 16 | One variant is inactive (VA-013). Product stock must count only ACTIVE variants (5, not 12). | READY (will be created) | #1 (approve nothing): Created |
| PR-OK-013 | Products | 17 | A product with exactly ONE variant (VA-014). | READY (will be created) | #1 (approve nothing): Created |
| PR-OK-014 | Products | 18 | Variants with their own SKU, price and MRP (VA-015, VA-016). SKU typed in lower case is stored in capitals. | READY (will be created) | #1 (approve nothing): Created |
| PR-OK-015 | Products | 19 | Cell says FOLDER-PHOTO.JPG but the ZIP has photos/dogs/folder-photo.jpg: capitals and folders do not matter. image_2 repeats image_1, so only ONE photo is kept. | READY (will be created) | #1 (approve nothing): Created |
| PR-OK-016 | Products | 20 | Photo filename with spaces. | READY (will be created) | #1 (approve nothing): Created |
| PR-OK-017 | Products | 21 | product_code in lower case (stored BIT-OK-017) and animal/category typed in other capitals. | READY (will be created) | #1 (approve nothing): Created |
| PR-OK-018 | Products | 22 | Category and subcategory typed as their SLUGS. Observed behaviour, not in the guide. | READY (will be created) | #1 (approve nothing): Created |
| PR-OK-019 | Products | 23 | Boundary: exactly 20 tags and exactly 5 badges. | READY (will be created) | #1 (approve nothing): Created |
| PR-OK-020 | Products | 24 | Boundary: engraving with 6 lines x 60 characters, required, free (fee 0). | READY (will be created) | #1 (approve nothing): Created |
| PR-OK-021 | Products | 25 | Product in "Dental Care" > "Dental Chews", both NEW and under DOGS (a "Dental Care" also exists for Cats). | READY (will be created) | #1 (approve nothing): Created |
| PR-OK-022 | Products | 26 | Product in the NEW "Dental Care" of CATS: it must land under Cats, not Dogs. | READY (will be created) | #1 (approve nothing): Created |
| PR-OK-023 | Products | 27 | Product under the new animal that has only a name (AN-02). | READY (will be created) | #1 (approve nothing): Created |
| PR-OB-001 | Products | 28 | OBSERVATION: price 0 is accepted without any warning (a free product). Decide if that should be blocked. | READY (will be created) | #1 (approve nothing): Created |
| PR-OB-002 | Products | 29 | OBSERVATION: product placed in an INACTIVE category (Dog Travel Accessories). Imports with no warning, but customers will not see it. | READY (will be created) | #1 (approve nothing): Created |
| PR-OB-003 | Products | 30 | OBSERVATION: product under the INACTIVE animal. Imports with no warning, but customers will not see it. | READY (will be created) | #1 (approve nothing): Created |
| PR-OB-004 | Products | 31 | Boundary: highest allowed price (Rs 1 crore) and highest allowed stock (1,000,000). | READY (will be created) | #1 (approve nothing): Created |
| PR-OB-005 | Products | 32 | MRP equal to price: no warning and no discount shown. | READY (will be created) | #1 (approve nothing): Created |
| PR-WN-001 | Products | 33 | Stock cell empty on a product without variants: warning "the product will be out of stock". | WARNING (still imports) - stock: "out of stock" | #1 (approve nothing): Created |
| PR-WN-002 | Products | 34 | MRP lower than price: warning, no discount will be shown. | WARNING (still imports) - mrp: "lower than the price" | #1 (approve nothing): Created |
| PR-WN-003 | Products | 35 | Extra photos (image_2, image_3) problems are only WARNINGS: the product is created with 1 photo. | WARNING (still imports) - image_2: "was not found"; image_3: "must be a jpg" | #1 (approve nothing): Created |
| PR-WN-004 | Products | 36 | personalization_* filled but personalization_enabled is blank: warning, engraving is NOT created. | WARNING (still imports) - personalization_enabled: "ignored" | #1 (approve nothing): Created |
| PR-WN-005 | Products | 37 | Product has variant rows (VA-017) AND fills stock + color + size: both are ignored, two warnings. | WARNING (still imports) - stock: "ignored"; color: "ignored" | #1 (approve nothing): Created |
| PR-CF-001 | Products | 38 | Same title as a product already in your DB (seeded "Velvet Plush Collar", code DEMO-001, not part of this file) in the same category: POSSIBLE_DUPLICATE, created only if approved. | NEEDS CONFIRMATION - title: "made by hand" | #1 (approve nothing): Skipped: Not confirmed by the admin / #2 (approve all): Created |
| PR-CF-002 | Products | 39 | Same title in other capitals, other subcategory level: still a duplicate (the check is per top category, ignoring capitals). Gets TWO confirm notes (the DB product and PR-CF-001 of this file). | NEEDS CONFIRMATION - title: "Possible duplicate" | #1 (approve nothing): Skipped: Not confirmed by the admin / #2 (approve all): Created |
| PR-CF-003 | Products | 40 | First of two rows with the same title: this one is fine. | READY (will be created) | #1 (approve nothing): Created |
| PR-CF-004 | Products | 41 | Second row with the SAME title in the SAME category but another code: possible duplicate inside the file. | NEEDS CONFIRMATION - title: "another row in this file" | #1 (approve nothing): Skipped: Not confirmed by the admin / #2 (approve all): Created |
| PR-CF-005 | Products | 42 | NEGATIVE CONTROL: the seeded title but in a DIFFERENT category (Cats > Cat Toys): not a duplicate, imports normally. | READY (will be created) | #1 (approve nothing): Created |
| PR-CF-006 | Products | 43 | DEPENDS ON AN-08 and CA-20 (animal "Dog" > category "Dog Hats", both new and unconfirmed). Ready in the check; skipped on Import unless AN-08 is approved. | READY (will be created) | #1 (approve nothing): Skipped: Animal "dog" does not exist (it was not created) / #2 (approve all): Created |
| PR-RT-001 | Products | 44 | RUNTIME FAILURE (FINDING F-07: on an unfixed server this row CRASHES THE WHOLE SERVER, see crash-fix/): broken-image.jpg is not a real picture. The check cannot know, so it says Ready; on Import Cloudinary refuses it and this row FAILS while every other row still imports and no half-made product is saved. | READY (will be created) | #1 (approve nothing): FAILED: Picture upload failed: Invalid image file |
| PR-ER-001 | Products | 45 | product_code empty. | ERROR (not imported) - product_code: "required" | #1 (approve nothing): Not imported (error) |
| PR-ER-002 | Products | 46 | product_code has spaces and a symbol. | ERROR (not imported) - product_code: "not a valid code" | #1 (approve nothing): Not imported (error) |
| PR-ER-003 | Products | 47 | product_code of 31 characters (maximum 30). | ERROR (not imported) - product_code: "not a valid code" | #1 (approve nothing): Not imported (error) |
| PR-ER-004 | Products | 48 | product_code starting with a dash. | ERROR (not imported) - product_code: "not a valid code" | #1 (approve nothing): Not imported (error) |
| PR-ER-005 | Products | 49 | product_code already used by PR-OK-002 earlier in this file. The FIRST row stays valid, this second one errors. | ERROR (not imported) - product_code: "used twice" | #1 (approve nothing): Not imported (error) |
| PR-ER-006 | Products | 50 | title empty. | ERROR (not imported) - title: "required" | #1 (approve nothing): Not imported (error) |
| PR-ER-007 | Products | 51 | title of 2 characters (minimum 3). | ERROR (not imported) - title: "too short" | #1 (approve nothing): Not imported (error) |
| PR-ER-008 | Products | 52 | title of 201 characters (maximum 200). | ERROR (not imported) - title: "too long" | #1 (approve nothing): Not imported (error) |
| PR-ER-009 | Products | 53 | description of 9 characters (minimum 10). | ERROR (not imported) - description: "too short" | #1 (approve nothing): Not imported (error) |
| PR-ER-010 | Products | 54 | description of 2001 characters (maximum 2000). | ERROR (not imported) - description: "too long" | #1 (approve nothing): Not imported (error) |
| PR-ER-011 | Products | 55 | price empty. | ERROR (not imported) - price: "required" | #1 (approve nothing): Not imported (error) |
| PR-ER-012 | Products | 56 | price typed with the rupee sign. | ERROR (not imported) - price: "not a valid amount" | #1 (approve nothing): Not imported (error) |
| PR-ER-013 | Products | 57 | price typed with a thousands comma. | ERROR (not imported) - price: "not a valid amount" | #1 (approve nothing): Not imported (error) |
| PR-ER-014 | Products | 58 | price with 3 decimals. | ERROR (not imported) - price: "not a valid amount" | #1 (approve nothing): Not imported (error) |
| PR-ER-015 | Products | 59 | price is text. | ERROR (not imported) - price: "not a valid amount" | #1 (approve nothing): Not imported (error) |
| PR-ER-016 | Products | 60 | price above the maximum (10000000). | ERROR (not imported) - price: "too large" | #1 (approve nothing): Not imported (error) |
| PR-ER-017 | Products | 61 | negative price. | ERROR (not imported) - price: "not a valid amount" | #1 (approve nothing): Not imported (error) |
| PR-ER-018 | Products | 62 | mrp is text. | ERROR (not imported) - mrp: "not a valid amount" | #1 (approve nothing): Not imported (error) |
| PR-ER-019 | Products | 63 | negative stock. | ERROR (not imported) - stock: "between 0 and 1000000" | #1 (approve nothing): Not imported (error) |
| PR-ER-020 | Products | 64 | stock with a decimal. | ERROR (not imported) - stock: "not a whole number" | #1 (approve nothing): Not imported (error) |
| PR-ER-021 | Products | 65 | stock is text. | ERROR (not imported) - stock: "not a whole number" | #1 (approve nothing): Not imported (error) |
| PR-ER-022 | Products | 66 | stock above 1,000,000. | ERROR (not imported) - stock: "between 0 and 1000000" | #1 (approve nothing): Not imported (error) |
| PR-ER-023 | Products | 67 | animal empty. | ERROR (not imported) - animal: "required" | #1 (approve nothing): Not imported (error) |
| PR-ER-024 | Products | 68 | animal typo: suggests "Dogs". | ERROR (not imported) - animal: "was not found" (suggests Dogs) | #1 (approve nothing): Not imported (error) |
| PR-ER-025 | Products | 69 | typo of an animal that is NEW in this file: suggests "Demo Rabbits". | ERROR (not imported) - animal: "was not found" (suggests Demo Rabbits) | #1 (approve nothing): Not imported (error) |
| PR-ER-026 | Products | 70 | category empty. | ERROR (not imported) - category: "required" | #1 (approve nothing): Not imported (error) |
| PR-ER-027 | Products | 71 | category typo: suggests "Dog Toys". | ERROR (not imported) - category: "was not found" (suggests Dog Toys) | #1 (approve nothing): Not imported (error) |
| PR-ER-028 | Products | 72 | a Dogs category used with the animal Cats. | ERROR (not imported) - category: "was not found" | #1 (approve nothing): Not imported (error) |
| PR-ER-029 | Products | 73 | the "category" is really a subcategory: tells which parent to use. | ERROR (not imported) - category: "is a subcategory" (suggests Dog Collars & Leashes) | #1 (approve nothing): Not imported (error) |
| PR-ER-030 | Products | 74 | subcategory typo: suggests "Chew Toys". | ERROR (not imported) - subcategory: "was not found" (suggests Chew Toys) | #1 (approve nothing): Not imported (error) |
| PR-ER-031 | Products | 75 | a real subcategory, but of ANOTHER category. | ERROR (not imported) - subcategory: "was not found" | #1 (approve nothing): Not imported (error) |
| PR-ER-032 | Products | 76 | category comes from a Categories row that has an error (CA-14). | ERROR (not imported) - category: "has a problem" | #1 (approve nothing): Not imported (error) |
| PR-ER-033 | Products | 77 | animal comes from an Animals row that has an error (AN-15). | ERROR (not imported) - animal: "has a problem" | #1 (approve nothing): Not imported (error) |
| PR-ER-034 | Products | 78 | subcategory comes from a Subcategories row that has an error (SU-18). | ERROR (not imported) - subcategory: "has a problem" | #1 (approve nothing): Not imported (error) |
| PR-ER-035 | Products | 79 | life_stage typo: suggests "adult". | ERROR (not imported) - life_stage: "is not valid" (suggests adult) | #1 (approve nothing): Not imported (error) |
| PR-ER-036 | Products | 80 | is_featured is not TRUE/FALSE. | ERROR (not imported) - is_featured: "TRUE or FALSE" | #1 (approve nothing): Not imported (error) |
| PR-ER-037 | Products | 81 | 21 tags (maximum 20). | ERROR (not imported) - tags: "too many" | #1 (approve nothing): Not imported (error) |
| PR-ER-038 | Products | 82 | one tag of 41 characters (maximum 40). | ERROR (not imported) - tags: "at most 40" | #1 (approve nothing): Not imported (error) |
| PR-ER-039 | Products | 83 | 6 badges (maximum 5). | ERROR (not imported) - badges: "too many" | #1 (approve nothing): Not imported (error) |
| PR-ER-040 | Products | 84 | THREE errors on one row: length is text, breadth is negative, height above 1000. All three must be listed. | ERROR (not imported) - length: "not a number"; breadth: "not a number"; height: "between 0 and 1000" | #1 (approve nothing): Not imported (error) |
| PR-ER-041 | Products | 85 | highlight of 81 characters (maximum 80). | ERROR (not imported) - highlight_1: "too long" | #1 (approve nothing): Not imported (error) |
| PR-ER-042 | Products | 86 | info box body filled but its title empty. | ERROR (not imported) - section_2_title: "section_2_title is empty" | #1 (approve nothing): Not imported (error) |
| PR-ER-043 | Products | 87 | info box title of 121 characters (maximum 120). | ERROR (not imported) - section_1_title: "too long" | #1 (approve nothing): Not imported (error) |
| PR-ER-044 | Products | 88 | THREE engraving errors on one row: 7 lines, 61 characters, fee is text. | ERROR (not imported) - personalization_max_lines: "between 1 and 6"; personalization_max_chars: "between 1 and 60"; personalization_fee: "not a valid amount" | #1 (approve nothing): Not imported (error) |
| PR-ER-045 | Products | 89 | image_1 (main photo) empty. | ERROR (not imported) - image_1: "required" | #1 (approve nothing): Not imported (error) |
| PR-ER-046 | Products | 90 | image_1 filename that is not in the ZIP. | ERROR (not imported) - image_1: "not found in the images ZIP" | #1 (approve nothing): Not imported (error) |
| PR-ER-047 | Products | 91 | image_1 is a .gif. | ERROR (not imported) - image_1: "must be a jpg" | #1 (approve nothing): Not imported (error) |
| PR-ER-048 | Products | 92 | image_1 is bigger than 5 MB (huge-photo.png is about 5.6 MB). | ERROR (not imported) - image_1: "larger than 5MB" | #1 (approve nothing): Not imported (error) |
| PR-ER-049 | Products | 93 | the ZIP contains TWO different files called dup-name.jpg (in set-a/ and set-b/). | ERROR (not imported) - image_1: "contains 2 files named" | #1 (approve nothing): Not imported (error) |
| PR-ER-050 | Products | 94 | image_1 link that is not a valid URL. | ERROR (not imported) - image_1: "not a valid link" | #1 (approve nothing): Not imported (error) |
| PR-ER-051 | Products | 95 | a web address WITHOUT https:// is read as a filename (pic.jpg) and not found in the ZIP. | ERROR (not imported) - image_1: "not found in the images ZIP" | #1 (approve nothing): Not imported (error) |
| PR-ER-052 | Products | 96 | THREE different columns wrong on one row: all three are listed, nothing is hidden behind the first. | ERROR (not imported) - price: "not a valid amount"; stock: "between 0 and 1000000"; animal: "was not found" | #1 (approve nothing): Not imported (error) |
| PR-VE-001 | Products | 97 | Option with no colour and no size (VA-E01). The product itself is valid but is BLOCKED (error on "variants") because one of its options has a problem. Fix the option and the product is released. | ERROR (not imported) - variants: "has a problem" | #1 (approve nothing): Not imported (error) |
| PR-VE-002 | Products | 98 | Options with a bad colour code (VA-E02, VA-E03). The product itself is valid but is BLOCKED (error on "variants") because one of its options has a problem. Fix the option and the product is released. | ERROR (not imported) - variants: "has a problem" | #1 (approve nothing): Not imported (error) |
| PR-VE-003 | Products | 99 | The same colour/size listed twice (VA-E04, VA-E05). The product itself is valid but is BLOCKED (error on "variants") because one of its options has a problem. Fix the option and the product is released. | ERROR (not imported) - variants: "has a problem" | #1 (approve nothing): Not imported (error) |
| PR-VE-004 | Products | 100 | Options with empty / negative stock (VA-E06, VA-E07). The product itself is valid but is BLOCKED (error on "variants") because one of its options has a problem. Fix the option and the product is released. | ERROR (not imported) - variants: "has a problem" | #1 (approve nothing): Not imported (error) |
| PR-VE-005 | Products | 101 | Option price typed with the rupee sign (VA-E08). The product itself is valid but is BLOCKED (error on "variants") because one of its options has a problem. Fix the option and the product is released. | ERROR (not imported) - variants: "has a problem" | #1 (approve nothing): Not imported (error) |
| PR-VE-006 | Products | 102 | CONTROL: first user of the SKU BIT-DUP-SKU (VA-E09). Valid and imports. | READY (will be created) | #1 (approve nothing): Created |
| PR-VE-007 | Products | 103 | Second user of the SKU BIT-DUP-SKU (VA-E10). The product itself is valid but is BLOCKED (error on "variants") because one of its options has a problem. Fix the option and the product is released. | ERROR (not imported) - variants: "has a problem" | #1 (approve nothing): Not imported (error) |
| PR-VE-008 | Products | 104 | Option SKU with a space and symbol (VA-E11). The product itself is valid but is BLOCKED (error on "variants") because one of its options has a problem. Fix the option and the product is released. | ERROR (not imported) - variants: "has a problem" | #1 (approve nothing): Not imported (error) |
| PR-VE-009 | Products | 105 | Option colour/size too long (VA-E12, VA-E13). The product itself is valid but is BLOCKED (error on "variants") because one of its options has a problem. Fix the option and the product is released. | ERROR (not imported) - variants: "has a problem" | #1 (approve nothing): Not imported (error) |
| PR-VE-010 | Products | 106 | Option with is_active "maybe" (VA-E14). The product itself is valid but is BLOCKED (error on "variants") because one of its options has a problem. Fix the option and the product is released. | ERROR (not imported) - variants: "has a problem" | #1 (approve nothing): Not imported (error) |
| PR-VE-011 | Products | 107 | The PRODUCT has the error (price) while its option (VA-E16) is fine. On Import the option is reported as "its product was not imported". | ERROR (not imported) - price: "not a valid amount" | #1 (approve nothing): Not imported (error) |
| PR-UP-001 | Products | 108 | UPDATE BASE for file 02: simple product, price 500, MRP 600, stock 20, 2 photos. | READY (will be created) | #1 (approve nothing): Created |
| PR-UP-002 | Products | 109 | UPDATE BASE for file 02: product with 3 options (VA-UP-1..3). | READY (will be created) | #1 (approve nothing): Created |
| PR-UP-003 | Products | 110 | UPDATE BASE for file 02: photos get replaced and engraving gets switched on. | READY (will be created) | #1 (approve nothing): Created |
| PR-UP-004 | Products | 111 | UPDATE BASE for file 02: product moved to another category. | READY (will be created) | #1 (approve nothing): Created |
| PR-UP-005 | Products | 112 | UPDATE BASE for file 02: re-uploaded with identical values, nothing may change. | READY (will be created) | #1 (approve nothing): Created |
| PR-UP-006 | Products | 113 | UPDATE BASE for file 02: fully loaded; file 02 sends only code + price, every other value must stay. | READY (will be created) | #1 (approve nothing): Created |
| PR-UP-007 | Products | 114 | UPDATE BASE for file 02: update rows with errors must not block the others. | READY (will be created) | #1 (approve nothing): Created |
| PR-UP-008 | Products | 115 | UPDATE BASE for file 02: owns the explicit SKU BIT-SKU-UP8 (VA-UP-4); another product tries to take it. | READY (will be created) | #1 (approve nothing): Created |
| PR-UP-009 | Products | 116 | UPDATE BASE for file 03 (Mode C): changed with NO review. | READY (will be created) | #1 (approve nothing): Created |
| PR-UP-010 | Products | 117 | UPDATE BASE for file 03 (Mode C): options updated with NO review (VA-UP-5, VA-UP-6). | READY (will be created) | #1 (approve nothing): Created |
| PR-UP-011 | Products | 118 | UPDATE BASE for file 03 (Mode C): a row with a similar-name confirm sits next to it. | READY (will be created) | #1 (approve nothing): Created |
| VA-001 | Variants | 5 | Colour + size + hex + range + explicit SKU. product_code typed in lower case still finds the product. | READY (will be created) | #1 (approve nothing): Created |
| VA-002 | Variants | 6 | Second size of the same colour. | READY (will be created) | #1 (approve nothing): Created |
| VA-003 | Variants | 7 | Third size. | READY (will be created) | #1 (approve nothing): Created |
| VA-004 | Variants | 8 | Other colour. | READY (will be created) | #1 (approve nothing): Created |
| VA-005 | Variants | 9 | Option with stock 0 (that colour/size is sold out). | READY (will be created) | #1 (approve nothing): Created |
| VA-006 | Variants | 10 | Option with its OWN price and MRP (the others use the product price 1499). | READY (will be created) | #1 (approve nothing): Created |
| VA-007 | Variants | 11 | Size-only option (no colour). | READY (will be created) | #1 (approve nothing): Created |
| VA-008 | Variants | 12 | Size-only option. | READY (will be created) | #1 (approve nothing): Created |
| VA-009 | Variants | 13 | Size-only option with stock 0. | READY (will be created) | #1 (approve nothing): Created |
| VA-010 | Variants | 14 | Colour-only option, stock 0. | READY (will be created) | #1 (approve nothing): Created |
| VA-011 | Variants | 15 | Colour-only option, stock 0 (the whole product is sold out). | READY (will be created) | #1 (approve nothing): Created |
| VA-012 | Variants | 16 | Active option, stock 5. | READY (will be created) | #1 (approve nothing): Created |
| VA-013 | Variants | 17 | INACTIVE option with stock 7: customers cannot choose it and its stock is not counted. | READY (will be created) | #1 (approve nothing): Created |
| VA-014 | Variants | 18 | The only option of the product. | READY (will be created) | #1 (approve nothing): Created |
| VA-015 | Variants | 19 | Own price 1099 and an SKU typed in lower case. | READY (will be created) | #1 (approve nothing): Created |
| VA-016 | Variants | 20 | Own price, own MRP and SKU. | READY (will be created) | #1 (approve nothing): Created |
| VA-017 | Variants | 21 | Option of the product that also filled stock/colour/size. | READY (will be created) | #1 (approve nothing): Created |
| VA-UP-1 | Variants | 22 | UPDATE BASE: Red / S stock 10. | READY (will be created) | #1 (approve nothing): Created |
| VA-UP-2 | Variants | 23 | UPDATE BASE: Red / M stock 10. | READY (will be created) | #1 (approve nothing): Created |
| VA-UP-3 | Variants | 24 | UPDATE BASE: Blue / M stock 5, own price 750. | READY (will be created) | #1 (approve nothing): Created |
| VA-UP-4 | Variants | 25 | UPDATE BASE: option that owns the explicit SKU BIT-SKU-UP8. | READY (will be created) | #1 (approve nothing): Created |
| VA-UP-5 | Variants | 26 | UPDATE BASE for Mode C: Black / S. | READY (will be created) | #1 (approve nothing): Created |
| VA-UP-6 | Variants | 27 | UPDATE BASE for Mode C: Black / M. | READY (will be created) | #1 (approve nothing): Created |
| VA-E01 | Variants | 28 | Option with NEITHER colour NOR size. The product above it is blocked. | ERROR (not imported) - color: "colour and/or a size" | #1 (approve nothing): Not imported (error) |
| VA-E02 | Variants | 29 | color_hex is a word, not #RRGGBB. | ERROR (not imported) - color_hex: "not a colour code" | #1 (approve nothing): Not imported (error) |
| VA-E03 | Variants | 30 | color_hex with only 5 digits. | ERROR (not imported) - color_hex: "not a colour code" | #1 (approve nothing): Not imported (error) |
| VA-E04 | Variants | 31 | First Red / M (fine). | READY (will be created) | #1 (approve nothing): Skipped: Its product was not imported: Has an error. Fix it and check again. |
| VA-E05 | Variants | 32 | Red / M listed AGAIN (other capitals): duplicate option. | ERROR (not imported) - color: "listed twice" | #1 (approve nothing): Not imported (error) |
| VA-E06 | Variants | 33 | stock empty (required, type 0 if none). | ERROR (not imported) - stock: "required" | #1 (approve nothing): Not imported (error) |
| VA-E07 | Variants | 34 | stock is negative. | ERROR (not imported) - stock: "between 0 and 1000000" | #1 (approve nothing): Not imported (error) |
| VA-E08 | Variants | 35 | variant_price with the rupee sign. | ERROR (not imported) - variant_price: "not a valid amount" | #1 (approve nothing): Not imported (error) |
| VA-E09 | Variants | 36 | SKU used for the first time here (fine). | READY (will be created) | #1 (approve nothing): Created |
| VA-E10 | Variants | 37 | Same SKU used again in the file (another product): SKUs must be unique. | ERROR (not imported) - variant_sku: "used twice" | #1 (approve nothing): Not imported (error) |
| VA-E11 | Variants | 38 | SKU with a space and a symbol. | ERROR (not imported) - variant_sku: "letters, numbers, dash and underscore" | #1 (approve nothing): Not imported (error) |
| VA-E12 | Variants | 39 | colour of 41 characters (maximum 40). | ERROR (not imported) - color: "too long" | #1 (approve nothing): Not imported (error) |
| VA-E13 | Variants | 40 | size of 21 characters (maximum 20). | ERROR (not imported) - size: "too long" | #1 (approve nothing): Not imported (error) |
| VA-E14 | Variants | 41 | is_active is not TRUE/FALSE. | ERROR (not imported) - is_active: "TRUE or FALSE" | #1 (approve nothing): Not imported (error) |
| VA-E15 | Variants | 42 | ORPHAN: code has the letter O instead of zero, so it is not on the Products tab. Suggests the real code. | ERROR (not imported) - product_code: "is not on the Products tab" | #1 (approve nothing): Not imported (error) |
| VA-E16 | Variants | 43 | A perfectly valid option whose PRODUCT has an error (PR-VE-011). | READY (will be created) | #1 (approve nothing): Skipped: Its product was not imported: Has an error. Fix it and check again. |

### File 02: updates (Mode B)

| ID | Tab | Row | What it tests | Expected in the check | What happens on Import |
|---|---|---|---|---|---|
| UA-01 | Animals | 5 | UPDATE an animal made by file 01: new description, order 10 to 15, hidden. Blank image = photo kept. | READY - will UPDATE (description, sortOrder, isActive) | Import 1 (stock OFF, all approved except the category move): Updated / Import 2 (stock ON, all approved): Unchanged |
| UA-02 | Animals | 6 | Existing seeded animal with nothing else filled: no change. | EXISTS (left alone) | Import 1 (stock OFF, all approved except the category move): Unchanged / Import 2 (stock ON, all approved): Unchanged |
| UC-01 | Categories | 5 | UPDATE a category made by file 01: description and group. | READY - will UPDATE (description, group) | Import 1 (stock OFF, all approved except the category move): Updated / Import 2 (stock ON, all approved): Unchanged |
| UC-02 | Categories | 6 | UPDATE a SEEDED category (it is empty, so harmless). This is the only row in the pack that changes seeded data. | READY - will UPDATE (description) | Import 1 (stock OFF, all approved except the category move): Updated / Import 2 (stock ON, all approved): Unchanged |
| UC-03 | Categories | 7 | Existing category with nothing else filled: no change. | EXISTS (left alone) | Import 1 (stock OFF, all approved except the category move): Unchanged / Import 2 (stock ON, all approved): Unchanged |
| UC-04 | Categories | 8 | NEW category whose name is close to "Dog Raincoats": confirm needed. | NEEDS CONFIRMATION - category_name: "looks like" (suggests Dog Raincoats) | Import 1 (stock OFF, all approved except the category move): Skipped: Not confirmed by the admin / Import 2 (stock ON, all approved): Skipped: Not confirmed by the admin |
| US-01 | Subcategories | 5 | UPDATE a subcategory made by file 01. | READY - will UPDATE (description) | Import 1 (stock OFF, all approved except the category move): Updated / Import 2 (stock ON, all approved): Unchanged |
| UB-01 | Products | 5 | UPDATE many fields: title, price 500>550, MRP 600>650, short text, tags, featured, stock 20>35. STOCK is only applied when "Update stock" is ON (test the file twice). | READY - will UPDATE (title, price, originalPrice, shortDescription, tags, isFeatured) / with "Update stock" ON: READY - will UPDATE (title, price, originalPrice, shortDescription, tags, isFeatured, inventory) | Import 1 (stock OFF, all approved except the category move): Updated / Import 2 (stock ON, all approved): Updated |
| UB-02 | Products | 6 | UPDATE product price 700>720 (options changed on the Variants tab: see VA rows). | READY - will UPDATE (price) | Import 1 (stock OFF, all approved except the category move): Updated / Import 2 (stock ON, all approved): Updated |
| UB-03 | Products | 7 | UPDATE photos (a filled image column REPLACES all photos: 2 become 1) and switch engraving on. | READY - will UPDATE (images, personalization) | Import 1 (stock OFF, all approved except the category move): Updated / Import 2 (stock ON, all approved): Updated |
| UB-04 | Products | 8 | MOVE a product to another category/subcategory (both created by file 01). Note: animal must be given too when the category changes. | READY - will UPDATE (taxonomy) | Import 1 (stock OFF, all approved except the category move): Skipped: Update was not approved / Import 2 (stock ON, all approved): Updated |
| UB-05 | Products | 9 | Same values as stored: nothing to change. | EXISTS (left alone) | Import 1 (stock OFF, all approved except the category move): Unchanged / Import 2 (stock ON, all approved): Unchanged |
| UB-06 | Products | 10 | PARTIAL row (code + price only). Every other value (texts, tags, highlights, info box, brand) must stay untouched: blank never erases. | READY - will UPDATE (price) | Import 1 (stock OFF, all approved except the category move): Updated / Import 2 (stock ON, all approved): Unchanged |
| UB-07 | Products | 11 | An update row with an error is skipped and does not block the rest. | ERROR (not imported) - price: "not a valid amount" | Import 1 (stock OFF, all approved except the category move): Not imported (error) / Import 2 (stock ON, all approved): Not imported (error) |
| UB-08 | Products | 12 | Code that does not exist with only code + price: treated as a NEW product, so the required columns are reported missing. | ERROR (not imported) - title: "required"; description: "required"; animal: "required"; image_1: "required" | Import 1 (stock OFF, all approved except the category move): Not imported (error) / Import 2 (stock ON, all approved): Not imported (error) |
| UB-09 | Products | 13 | A brand-new product in the same file as updates (creates and updates mix freely). | READY (will be created) | Import 1 (stock OFF, all approved except the category move): Skipped: Product BIT-NW-001 was created by someone else since the check. Check the file again to update it. / Import 2 (stock ON, all approved): Updated |
| UB-10 | Products | 14 | Same code twice in the file: the second row is an error, the first one still applies. | ERROR (not imported) - product_code: "used twice" | Import 1 (stock OFF, all approved except the category move): Not imported (error) / Import 2 (stock ON, all approved): Not imported (error) |
| UB-11 | Products | 15 | Category typo on an update: error with suggestion, product not touched. | ERROR (not imported) - category: "was not found" (suggests Dog Toys) | Import 1 (stock OFF, all approved except the category move): Not imported (error) / Import 2 (stock ON, all approved): Not imported (error) |
| UB-13 | Products | 16 | Product row of a product that gets a conflicting option below. The error on the option BLOCKS this product row. | ERROR (not imported) - variants: "has a problem" | Import 1 (stock OFF, all approved except the category move): Not imported (error) / Import 2 (stock ON, all approved): Not imported (error) |
| VB-01 | Variants | 5 | UPDATE option stock 10>15 (only applied when "Update stock" is ON). | EXISTS (left alone) / with "Update stock" ON: READY - will UPDATE (variant.stock) | Import 1 (stock OFF, all approved except the category move): Unchanged / Import 2 (stock ON, all approved): Updated |
| VB-02 | Variants | 6 | UPDATE option price 750>800. | READY - will UPDATE (variant.price) | Import 1 (stock OFF, all approved except the category move): Updated / Import 2 (stock ON, all approved): Unchanged |
| VB-03 | Variants | 7 | NEW option added to an existing product. | READY (will be created) | Import 1 (stock OFF, all approved except the category move): Created / Import 2 (stock ON, all approved): Unchanged |
| VB-04 | Variants | 8 | UPDATE: switch an option off (is_active FALSE). | READY - will UPDATE (variant.isActive) | Import 1 (stock OFF, all approved except the category move): Updated / Import 2 (stock ON, all approved): Unchanged |
| VB-05 | Variants | 9 | SKU BIT-SKU-UP8 already belongs to product BIT-UP-008 (made by file 01): error "already used by". | ERROR (not imported) - variant_sku: "already used by" | Import 1 (stock OFF, all approved except the category move): Not imported (error) / Import 2 (stock ON, all approved): Not imported (error) |

### File 03: updates (Mode C)

| ID | Tab | Row | What it tests | Expected in the check | What happens on Import |
|---|---|---|---|---|---|
| CA-01 | Animals | 5 | UPDATE applied automatically. | READY - will UPDATE (description, sortOrder) | Runs by itself on upload: Updated |
| CC-01 | Categories | 5 | Similar-name NEW category: Mode C never guesses, so it is skipped (needs a human). | NEEDS CONFIRMATION - category_name: "looks like" (suggests Dog Toys) | Runs by itself on upload: Skipped: Needs a human decision (similar name or possible duplicate). Mode C does not apply these automatically. Check it in Mode A or B. |
| UC-01 | Products | 5 | UPDATE applied without review. Stock 12>20 only if Update stock is ON. | READY - will UPDATE (title, price) / with "Update stock" ON: READY - will UPDATE (title, price, inventory) | Runs by itself on upload: Updated |
| UC-02 | Products | 6 | Product row whose own values are identical but whose OPTIONS change (VC-02): it still shows "will update" with an empty change list. This is by design (code comment: "products that look unchanged but have changed options must stay update"). | READY - will UPDATE | Runs by itself on upload: Updated |
| UC-03 | Products | 7 | Error row: skipped in Mode C, others still applied. | ERROR (not imported) - price: "not a valid amount" | Runs by itself on upload: Not imported (error) |
| UC-04 | Products | 8 | New product created automatically. | READY (will be created) | Runs by itself on upload: Created |
| UC-05 | Products | 9 | Possible-duplicate title: skipped in Mode C (no approval possible). | NEEDS CONFIRMATION - title: "Possible duplicate" | Runs by itself on upload: Skipped: Needs a human decision (similar name or possible duplicate). Mode C does not apply these automatically. Check it in Mode A or B. |
| UC-06 | Products | 10 | Product row for the SKU control below. | EXISTS (left alone) | Runs by itself on upload: Unchanged |
| VC-01 | Variants | 5 | UPDATE option stock 10>3 (only with Update stock ON). | EXISTS (left alone) / with "Update stock" ON: READY - will UPDATE (variant.stock) | Runs by itself on upload: Unchanged |
| VC-02 | Variants | 6 | UPDATE option price (own price 950). | READY - will UPDATE (variant.price) | Runs by itself on upload: Updated |
| VC-03 | Variants | 7 | Option keeps its OWN explicit SKU: being the owner is not a conflict, nothing changes. | EXISTS (left alone) | Runs by itself on upload: Unchanged |

### File 04: image links

| ID | Tab | Row | What it tests | Expected in the check | What happens on Import |
|---|---|---|---|---|---|
| AN-UL-01 | Animals | 5 | Animal cover photo from a link. | READY (will be created) | Created (needs the server to reach the link) |
| PR-UL-01 | Products | 5 | Photo given as an https:// link. The check says Ready; on Import Cloudinary downloads it (needs internet on the server). | READY (will be created) | Created (needs the server to reach the link) |
| PR-UL-02 | Products | 6 | RUNTIME FAILURE (FINDING F-07: may crash an unfixed server, see crash-fix/): a well-formed link that cannot be downloaded. Check = Ready, Import = this row FAILS ("Picture upload failed"), nothing half-saved. | READY (will be created) | FAILS: picture cannot be downloaded |
| PR-UL-03 | Products | 7 | Mix: main photo from the ZIP, second photo from a link. | READY (will be created) | Created (needs the server to reach the link) |
| PR-UL-04 | Products | 8 | Link WITHOUT a file extension. Observed: accepted by the check. | READY (will be created) | Created (needs the server to reach the link) |
| PR-UL-05 | Products | 9 | Plain http:// link (not https). Observed: see result in the plan. | READY (will be created) | Created (needs the server to reach the link) |
| PR-UL-06 | Products | 10 | ftp:// link: not a link the importer understands, read as a filename. | ERROR (not imported) - image_1: "not found in the images ZIP" | Created (needs the server to reach the link) |

### File 05: Excel quirks

| ID | Tab | Row | What it tests | Expected in the check | What happens on Import |
|---|---|---|---|---|---|
| PR-XQ-01 | Products | 5 | Price is a NUMBER displayed with a rupee format (shows ₹899). The real value is 899, so it works. | READY (will be created) | Created |
| PR-XQ-02 | Products | 6 | FINDING F-03. Price is a FORMULA (=899*1.1). Excel shows 988.9 but the stored result is 988.9000000000001, which is rejected as "not a valid amount". Any computed price can hit this: paste as values first. | ERROR (not imported) - price: "not a valid amount" | Not imported |
| PR-XQ-03 | Products | 7 | Price typed as TEXT "899" (green triangle in Excel). Works. | READY (will be created) | Created |
| PR-XQ-04 | Products | 8 | Real Excel TRUE/FALSE booleans (not text). Work. | READY (will be created) | Created |
| PR-XQ-05 | Products | 9 | Cell where Excel made the filename a clickable hyperlink. The visible text is used. | READY (will be created) | Created |
| PR-XQ-06 | Products | 10 | Title with mixed bold formatting (rich text). Plain text is read. | READY (will be created) | Created |
| PR-XQ-07 | Products | 11 | product_code stored as a NUMBER (12345). Read as the code "12345". | READY (will be created) | Created |
| PR-XQ-08 | Products | 12 | Description with line breaks and a tab (Alt+Enter in Excel). | READY (will be created) | Created |
| PR-XQ-09 | Products | 13 | Names with NON-BREAKING spaces (common when pasting from the web). Trimmed and matched. | READY (will be created) | Created |
| PR-XQ-10 | Products | 14 | Title is a text FORMULA. The calculated result is imported. | READY (will be created) | Created |
| PR-XQ-11 | Products | 15 | Price cell shows an Excel error (#N/A from a failed lookup). | ERROR (not imported) - price: "price" | Not imported |
| PR-XQ-12 | Products | 16 | Leading and trailing spaces everywhere. | READY (will be created) | Created |
| PR-XQ-13 | Products | 17 | Price as a number with paise (899.5). | READY (will be created) | Created |
| PR-XQ-14 | Products | 18 | ZERO-WIDTH space hidden after the animal name (invisible copy/paste artefact). Observed: still matches. | READY (will be created) | Created |
| PR-XQ-15 | Products | 19 | Number cells: stock 15, price 10.1. | READY (will be created) | Created |
| PR-XQ-16 | Products | 20 | A formula that produces a 2500-character description: over the 2000 limit. | ERROR (not imported) - description: "too long" | Not imported |

## 7. What I could not verify
- **Real Cloudinary**: replaced by a fake server (it rejects non-image bytes, so the corrupt-photo scenario is realistic, but real Cloudinary limits, timeouts and transformations were not exercised). The clean-up's picture deletion reuses your `destroyCloudinary` but was run with `--keep-images`.
- **Real MongoDB / Atlas**: I used a Mongo-compatible server (FerretDB). Same Mongoose models and indexes, but not identical to Atlas.
- **Login and permissions**: the router was mounted with a stub admin user. Authentication, admin-only access and rate limits were not tested.
- **The browser screens**: I tested the API the screens call, not the front-end itself. Items such as "what the page shows for the 428 total" are inferred from the API.
- **Real restarts and timing**: server restart during an import, the stale-job detection, 24-hour photo expiry (I simulated it by deleting the ZIP), true simultaneous imports, and performance with 500 rows x many photos.
- Link scenarios in file 04 that need the internet (UL-01, UL-03) were only run against the fake Cloudinary.
