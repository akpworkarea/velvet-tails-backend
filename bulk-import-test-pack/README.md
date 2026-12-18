# Bulk Import Test Pack

Start here, then open **TEST_PLAN.md** for the full run order and every scenario.

## IMPORTANT: apply `crash-fix/` first
This is a BACKEND bug, not a test-pack problem: on your real server one picture that Cloudinary refuses (any admin upload, or the corrupt-photo row in file 01) shuts the whole server down. Apply `crash-fix/` (a small patch for `server.js` plus one startup line) before running Import. Details: TEST_PLAN.md findings F-07 and F-08.

## Quick start (10 minutes)
1. Make sure your **dev/test** database has the seeded demo data (`node scripts/seedDemoCatalog.js --apply`) and Cloudinary is configured.
2. In the admin Bulk Import screen upload **`excel/01_master_scenarios.xlsx`** together with **`images/images.zip`**, Mode **A**.
3. Compare the screen with the **"Test Plan" tab** inside the workbook (or section 6 of TEST_PLAN.md).
   Expected headline: **90 ready, 5 warnings, 7 need confirmation, 103 errors, 5 already exist, 4 skipped** (214 rows).
4. Import without approving anything, then check the data (checklist in TEST_PLAN.md section 4). Then upload again, approve all, import.
5. Continue with files 02 (Mode B), 03 (Mode C), 04, 05, the `csv/` and `broken_files/` folders.

Start over any time: `node scripts/cleanupBulkImportDemo.js` (dry run), then `--apply`.

## Install the two helper scripts
Copy `tools/cleanupBulkImportDemo.js` and `tools/verifyBulkImportPack.js` into your backend `scripts/` folder.
`node scripts/verifyBulkImportPack.js <path-to-this-pack> --file 01` re-checks every row without writing to the database.

## Headline results of my verification
- 214 / 214 master rows, 24 / 24 (Mode B, stock off and on) and 11 / 11 (Mode C) behave exactly as documented, on a database built by your own seed script.
- 146 end-to-end checks on what is actually stored and returned (variants, stock totals, paise prices, photo counts, "blank never erases", selective approval, idempotency, races, error isolation, on-screen editing, API status codes): 144 passed, the other 2 are findings F-02 and F-05.
- **8 findings** (F-01 to F-08) in TEST_PLAN.md section 5. The serious one is F-07 (a refused picture crashes the server); also F-03 (a price computed by an Excel formula is rejected) and F-04 (the headline row total is doubled).
- Not verified: real Cloudinary, real login/permissions, the browser UI, server restarts. See TEST_PLAN.md section 7.
