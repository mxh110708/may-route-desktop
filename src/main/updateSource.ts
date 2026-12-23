import { valid } from "semver";
import { DESKTOP_REPOSITORY } from "./product";

export interface UpdateAsset {
  name: string;
  browser_download_url: string;
  size: number;
}

export const RELEASES_URL = "https://api.github.com/repos/" + DESKTOP_REPOSITORY + "/releases";

export function updatesSupported(platform: NodeJS.Platform, architecture: NodeJS.Architecture): boolean {
  return platform === "win32" && architecture === "x64";
}

export function isChannelVersion(version: string): boolean {
  return valid(version) === version && /^\d+\.\d+\.\d+-(?:[\w.-]+\.)?may\.[1-9]\d*$/u.test(version);
}

function installerName(version: string): string {
  return "May-Route-" + version + "-windows-x64.exe";
}

export function isTrustedDownloadURL(version: string, value: string): boolean {
  return isChannelVersion(version) &&
    value === "https://github.com/" + DESKTOP_REPOSITORY + "/releases/download/v" +
      version + "/" + installerName(version);
}

export function selectWindowsAsset(
  architecture: NodeJS.Architecture,
  version: string,
  assets: UpdateAsset[],
): UpdateAsset | null {
  if (architecture !== "x64" || !isChannelVersion(version)) return null;
  const expected = installerName(version);
  return assets.find((asset) => asset.name === expected &&
    isTrustedDownloadURL(version, asset.browser_download_url)) ?? null;
}
