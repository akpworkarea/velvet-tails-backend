# Backend fix: a refused picture must never shut the server down

## Files in this folder and where each one goes
| File | Where it goes | What it is |
|---|---|---|
| `server.js` | replaces `server.js` in your backend root | YOUR complete server.js + the crash fix only. Use this if you want the minimum change. |
| `server.with-recover.js` | replaces `server.js` (rename it to `server.js`) | Same as above + 2 lines that call `recover.js` at startup. |
| `recover.js` | `utils/bulkImport/recover.js` (new file) | Needed ONLY if you use `server.with-recover.js`. Without this file that version will not start. |
| `server.js.patch` | not needed if you copy the full file | The same crash fix as a diff, for `patch server.js < server.js.patch`. |

Pick ONE: (A) `server.js` alone, or (B) `server.with-recover.js` + `recover.js`.

## What changed in your server.js (nothing else was touched; the "REMOVE LATER (GOOGLE AI STUDIO)" blocks are as you had them)
1. The live `process.on('unhandledRejection', ...)` handler (near the bottom): it now ignores rejections whose promise is not a native Promise
   (cloudinary's `q` library emits these by hand for files Cloudinary refuses). Real bugs still shut the server down. The log also prints the stack now.
2. Only in `server.with-recover.js`: one `import` line after `import connectDB ...`, and `.then(async () => { await markInterruptedImports(); ...`.

IMPORTANT: this was made from the server.js in the zip you uploaded. If you changed server.js since then, do not overwrite it: apply the changes by hand
(they are the two small spots above) or use `server.js.patch`.

## Verified by booting the real server.js
- sends the Cloudinary-style false alarm: server stays up (ping HTTP 200 before and after)
- sends a genuine bug (native promise rejection): server still shuts down
- with recover: a job planted as "importing" is marked "failed: The import was interrupted ..." at boot
- recover.js assumes ONE server process (see the comment inside it)
Not verified: against the real Cloudinary service.
