import { join } from "node:path";

import { app, BrowserWindow, ipcMain, session } from "electron";
import { compare, gt } from "semver";

import { InstallUpdateResult } from "../shared/gen/experimental/boxdd/desktop_service_pb";
import { UPDATES_CALL, UPDATES_STATE_CHANGED } from "../shared/ipc";
import type {
  AppUpdateInfo,
  ProfilesResult,
  UpdateInstallResult,
  UpdatesState,
} from "../shared/ipc";
import { applicationCacheDirectory } from "./appCache";
import { parseBooleanPreference, Preference } from "./database";
import { desktopService } from "./daemon";
import { normalizeUpdateProxyAddress, UpdateConnection, type UpdateFetch } from "./updateConnection";
import { downloadUpdateFile } from "./updateDownload";
import { UpdateInstallation } from "./updateInstallation";
import {
  isChannelVersion,
  isTrustedDownloadURL,
  RELEASES_URL,
  selectWindowsAsset,
  updatesSupported,
  type UpdateAsset,
} from "./updateSource";
import { userAgent } from "./userAgent";

const RELEASES_REQUEST_TIMEOUT_MILLISECONDS = 30_000;
const UPDATES_SUPPORTED = updatesSupported(process.platform, process.arch);

function parseString(value: unknown): string {
  if (typeof value !== "string") {
    throw new Error("invalid string preference");
  }
  return value;
}

const checkUpdateEnabledPreference = new Preference(
  "check_update_enabled",
  false,
  parseBooleanPreference,
);
const updateCheckPromptedPreference = new Preference(
  "update_check_prompted",
  false,
  parseBooleanPreference,
);
const cachedUpdateInfoPreference = new Preference("cached_update_info", "", parseString);
const lastShownUpdateVersionPreference = new Preference(
  "last_shown_update_version",
  "",
  parseString,
);
const updateProxyPreference = new Preference("update_proxy", "", normalizeUpdateProxyAddress);
const updateConnection = new UpdateConnection(() =>
  session.fromPartition("may-route-updates", { cache: false }),
);
const installation = new UpdateInstallation();

const runtime = {
  info: null as AppUpdateInfo | null,
  checking: false,
  downloading: false,
  cancelling: false,
  installing: false,
  downloadProgress: 0,
};

function updatesState(): UpdatesState {
  return {
    supported: UPDATES_SUPPORTED,
    checkUpdateEnabled: checkUpdateEnabledPreference.get(),
    proxyAddress: updateProxyPreference.get(),
    prompted: updateCheckPromptedPreference.get(),
    info: runtime.info,
    checking: runtime.checking,
    downloading: runtime.downloading,
    cancelling: runtime.cancelling,
    installing: runtime.installing,
    downloadProgress: runtime.downloadProgress,
  };
}

function broadcastState(): void {
  const state = updatesState();
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.webContents.isDestroyed()) {
      window.webContents.send(UPDATES_STATE_CHANGED, state);
    }
  }
}

function shouldIncludeVersion(version: string): boolean {
  return isChannelVersion(version) && gt(version, __APP_VERSION__);
}

function setUpdateInfo(info: AppUpdateInfo | null): void {
  runtime.info = info;
  if (info === null) {
    cachedUpdateInfoPreference.set("");
    lastShownUpdateVersionPreference.set("");
  } else {
    cachedUpdateInfoPreference.set(JSON.stringify(info));
  }
  broadcastState();
}

function parseCachedUpdateInfo(cached: string): AppUpdateInfo | null {
  let value: unknown;
  try {
    value = JSON.parse(cached);
  } catch {
    return null;
  }
  if (typeof value !== "object" || value === null) {
    return null;
  }
  const candidate = value as Record<string, unknown>;
  if (
    typeof candidate.versionName !== "string" ||
    typeof candidate.releaseURL !== "string" ||
    typeof candidate.downloadURL !== "string" ||
    typeof candidate.releaseNotes !== "string" ||
    typeof candidate.isPrerelease !== "boolean" ||
    typeof candidate.fileSize !== "number" ||
    !isTrustedDownloadURL(candidate.versionName, candidate.downloadURL)
  ) {
    return null;
  }
  return {
    versionName: candidate.versionName,
    releaseURL: candidate.releaseURL,
    downloadURL: candidate.downloadURL,
    releaseNotes: candidate.releaseNotes,
    isPrerelease: candidate.isPrerelease,
    fileSize: candidate.fileSize,
  };
}

function loadCachedUpdate(): boolean {
  const cached = cachedUpdateInfoPreference.get();
  if (cached === "") {
    return false;
  }
  const info = parseCachedUpdateInfo(cached);
  if (info === null || !shouldIncludeVersion(info.versionName)) {
    setUpdateInfo(null);
    return false;
  }
  runtime.info = info;
  return lastShownUpdateVersionPreference.get() !== info.versionName;
}

type GitHubAsset = UpdateAsset;

interface GitHubRelease {
  tag_name: string;
  html_url: string;
  body?: string | null;
  draft: boolean;
  prerelease: boolean;
  assets: GitHubAsset[];
}

async function fetchReleases(fetchUpdate: UpdateFetch): Promise<GitHubRelease[]> {
  const headers = new Headers({
    "Accept": "application/vnd.github+json",
    "User-Agent": userAgent(),
  });
  const response = await fetchUpdate(RELEASES_URL + "?per_page=100&page=1", {
    headers,
    signal: AbortSignal.timeout(RELEASES_REQUEST_TIMEOUT_MILLISECONDS),
  });
  if (!response.ok) {
    throw new Error("fetch releases: HTTP " + response.status);
  }
  return (await response.json()) as GitHubRelease[];
}

async function checkForUpdate(): Promise<AppUpdateInfo | null> {
  if (!UPDATES_SUPPORTED) {
    throw new Error("updates are not supported on this platform");
  }
  if (runtime.checking) {
    throw new Error("update check already in progress");
  }
  if (runtime.downloading || runtime.installing) return runtime.info;
  runtime.checking = true;
  broadcastState();
  try {
    const releases = await updateConnection.run(updateProxyPreference.get(), fetchReleases);
    let best: AppUpdateInfo | null = null;
    for (const release of releases) {
      if (release.draft) {
        continue;
      }
      const version = release.tag_name.startsWith("v")
        ? release.tag_name.slice(1)
        : release.tag_name;
      if (!shouldIncludeVersion(version)) {
        continue;
      }
      const asset = selectWindowsAsset(process.arch, version, release.assets);
      if (asset === null) {
        continue;
      }
      if (best !== null && compare(version, best.versionName) <= 0) {
        continue;
      }
      best = {
        versionName: version,
        releaseURL: release.html_url,
        downloadURL: asset.browser_download_url,
        releaseNotes: release.body ?? "",
        isPrerelease: release.prerelease,
        fileSize: asset.size,
      };
    }
    setUpdateInfo(best);
    return best;
  } finally {
    runtime.checking = false;
    broadcastState();
  }
}

function reportDownloadProgress(progress: number): void {
  if (progress < 1 && Math.abs(progress - runtime.downloadProgress) < 0.01) {
    return;
  }
  runtime.downloadProgress = progress;
  broadcastState();
}

async function downloadUpdate(info: AppUpdateInfo, signal: AbortSignal): Promise<string> {
  if (!isTrustedDownloadURL(info.versionName, info.downloadURL)) {
    throw new Error("untrusted update download URL");
  }
  const proxy = updateProxyPreference.get();
  try {
    return await updateConnection.run(proxy, (fetchUpdate) => downloadUpdateFile({
      directory: join(applicationCacheDirectory(), "updates"),
      url: info.downloadURL,
      fileSize: info.fileSize,
      fetchUpdate,
      signal,
      userAgent: userAgent(),
      onProgress: reportDownloadProgress,
    }), signal);
  } catch (error) {
    signal.throwIfAborted();
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`Update download (${proxy === "" ? "direct connection" : `proxy ${proxy}`}): ${reason}`);
  }
}

function resetInstallationState(): void {
  runtime.downloading = false;
  runtime.cancelling = false;
  runtime.installing = false;
  runtime.downloadProgress = 0;
  broadcastState();
}

function prepareInstallation(): AppUpdateInfo {
  if (!UPDATES_SUPPORTED) {
    throw new Error("updates are not supported on this platform");
  }
  const info = runtime.info;
  if (info === null) {
    throw new Error("no update available");
  }
  if (runtime.downloading || runtime.installing) {
    throw new Error("update installation already in progress");
  }
  runtime.downloading = true;
  runtime.cancelling = false;
  runtime.installing = false;
  runtime.downloadProgress = 0;
  broadcastState();
  return info;
}

async function downloadAndInstall(): Promise<UpdateInstallResult> {
  const info = prepareInstallation();
  try {
    const result = await installation.run((signal) => downloadUpdate(info, signal), async (installerPath) => {
      if (desktopService === null) {
        throw new Error("daemon is not available");
      }
      runtime.downloading = false;
      runtime.installing = true;
      broadcastState();
      const response = await desktopService.installUpdate({ installerPath });
      switch (response.result) {
        case InstallUpdateResult.STARTED:
          app.quit();
          return "started" as const;
        case InstallUpdateResult.SIGNER_MISMATCH:
          throw new Error("May Route update signer does not match the installed application");
        case InstallUpdateResult.NOT_NEWER:
          throw new Error("May Route installer is not newer than the installed application");
        default:
          throw new Error("daemon returned an invalid update installation result");
      }
    });
    if (result === "cancelled") resetInstallationState();
    return result;
  } catch (error) {
    resetInstallationState();
    throw error;
  }
}

const handlers: Record<string, (...callArguments: never[]) => Promise<unknown>> = {
  async state(): Promise<UpdatesState> {
    return updatesState();
  },

  async check(): Promise<AppUpdateInfo | null> {
    return checkForUpdate();
  },

  async setProxyAddress(value: string): Promise<string> {
    if (runtime.checking || runtime.downloading || runtime.installing) {
      throw new Error("Update operation in progress");
    }
    const proxy = normalizeUpdateProxyAddress(value);
    updateProxyPreference.set(proxy === "" ? null : proxy);
    broadcastState();
    return proxy;
  },

  downloadAndInstall,

  async cancelDownload(): Promise<boolean> {
    if (!runtime.downloading || runtime.installing) return false;
    runtime.cancelling = true;
    broadcastState();
    return installation.cancel();
  },

  async setCheckUpdateEnabled(value: boolean): Promise<void> {
    checkUpdateEnabledPreference.set(parseBooleanPreference(value));
    updateCheckPromptedPreference.set(true);
    broadcastState();
  },

  async setPrompted(): Promise<void> {
    updateCheckPromptedPreference.set(true);
    broadcastState();
  },

  async markShown(): Promise<void> {
    if (runtime.info !== null) {
      lastShownUpdateVersionPreference.set(runtime.info.versionName);
    }
  },
};

export function registerUpdates(): void {
  ipcMain.handle(
    UPDATES_CALL,
    async (
      _event,
      method: string,
      ...callArguments: unknown[]
    ): Promise<ProfilesResult> => {
      const handler = handlers[method];
      if (!handler) {
        return { ok: false, error: `unknown updates method: ${method}` };
      }
      try {
        const value = await handler(...(callArguments as never[]));
        return { ok: true, value };
      } catch (error) {
        return {
          ok: false,
          error: error instanceof Error ? error.message : String(error),
        };
      }
    },
  );
}

export async function runStartupUpdateCheck(present: () => void): Promise<void> {
  if (!UPDATES_SUPPORTED) {
    return;
  }
  const shouldPresentCached = loadCachedUpdate();
  if (!updateCheckPromptedPreference.get() || !checkUpdateEnabledPreference.get()) {
    return;
  }
  if (shouldPresentCached) {
    present();
  }
  let found: AppUpdateInfo | null;
  try {
    found = await checkForUpdate();
  } catch {
    return;
  }
  if (found !== null && lastShownUpdateVersionPreference.get() !== found.versionName) {
    present();
  }
}
