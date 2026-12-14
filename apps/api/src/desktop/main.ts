import type { RowDataPacket } from "mysql2/promise";
import { closeDb, createDb, type Db } from "@cashier/db";
import {
  databaseBranches,
  forgetBranch,
  linkDesktop,
  linkOrSwitch,
  resumePendingLink,
} from "./link.js";
import {
  prepareForApp,
  readDesktopManifest,
  startDesktopApi,
} from "./runtime.js";
import {
  archiveAndClearDatabase,
  DesktopStartupError,
  restoreDesktopBackup,
} from "./upgrade.js";

// One JSON line per event; the desktop shell reads them from stdout.
const emit = (event: Record<string, unknown>, done?: () => void) =>
  process.stdout.write(JSON.stringify(event) + "\n", done);

/** Passed by the desktop shell through the environment, never the command line. */
function fromShell() {
  const databaseUrl = process.env.CASHIER_DATABASE_URL ?? "";
  delete process.env.CASHIER_DATABASE_URL;
  return {
    databaseUrl,
    mysqlBin: process.env.CASHIER_MYSQL_BIN ?? "",
    dataDir: process.env.CASHIER_DATA_DIR ?? process.cwd(),
  };
}

async function restore() {
  const { databaseUrl, mysqlBin, dataDir } = fromShell();
  const db = createDb(databaseUrl);
  try {
    await restoreDesktopBackup({ db, databaseUrl, mysqlBin, dataDir });
  } finally {
    await closeDb(db);
  }
  emit({ event: "restored" });
}

/** The branch this PC holds now and its changes that never reached online. */
async function localBranch(db: Db) {
  const [rows] = await db.$client.query<RowDataPacket[]>(
    `SELECT
      (SELECT name FROM branches LIMIT 1) AS name,
      (SELECT COUNT(*) FROM sync_outbox
        WHERE seq > COALESCE((SELECT last_uploaded_seq FROM sync_state LIMIT 1), 0)
      ) AS pending`,
  );
  return {
    name: rows[0]?.name ?? "غير معروف",
    pendingChanges: Number(rows[0]?.pending ?? 0),
  };
}

/**
 * Links this PC with the one-time code the shell passes in CASHIER_LINK_CODE
 * (plan Phase 9): the database is prepared first so the branch row can be
 * stored, then the settings file is completed. CASHIER_LINK_SWITCH=1 is the
 * person's confirmed move to the code's branch: the old data is archived and
 * dropped first.
 */
async function link(settingsFile: string, manifestFile: string) {
  const { databaseUrl, mysqlBin, dataDir } = fromShell();
  const code = process.env.CASHIER_LINK_CODE ?? "";
  delete process.env.CASHIER_LINK_CODE;
  const confirmedMove = process.env.CASHIER_LINK_SWITCH === "1";
  delete process.env.CASHIER_LINK_SWITCH;
  const manifest = readDesktopManifest(manifestFile);
  const db = createDb(databaseUrl);
  const prepare = () =>
    prepareForApp(db, databaseUrl, manifestFile, manifest, {
      mysqlBin,
      dataDir,
      onBusy: () => emit({ event: "busy" }),
    });
  try {
    await prepare();
    const branch = await linkOrSwitch(confirmedMove, {
      link: () =>
        linkDesktop({
          settingsFile,
          code,
          appVersion: manifest.version,
          branches: databaseBranches(db),
        }),
      localBranch: () => localBranch(db),
      archive: async () =>
        archiveAndClearDatabase({
          db,
          databaseUrl,
          mysqlBin,
          dataDir,
          label: (await localBranch(db)).name,
        }),
      forget: () => forgetBranch(settingsFile),
      prepare,
    });
    emit({ event: "linked", branch });
  } finally {
    await closeDb(db);
  }
}

/**
 * Finishes a link a previous start accepted but did not complete. The shell
 * calls this before deciding whether to ask for a code, so a PC holding a
 * saved answer is never asked to spend another one.
 */
async function resume(settingsFile: string, manifestFile: string) {
  const { databaseUrl, mysqlBin, dataDir } = fromShell();
  const manifest = readDesktopManifest(manifestFile);
  const db = createDb(databaseUrl);
  try {
    await prepareForApp(db, databaseUrl, manifestFile, manifest, {
      mysqlBin,
      dataDir,
      onBusy: () => emit({ event: "busy" }),
    });
    const branch = await resumePendingLink({
      settingsFile,
      branches: databaseBranches(db),
    });
    if (branch) emit({ event: "linked", branch });
  } finally {
    await closeDb(db);
  }
}

async function serve(settingsFile: string, manifestFile: string) {
  const shutdown = new AbortController();
  let finish: (() => void) | undefined;
  const stopped = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const stop = () => {
    if (shutdown.signal.aborted) return;
    shutdown.abort();
    finish!();
    // Parent termination must not leave an orphan if an upstream request hangs.
    setTimeout(() => process.exit(1), 12_000).unref();
  };
  process.stdin.on("end", stop);
  process.stdin.on("error", stop);
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", (data: string) => {
    if (data.includes("shutdown")) stop();
  });
  process.stdin.resume();
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  const { databaseUrl, mysqlBin, dataDir } = fromShell();
  const runtime = await startDesktopApi(
    settingsFile,
    manifestFile,
    shutdown.signal,
    databaseUrl,
    { mysqlBin, dataDir, onBusy: () => emit({ event: "busy" }) },
  );
  try {
    emit({ event: "ready", apiUrl: runtime.apiUrl });
    await stopped;
  } finally {
    await runtime.close();
    process.stdin.destroy();
  }
}

const [settingsFile, manifestFile, command] = process.argv.slice(2);
const task =
  command === "restore-backup"
    ? restore()
    : command === "resume-link"
      ? resume(settingsFile, manifestFile)
      : command === "link-device"
        ? link(settingsFile, manifestFile)
        : settingsFile && manifestFile
          ? serve(settingsFile, manifestFile)
          : Promise.reject(
              new Error("Desktop settings and runtime manifest are required"),
            );
void task.catch((error: unknown) => {
  const message =
    error instanceof Error ? error.message : "Desktop API startup failed";
  const canRestore = error instanceof DesktopStartupError && error.canRestore;
  emit({ event: "error", message, ...(canRestore && { restore: true }) }, () =>
    process.exit(1),
  );
});
