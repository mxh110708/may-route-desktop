import { APPLICATION_ID, APPLICATION_LABEL, DAEMON_NAME, DESKTOP_REPOSITORY } from "../src/main/product";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import ts from "typescript";

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const coreRoot = resolve(repositoryRoot, "..", "sing-box");

function source(path: string): string {
  return readFileSync(resolve(repositoryRoot, path), "utf8");
}

function coreSource(path: string): string {
  return readFileSync(resolve(coreRoot, path), "utf8");
}

test("May Route startup uses the installer identity without registering upstream protocols", () => {
  const index = ts.createSourceFile("index.ts", source("src/main/index.ts"), ts.ScriptTarget.Latest, true);
  const startup = index.statements.find((statement): statement is ts.IfStatement =>
    ts.isIfStatement(statement) && statement.expression.getText(index) === "!singleInstanceLock");
  assert.ok(startup?.elseStatement && ts.isBlock(startup.elseStatement));
  const statements = startup.elseStatement.statements;
  const events = statements.findIndex((statement) => statement.getText(index).startsWith('app.on("second-instance"'));
  assert.ok(events > 0);
  const code = ts.transpileModule(statements.slice(0, events).map((statement) => statement.getText(index)).join("\n"), {
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const builder = source("electron-builder.yml");
  const expected = builder.match(/^  appId: (.+)$/mu)?.[1];
  assert.equal(expected, APPLICATION_ID);
  for (const platform of ["win32", "linux"]) {
    const identities: string[] = [];
    const protocols: string[] = [];
    runInNewContext(code, {
      APPLICATION_ID,
      process: { platform },
      app: {
        setAppUserModelId: (id: string) => identities.push(id),
        setAsDefaultProtocolClient: (protocol: string) => protocols.push(protocol),
      },
    });
    assert.deepEqual(identities, platform === "win32" ? [expected] : []);
    assert.deepEqual(protocols, []);
  }
});

test("the daemon has a single identity across packaging, repair and service ownership", () => {
  assert.equal(DAEMON_NAME, "may-route-daemon");
  for (const path of ["electron-builder.yml", "scripts/package.ts", "scripts/afterPack.cjs", "build/installer.nsh"]) {
    assert.ok(source(path).includes(DAEMON_NAME + ".exe"), path);
    assert.ok(!source(path).includes("sing-box-daemon.exe"), path);
  }
  assert.match(source("src/main/repair.ts"), /DAEMON_NAME \+ " version "/u);
  assert.match(coreSource("experimental/boxdd/peer_windows.go"), /daemonExecutableName\s+= serviceName \+ "\.exe"/u);
  assert.match(coreSource("experimental/boxdd/main.go"), /serviceName\+" version"/u);
  const unit = source("build/may-route-daemon.service");
  assert.ok(unit.includes("StateDirectory=" + DAEMON_NAME));
  assert.ok(unit.includes("/run/may-route.socket"));
  for (const action of ["take-over-service", "set-insecure-mode"]) {
    assert.ok(source("build/io.may.route.policy").includes(APPLICATION_ID + "." + action));
    assert.ok(coreSource("experimental/boxdd/authorize_linux.go").includes(APPLICATION_ID + "." + action));
  }
});

test("runtime storage, native module and installer scripts use May-owned identities", () => {
  assert.match(source("native/windows-share/Cargo.toml"), /name = "may-route-windows-share"/u);
  for (const file of ["src/main/installationLayout.ts", "src/main/userDataSecurity.ts"]) {
    assert.match(source(file), /may_route_/u);
    assert.doesNotMatch(source(file), /sing_box_/u);
  }
  for (const page of ["index", "tray"]) {
    assert.ok(source("src/renderer/" + page + ".html").includes("<title>" + APPLICATION_LABEL + "</title>"));
  }
  for (const script of ["linux-after-install", "linux-before-remove", "linux-after-remove"]) {
    for (const suffix of ["", "-pacman"]) {
      const text = source("build/" + script + suffix + ".sh");
      assert.ok(text.includes(DAEMON_NAME + ".service"));
      assert.doesNotMatch(text, /sing-box-daemon|\/run\/sing-box|\/opt\/sing-box/u);
    }
  }
});

test("the custom installer cannot target the official service or data directories", () => {
  const installer = source("build/installer.nsh");
  const preflight = source("build/installer-preflight.ps1");
  const migration = source("build/installer-data.ps1");

  assert.match(installer, /Software\\May\\Route/u);
  assert.match(installer, /Get-Service -Name may-route-daemon/u);
  assert.match(installer, /\$APPDATA\\may-route-daemon/u);
  assert.match(installer, /\$APPDATA\\may-route/u);
  assert.doesNotMatch(installer, /Get-Service -Name mxh-route-daemon/u);
  assert.doesNotMatch(installer, /\$APPDATA\\mxh-route/u);
  assert.doesNotMatch(installer, /Software\\MXH\\Route/u);
  assert.doesNotMatch(installer, /Get-Service -Name sing-box-daemon(?:\s|")/u);
  assert.doesNotMatch(installer, /"\$APPDATA\\sing-box-daemon"/u);
  assert.doesNotMatch(installer, /"\$APPDATA\\sing-box"/u);

  assert.match(preflight, /Get-ServiceSid "may-route-daemon"/u);
  assert.match(preflight, /"may-route-daemon"/u);
  assert.doesNotMatch(preflight, /Get-ServiceSid "sing-box-daemon"/u);
  assert.doesNotMatch(preflight, /Join-Path \$commonApplicationData "sing-box-daemon"/u);
  assert.match(migration, /Join-Path \$commonApplicationData "may-route-installer"/u);
  assert.match(migration, /AppData\\Roaming\\may-route/u);
  assert.match(migration, /may-route\.installation-id/u);
  assert.doesNotMatch(migration, /AppData\\Roaming\\sing-box(?:-for-desktop)?/u);
  assert.doesNotMatch(migration, /Join-Path \$commonApplicationData "sing-box-installer"/u);
});

test("orphaned application data recovery remains narrowly gated", () => {
  const installer = source("build/installer.nsh");
  const preflight = source("build/installer-preflight.ps1");

  assert.match(preflight, /\[Guid\]::TryParse\(\$ID, \[ref\]\$parsedID\)/u);
  assert.match(
    preflight,
    /\$AllowOrphanedRecovery -and \(Test-InstallationID \$existingID\)/u,
  );
  assert.match(
    installer,
    /\$hasExistingInstallation == 0[\s\S]+\$hasInstallationLayout == 0[\s\S]+-AdoptOrphanedApplicationDataDirectory/u,
  );
  assert.match(
    installer,
    /!macro customUnInstallSection[\s\S]+Section "-Preserve May Route application data layout"[\s\S]+\$keepUninstallData == \$\{BST_CHECKED\}[\s\S]+WriteRegStr HKLM "\$\{INSTALLATION_LAYOUT_REGISTRY_KEY\}" "InstallationID"[\s\S]+SectionEnd/u,
  );
  assert.match(installer, /\$\(keepData\)[\s\S]+\$\(deleteData\)/u);
  assert.match(installer, /NSD_CreateRadioButton[\s\S]+NSD_CreateRadioButton/u);
});

test("the custom package does not claim official profile associations or update channel", () => {
  const builder = source("electron-builder.yml");
  const index = source("src/main/index.ts");
  const tray = source("src/main/tray.ts");
  const updates = source("src/main/updates.ts");

  assert.match(builder, /productName: May Route/u);
  assert.match(builder, /appId: io\.may\.route/u);
  assert.doesNotMatch(builder, /io\.mxh\.route|c842729d-919a-52ec-91b8-20e938c40455/u);
  assert.match(builder, /fileAssociations: \[\]/u);
  assert.doesNotMatch(index, /setAsDefaultProtocolClient|__CUSTOM_BUILD__/u);
  assert.equal(APPLICATION_LABEL, "May Route");
  assert.match(index, /title: APPLICATION_LABEL/u);
  assert.match(tray, /APPLICATION_LABEL/u);
  assert.equal(DESKTOP_REPOSITORY, "mxh110708/may-route-desktop");
  assert.match(updates, /isTrustedDownloadURL\(info\.versionName, info\.downloadURL\)/u);
  assert.doesNotMatch(updates, /launchUpdateInstallerElevated|github_token|__CUSTOM_BUILD__/u);
  for (const path of ["src/preload/index.ts", "src/shared/ipc.ts", "dashboard/src/app/desktop.ts"]) {
    assert.doesNotMatch(source(path), /installWithElevation|getGitHubToken|setGitHubToken|setTrack\(/u);
  }
  const packageScript = source("scripts/package.ts");
  assert.match(packageScript, /electron-builder\.yml/u);
  assert.match(packageScript, /May-Route-\$\{version\}-windows-x64/u);
  assert.match(packageScript, /May Route Windows packages support only x64/u);
  assert.match(packageScript, /runPnpm\(\["icons"\]\)/u);
  assert.match(packageScript, /MAY_ROUTE_CERTIFICATE_FILE/u);
  assert.match(packageScript, /MAY_ROUTE_CERTIFICATE_PASSWORD_FILE/u);
  assert.match(packageScript, /MAY_ROUTE_ELECTRON_DIST/u);
  assert.doesNotMatch(packageScript, /SFW-|SING_BOX_CUSTOM_CERTIFICATE/u);

  const versionScript = source("scripts/version.ts");
  assert.match(versionScript, /custom-version\.json/u);
  assert.match(versionScript, /\.may\.\$\{customMetadata\.revision\}/u);

  const iconScript = source("scripts/icons.ts");
  assert.match(iconScript, /resources\/upstream-icons\.json/u);
  assert.match(iconScript, /SagerNet\/sing-box-for-desktop/u);
  assert.doesNotMatch(iconScript, /Resvg|clipPath|viewBox|writeFile/u);

  const dashboardApp = source("dashboard/src/App.tsx");
  const dashboardTray = source("dashboard/src/TrayMenu.tsx");
  const dashboardSettings = source("dashboard/src/views/SettingsView.tsx");
  const dashboardTaildrop = source("dashboard/src/views/TaildropView.tsx");
  assert.ok(dashboardApp.includes("className={styles.mobileTopbarBrand}>May Route</div>"));
  assert.ok(dashboardTray.includes('role="menu" aria-label="May Route"'));
  assert.match(dashboardSettings, /github\.com\/mxh110708\/may-route-desktop/u);
  assert.match(dashboardSettings, /github\.com\/mxh110708\/may-route-dashboard/u);
  assert.match(dashboardTaildrop, /The May Route service is not running/u);
  assert.doesNotMatch(dashboardTaildrop, /The sing-box service is not running/u);
});

test("desktop and daemon identities are parallel to the official installation", () => {
  const paths = source("src/main/installationLayout.ts");
  const daemonClient = source("src/main/daemon.ts");
  const workerClient = source("src/main/worker.ts");
  const daemonMain = coreSource("experimental/boxdd/main.go");
  const daemonServer = coreSource("experimental/boxdd/server_windows.go");
  const daemonPeer = coreSource("experimental/boxdd/peer_windows.go");
  const daemonUpdate = coreSource("experimental/boxdd/update_windows.go");

  assert.match(paths, /SOFTWARE\\May\\Route/u);
  assert.match(paths, /may-route-daemon/u);
  assert.match(daemonClient, /Administrators\\\\may-route/u);
  assert.match(workerClient, /may-route-worker/u);
  assert.match(daemonMain, /serviceName = "may-route-daemon"/u);
  assert.match(daemonServer, /Administrators\\may-route/u);
  assert.match(daemonPeer, /applicationExecutableName\s+= "May Route\.exe"/u);
  assert.match(daemonPeer, /workerPipePrefix\s+= `\\\\\.\\pipe\\may-route-worker\.`/u);
  assert.match(daemonUpdate, /updateProductName\s+= "May Route"/u);
});

test("the custom daemon exposes single-item selector groups", () => {
  const startedService = coreSource("daemon/started_service.go");
  assert.match(startedService, /if len\(g\.Items\) == 0 \{/u);
  assert.doesNotMatch(startedService, /if len\(g\.Items\) < 2 \{/u);
});
