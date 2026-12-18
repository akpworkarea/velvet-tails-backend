// utils/bulkImport/recover.js
// Call ONCE at startup, after the database is connected and BEFORE app.listen().
// A freshly started server cannot have an import in flight, so any job still marked "importing" was cut off by a
// crash/restart. Without this the screen keeps showing "Importing... 13 of 15" until the 10-minute stale timer fires.
// Uses the same status and wording as failStale() in routes/adminImport.js.
// ASSUMES ONE SERVER PROCESS. If you run several instances (PM2 cluster, multiple containers), do not use this:
// it would mark an import that another instance is still running as interrupted.
import fs from 'node:fs/promises';
import ImportJob from '../../models/ImportJob.js';

export const markInterruptedImports = async () => {
  const stuck = await ImportJob.find({ status: 'importing' }).select('_id workDir').lean();
  if (!stuck.length) return 0;
  await ImportJob.updateMany(
    { _id: { $in: stuck.map((j) => j._id) } },
    { $set: { status: 'failed', finishedAt: new Date(),
      error: 'The import was interrupted (the server restarted or stopped). Rows already created are saved; check the file again and import the rest.' } }
  );
  for (const j of stuck) if (j.workDir) await fs.rm(j.workDir, { recursive: true, force: true }).catch(() => {});
  console.warn(`Bulk import: ${stuck.length} import(s) were cut off by the restart and are now marked as interrupted.`);
  return stuck.length;
};
