// oxlint-disable effecttsgo/node-builtin-import -- runs once at test setup, outside any Effect runtime.
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";

// Windows 8.3 paths and macOS /var aliases must match realpath results.
// oxlint-disable-next-line t3code/no-global-process-runtime -- bootstrap runs before Effect loads.
const platform = process.platform;
if (platform === "win32" || platform === "darwin") {
  try {
    const longForm = NodeFS.realpathSync.native(NodeOS.tmpdir());
    if (platform === "darwin") process.env.TMPDIR = longForm;
    else {
      process.env.TEMP = longForm;
      process.env.TMP = longForm;
    }
  } catch {}
}
