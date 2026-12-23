import assert from "node:assert/strict";
import test from "node:test";
import { gt } from "semver";

import {
  isChannelVersion,
  isTrustedDownloadURL,
  RELEASES_URL,
  selectWindowsAsset,
  updatesSupported,
  type UpdateAsset,
} from "./updateSource";

const customAsset: UpdateAsset = {
  name: "May-Route-1.14.0-beta.14.may.2-windows-x64.exe",
  browser_download_url:
    "https://github.com/mxh110708/may-route-desktop/releases/download/v1.14.0-beta.14.may.2/May-Route-1.14.0-beta.14.may.2-windows-x64.exe",
  size: 1,
};

test("updates use only the May Route release channel", () => {
  assert.equal(RELEASES_URL, "https://api.github.com/repos/mxh110708/may-route-desktop/releases");
});

test("custom updates are limited to the packaged Windows architecture", () => {
  assert.equal(updatesSupported("win32", "x64"), true);
  assert.equal(updatesSupported("win32", "arm64"), false);
  assert.equal(updatesSupported("linux", "x64"), false);
});

test("custom builds reject official versions and installer names", () => {
  assert.equal(isChannelVersion("1.14.0-beta.14"), false);
  assert.equal(isChannelVersion("1.14.0-beta.14.may.2"), true);
  assert.equal(
    selectWindowsAsset("x64", "1.14.0-beta.14.may.2", [customAsset]),
    customAsset,
  );
  assert.equal(
    selectWindowsAsset("x64", "1.14.0-beta.14.may.2", [
      { ...customAsset, name: "SFW-1.14.0-beta.14-x64.exe" },
    ]),
    null,
  );
  assert.equal(
    selectWindowsAsset("x64", "1.14.0-beta.14.may.3", [customAsset]),
    null,
  );
});

test("custom semantic versions preserve upstream and revision ordering", () => {
  assert.equal(
    gt("1.14.0-beta.14.may.10", "1.14.0-beta.14.may.2"),
    true,
  );
  assert.equal(
    gt("1.14.0-beta.15.may.1", "1.14.0-beta.14.may.99"),
    true,
  );
});

test("custom downloads must remain inside the personal GitHub release path", () => {
  assert.equal(isTrustedDownloadURL("1.14.0-beta.14.may.2", customAsset.browser_download_url), true);
  assert.equal(
    isTrustedDownloadURL(
      "1.14.0-beta.14.may.2",
      "https://github.com/SagerNet/sing-box/releases/download/v1.14.0-beta.14/SFW-1.14.0-beta.14-x64.exe",
    ),
    false,
  );
  assert.equal(isTrustedDownloadURL("1.14.0-beta.14.may.2", "https://example.com/update.exe"), false);
});

test("fresh May installations do not select legacy-brand update installers", () => {
  assert.equal(isChannelVersion("1.14.2-mxh.18"), false);
  assert.equal(isChannelVersion("1.14.2-may.19"), true);
  assert.equal(isTrustedDownloadURL("1.14.0-beta.14.may.2", "https://github.com/mxh110708/mxh-route-desktop/releases/download/v1.14.2-mxh.18/installer.exe"), false);
  assert.equal(isTrustedDownloadURL("1.14.0-beta.14.may.2", "https://github.com/may110708/may-route-desktop/releases/download/v1.14.2-may.19/installer.exe"), false);
});

test("asset identity must match both the selected tag and the May installer name", () => {
  const version = "1.14.8-may.2";
  const url = customAsset.browser_download_url.replaceAll("1.14.0-beta.14.may.2", version);
  assert.equal(isTrustedDownloadURL(version, url), true);
  for (const invalid of [url.replace("/v1.14.8", "/v1.14.7"), url.replace("github.com", "user@github.com"), url + "?other", url + ".bak"]) {
    assert.equal(isTrustedDownloadURL(version, invalid), false);
    assert.equal(selectWindowsAsset("x64", version, [{
      name: "May-Route-1.14.8-may.2-windows-x64.exe", browser_download_url: invalid, size: 10,
    }]), null);
  }
  assert.equal(isChannelVersion("1.14.8-may.0"), false);
  assert.equal(isChannelVersion("1.14.8-may.2+other"), false);
});
