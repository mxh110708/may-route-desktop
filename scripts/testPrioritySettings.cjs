// Hidden, isolated renderer test of the real editor. Never connects to a daemon,
// touches installed application data, shows a window, or moves the desktop cursor.
const { app, BrowserWindow, ipcMain } = require("electron");
const { mkdtempSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join, resolve } = require("node:path");
const { createRequire } = require("node:module");
const { build } = createRequire(require.resolve("vite"))("esbuild");
const directory = process.env.MAY_PRIORITY_UI_DIRECTORY || mkdtempSync(join(tmpdir(), "route-priority-editor-"));
const restoring = process.env.MAY_PRIORITY_UI_PHASE === "restore";
const toggling = process.env.MAY_PRIORITY_UI_CASE === "toggle";
app.setPath("userData", join(directory, "user-data"));
app.disableHardwareAcceleration();
// Never use console output in Electron fixtures: a closed parent pipe must not
// create an EPIPE error dialog on the user's desktop. Results go to one file.
const resultPath = process.env.MAY_PRIORITY_UI_RESULT || join(directory, "result.json");
let window;
app.whenReady().then(async () => {
  const dashboard = resolve(__dirname, "../dashboard");
  const preferencesPath = join(directory, "preferences.cjs");
  await build({
    stdin: { contents: 'export * from "./src/main/preferences"; export { settingsDatabase, preferenceSnapshot, removePreference } from "./src/main/database"; export { prioritySettingsSnapshot, savePrioritySettings } from "./src/main/prioritySettings";', resolveDir: resolve(__dirname, ".."), loader: "ts" },
    bundle: true, platform: "node", format: "cjs", packages: "external", outfile: preferencesPath,
    alias: { "@dashboard": join(dashboard, "src") }, logLevel: "silent",
  });
  const preferences = require(preferencesPath);
  preferences.registerPreferences();
  const settingsPath = join(directory, "priority-failover.json");
  let initialPriority = null;
  if (toggling) {
    if (!restoring) {
      const original = await preferences.prioritySettingsSnapshot(settingsPath);
      await preferences.savePrioritySettings(settingsPath, { ...original.settings, group: "West", order: ["w2", "w1"] }, original.revision);
    }
    initialPriority = await preferences.prioritySettingsSnapshot(settingsPath);
    ipcMain.handle("fixture:priority-snapshot", () => preferences.prioritySettingsSnapshot(settingsPath));
    ipcMain.handle("fixture:priority-save", async (_event, value, revision) => {
      await preferences.savePrioritySettings(settingsPath, value, revision);
      return preferences.prioritySettingsSnapshot(settingsPath);
    });
  }
  const preloadPath = join(directory, "preload.cjs");
  writeFileSync(preloadPath, `
    const { contextBridge, ipcRenderer } = require("electron");
    contextBridge.exposeInMainWorld("fixturePreferences", {
      restoring: ${JSON.stringify(restoring)},
      initial: ipcRenderer.sendSync("preferences:snapshot"),
      set: (name, value) => ipcRenderer.invoke("preferences:call", "set", name, value),
      onChanged: listener => ipcRenderer.on("preferences:changed", (_event, name, value) => listener(name, value)),
    });
    contextBridge.exposeInMainWorld("fixturePriority", {
      toggling: ${JSON.stringify(toggling)},
      initial: ${JSON.stringify(initialPriority)},
      snapshot: () => ipcRenderer.invoke("fixture:priority-snapshot"),
      save: (value, revision) => ipcRenderer.invoke("fixture:priority-save", value, revision),
    });
  `);
  await build({
    stdin: { contents: renderer, resolveDir: dashboard, loader: "tsx" },
    bundle: true, format: "iife", outfile: join(directory, "renderer.js"), jsx: "automatic", logLevel: "silent",
    alias: { react: join(dashboard, "node_modules/react"), "react-dom": join(dashboard, "node_modules/react-dom") },
  });
  writeFileSync(join(directory, "index.html"), '<!doctype html><meta charset="utf-8"><div id="root"></div><script src="renderer.js"></script>');
  window = new BrowserWindow({ show: false, webPreferences: { preload: preloadPath, backgroundThrottling: false, contextIsolation: true, nodeIntegration: false } });
  await window.loadFile(join(directory, "index.html"));
  const result = await window.webContents.executeJavaScript(toggling ? "window.runPriorityToggleFixture()" : restoring ? "window.verifyPriorityRestart()" : "window.runPriorityFixture()");
  if (!toggling) {
  await window.loadFile(join(directory, "index.html"));
  const restored = await window.webContents.executeJavaScript('window.fixturePreferences.initial["priority-editor-groups"]');
  if (restored?.fixture !== "West" || restored?.other !== "Europe") throw new Error("editor selections did not survive a fresh renderer and desktop preference snapshot");
  result.checks.push("fresh renderer restores choices from desktop SQLite preferences");
  if (restoring) {
    const key = "priority-editor-groups", store = preferences.settingsDatabase();
    const remembered = preferences.preferenceSnapshot([key])[key];
    const insert = store.prepare("INSERT INTO profiles (id,name,type,auto_update,auto_update_interval_minutes,item_order) VALUES (?,?, 'local',0,0,0)");
    insert.run("replacement", "replacement");
    preferences.saveRendererPreference(key, { removed1: "West", removed2: "West", removed3: "West" });
    preferences.restorePriorityEditorPreference("replacement", [{ tag: "West" }, { tag: "Europe" }]);
    if (preferences.preferenceSnapshot([key])[key].replacement !== "West") throw new Error("sole replacement did not recover orphaned West choice");
    preferences.saveRendererPreference(key, { removed1: "West", removed2: "Europe" });
    preferences.restorePriorityEditorPreference("replacement", [{ tag: "West" }, { tag: "Europe" }]);
    if (Object.hasOwn(preferences.preferenceSnapshot([key])[key], "replacement")) throw new Error("ambiguous orphaned choices were guessed");
    store.prepare("DELETE FROM profiles").run();
    preferences.saveRendererPreference(key, remembered);
    result.checks.push("real SQLite sole-profile replacement recovers agreed orphaned choice", "ambiguous history is not guessed");
  }
  }
  writeFileSync(resultPath, JSON.stringify({ passed: true, ...result }, null, 2));
  window.destroy(); app.exit(0);
}).catch(error => {
  writeFileSync(resultPath, JSON.stringify({ passed: false, error: String(error.stack || error) }, null, 2));
  window?.destroy(); app.exit(1);
});

const renderer = String.raw`
import { createRoot } from "react-dom/client";
import { PrioritySettingsPanel } from "./src/views/PrioritySettingsPanel";
import { I18nProvider } from "./src/app/i18n";
import { saveLanguagePreference } from "./src/app/i18nCore";
import { configurePreferenceStorage } from "./src/lib/storage";
const preferenceValues = { ...window.fixturePreferences.initial };
const preferenceWrites = [];
const preferenceListeners = new Set();
window.fixturePreferences.onChanged((name, value) => {
  preferenceValues[name] = value;
  for (const listener of preferenceListeners) listener(name);
});
configurePreferenceStorage({
  get: name => structuredClone(preferenceValues[name]),
  set: (name, value) => {
    preferenceValues[name] = structuredClone(value);
    preferenceWrites.push(window.fixturePreferences.set(name, value).then(result => {
      if (!result.ok) throw new Error(result.error);
    }));
  },
  remove: name => { delete preferenceValues[name]; },
  subscribe: listener => { preferenceListeners.add(listener); return () => preferenceListeners.delete(listener); },
});
Object.defineProperty(document, "hidden", { get: () => false });
saveLanguagePreference("zh-Hans");
const settings = { enabled: true, group: "West", order: ["w2", "w1"], groupOrders: { West: ["w2", "w1"] },
  failureRounds: 3, backupSuccessRounds: 2, recoverySuccessRounds: 3, recoveryStableMs: 120000,
  failbackCooldownMs: 60000, probeTimeoutMs: 8000, healthyIntervalMs: 30000, failureIntervalMs: 10000,
  groupLatencyCeilings: {} };
let state = { settings, revision: "1", profileId: "fixture", path: "fixture.json", running: true, directMode: false,
  usageAware: true, activityAvailable: true, active: true, monitoredSelected: true, needsReload: false,
  selected: "w1", preferred: "w1", lastSwitch: null,
  activeGroups: [{ group: "West", selected: "w1", preferred: "w1", monitoredSelected: true }],
  groups: [{ tag: "West", nodes: ["w1", "w2"] }, { tag: "Europe", nodes: ["e1", "e2"] }] };
if (window.fixturePreferences.restoring) state.settings = { ...settings, group: "Europe", order: [], groupOrders: { West: ["w2", "w1"] } };
if (window.fixturePriority.toggling) state = { ...state, ...window.fixturePriority.initial, active: window.fixturePriority.initial.settings.enabled,
  activeGroups: window.fixturePriority.initial.settings.enabled ? state.activeGroups : [] };
let saves = [], reloads = 0, listeners = new Set();
let rejectSave = false;
const host = { profiles: { priorityState: async () => structuredClone(state),
  prioritySave: async (next, revision, profileId) => {
    if (revision !== state.revision || profileId !== state.profileId) throw new Error("stale save");
    if (rejectSave) throw new Error("fixture write failure");
    const stored = window.fixturePriority.toggling ? await window.fixturePriority.save(next, revision) : { settings: structuredClone(next), revision: String(Number(revision) + 1) };
    saves.push(structuredClone(next)); state = { ...state, ...stored };
    if (window.fixturePriority.toggling) state = { ...state, active: next.enabled && state.running,
      activeGroups: next.enabled && state.running ? [{ group: "West", selected: "w1", preferred: "w1", monitoredSelected: true }] : [] };
    return structuredClone(state);
  }, priorityApply: async () => { reloads++; },
  onChanged: listener => { listeners.add(listener); return () => listeners.delete(listener); } } };
let root = createRoot(document.getElementById("root"));
const panel = () => <I18nProvider><PrioritySettingsPanel host={host} /></I18nProvider>;
root.render(panel());
const delay = () => new Promise(resolve => setTimeout(resolve, 10));
async function wait(test, label) { for (let i = 0; i < 200; i++) { if (test()) return; await delay(); } throw new Error("timeout: " + label); }
function check(test, label) { if (!test) throw new Error(label); }
const button = text => [...document.querySelectorAll("button")].find(b => b.textContent.trim() === text);
const order = () => [...document.querySelectorAll("li[data-node]")].map(n => n.dataset.node).join(",");
const custom = () => document.querySelector('[aria-label="自定义顺序"]').getAttribute("aria-checked");
async function selectField(field, option) {
  const label = [...document.querySelectorAll("label")].find(l => l.textContent === field);
  document.getElementById(label.htmlFor).click();
  await wait(() => [...document.querySelectorAll('[role="option"]')].some(b => b.textContent.trim() === option), "dropdown");
  [...document.querySelectorAll('[role="option"]')].find(b => b.textContent.trim() === option).click(); await delay();
}
const select = group => selectField("入口代理组", group);
const limitInput = (labelText = "本入口组代理响应上限（毫秒）") => {
  const label = [...document.querySelectorAll("label")].find(l => l.textContent === labelText);
  return label && document.getElementById(label.htmlFor);
};
async function editLimit(value) {
  const input = limitInput();
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true })); await delay();
}
window.runPriorityToggleFixture = async () => {
  const toggle = () => document.querySelector('[role="switch"][aria-label="启用自动故障切换"]');
  const checked = () => toggle()?.getAttribute("aria-checked");
  await wait(() => toggle() && order() === "w2,w1", "toggle editor loaded");
  if (window.fixturePreferences.restoring) {
    check(checked() === "false" && !state.settings.enabled, "separate application reads saved disabled state");
    for (const running of [false, true, false, true]) {
      state = { ...state, running, active: false, activeGroups: [] };
      for (const listener of listeners) listener(); await delay();
      check(checked() === "false", "proxy stop/start cannot re-enable failover");
    }
    root.unmount(); root = createRoot(document.getElementById("root")); root.render(panel());
    await wait(() => checked() === "false", "disabled state survives reopening the panel");
    check(saves.length === 0 && reloads === 0, "startup and proxy transitions do not save or reload");
    root.unmount();
    return { saves: 0, reloads, checks: ["separate Electron process loads real disabled policy from disk", "proxy stop/start retains disabled state", "reopen retains disabled state", "restoring does not write or reload"] };
  }
  check(checked() === "true", "initial enabled policy");
  rejectSave = true; toggle().click();
  await wait(() => document.body.textContent.includes("fixture write failure") && !toggle().disabled, "rejected switch save");
  check(checked() === "true" && (await window.fixturePriority.snapshot()).settings.enabled && saves.length === 0, "failed save cannot show a false disabled state");
  rejectSave = false;
  const detail = [...document.querySelectorAll("details")].find(item => item.querySelector("summary").textContent === "高延迟切换");
  detail.querySelector("summary").click(); await editLimit("99");
  check(button("保存配置").disabled, "invalid unsaved draft");
  toggle().click(); toggle().click();
  await wait(() => checked() === "false" && !toggle().disabled, "switch persists immediately without Save configuration");
  const disabled = await window.fixturePriority.snapshot();
  check(!disabled.settings.enabled && saves.length === 1 && !state.active, "one disable saves once and stops monitoring without reload");
  check(Object.keys(disabled.settings.groupLatencyCeilings).length === 0 && disabled.settings.group === "West", "switch does not save invalid editor values or change saved group");
  check(limitInput().value === "99" && document.body.textContent.includes("有未保存修改"), "invalid draft retained after switch save");
  await editLimit("900");
  toggle().click(); await wait(() => checked() === "true" && !toggle().disabled, "enable is also immediate");
  check((await window.fixturePriority.snapshot()).settings.enabled && limitInput().value === "900", "enable persists and retains valid unsaved draft");
  check(Object.keys(saves[1].groupLatencyCeilings).length === 0, "valid draft is not saved implicitly either");
  toggle().click(); await wait(() => checked() === "false" && !toggle().disabled, "leave policy disabled for restart");
  const original = structuredClone(state);
  state = { ...state, profileId: "new-import", revision: "different-profile", groups: [{ tag: "Pacific", nodes: ["p1"] }] };
  for (const listener of listeners) listener();
  await wait(() => document.body.textContent.includes("配置文件或当前配置已在其他位置变化") && toggle().disabled, "profile conflict disables stale toggle");
  toggle().click(); check(saves.length === 3, "stale editor cannot save to replacement profile");
  state = original;
  button("放弃未保存修改并刷新").click(); await wait(() => !toggle().disabled && checked() === "false", "refresh saved disabled policy");
  check(limitInput().value === "", "explicit refresh discards the unsaved limit");
  check(reloads === 0 && !(await window.fixturePriority.snapshot()).settings.enabled, "disabled disk policy retained without reload");
  await Promise.all(preferenceWrites); root.unmount();
  return { saves: saves.length, reloads, checks: ["failed write keeps acknowledged switch", "disable saves immediately without Save configuration", "double click saves once", "invalid and valid drafts retained without implicit save", "enable saves immediately", "stale profile rejected", "monitor state stops without core reload", "real policy left disabled for next process"] };
};
window.verifyPriorityRestart = async () => {
  await wait(() => order() === "w2,w1", "fresh application restores West instead of saved Europe");
  check(state.settings.group === "Europe", "policy remains Europe after restart");
  for (const running of [false, true, false, true]) {
    state = { ...state, running, active: running, activeGroups: running ? [{ group: "West", selected: "w1", preferred: "w1", monitoredSelected: true }] : [] };
    for (const listener of listeners) listener(); await delay();
    check(order() === "w2,w1", "master switch transition retains West");
  }
  const groups = state.groups;
  state = { ...state, groups: [] }; for (const listener of listeners) listener();
  await wait(() => order() === "", "temporary empty group snapshot");
  state = { ...state, groups }; for (const listener of listeners) listener();
  await wait(() => order() === "w2,w1", "West restored after empty snapshot");
  root.unmount(); root = createRoot(document.getElementById("root")); root.render(panel());
  await wait(() => order() === "w2,w1", "reopen after master switch transitions");
  const original = structuredClone(state);
  state = { ...state, profileId: "new-import", groups: [{ tag: "Pacific", nodes: ["p1", "p2"] }],
    settings: { ...state.settings, order: [], groupOrders: {}, groupLatencyCeilings: {} } };
  for (const listener of listeners) listener();
  await wait(() => order() === "p1,p2", "new import displays only its own group and nodes");
  check(!document.body.textContent.includes("上移 w2"), "new import cannot retain old candidates");
  state = original; for (const listener of listeners) listener();
  await wait(() => order() === "w2,w1", "original profile independently restores West");
  check(saves.length === 0 && reloads === 0, "restoring editor never saves policy or reloads proxy");
  root.unmount();
  return { saves: saves.length, reloads, checks: ["separate application process restores West from SQLite", "stop/start/stop/start retains West", "temporary empty group snapshot retains editor memory", "reopen after stop/start retains West", "new import displays only its own group and candidates", "restoration does not save policy or reload core"] };
};
window.runPriorityFixture = async () => {
  await wait(() => order() === "w2,w1", "initial state");
  state = { ...state, initializing: true, needsReload: true, active: false, activeGroups: [], activityAvailable: false };
  for (const listener of listeners) listener();
  await wait(() => document.body.textContent.includes("正在初始化监测"), "initializing state");
  check(!button("重载并应用") && !document.body.textContent.includes("缺少匹配的探测入口"), "initialization must not claim a missing runtime");
  state = { ...state, initializing: false };
  for (const listener of listeners) listener();
  await wait(() => button("重载并应用"), "verified missing runtime");
  check(reloads === 0, "a confirmed mismatch does not reload automatically");
  state = { ...state, needsReload: false, active: true, activityAvailable: true,
    activeGroups: [{ group: "West", selected: "w1", preferred: "w1", monitoredSelected: true }] };
  for (const listener of listeners) listener();
  await wait(() => !button("重载并应用") && !document.body.textContent.includes("正在初始化监测"), "restored monitor");
  check(custom() === "true" && button("保存配置").disabled, "initial custom order");
  await select("Europe"); check(custom() === "false" && order() === "e1,e2", "Europe follows config");
  document.querySelector('[aria-label="自定义顺序"]').click(); await delay();
  document.querySelector('[aria-label="上移 e2"]').click(); await delay();
  check(order() === "e2,e1", "Europe edit");
  await select("West"); check(custom() === "true" && order() === "w2,w1", "West custom restored");
  check(!button("保存配置").disabled, "unsaved Europe retained");
  await select("Europe"); check(order() === "e2,e1", "Europe draft retained");
  button("保存配置").click(); await wait(() => saves.length === 1 && button("保存配置").disabled, "save once");
  await select("West"); check(custom() === "true" && order() === "w2,w1" && button("保存配置").disabled, "no duplicate West save");
  await select("Europe"); check(custom() === "true" && order() === "e2,e1" && button("保存配置").disabled, "no duplicate Europe save");
  await select("West");
  check(state.settings.group === "Europe", "viewing West must not rewrite the saved policy group");
  root.unmount(); root = createRoot(document.getElementById("root")); root.render(panel());
  await wait(() => order() === "w2,w1", "reopen last viewed West without saving again");
  check(custom() === "true" && order() === "w2,w1", "orders survive reopen");
  check(JSON.stringify(saves[0].groupOrders) === JSON.stringify({ West: ["w2", "w1"], Europe: ["e2", "e1"] }), "both groups saved together");
  const details = [...document.querySelectorAll("details")].find(item => item.querySelector("summary").textContent === "高延迟切换");
  check(!details.open, "latency controls start collapsed"); details.querySelector("summary").click(); await delay();
  check(limitInput().value === "", "unknown West label does not guess a region");
  await selectField("套用地区预设", "美国西部 · 450 ms");
  check(limitInput().value === "450", "regional preset applies");
  await select("Europe"); check(limitInput().value === "600", "Europe auto preset");
  await editLimit("900"); await select("West"); check(limitInput().value === "450", "West limit retained");
  button("保存配置").click(); await wait(() => saves.length === 2 && button("保存配置").disabled, "save both limits");
  check(saves[1].groupLatencyCeilings.West === 450 && saves[1].groupLatencyCeilings.Europe === 900, "per-group ceilings saved together");
  await select("Europe"); check(limitInput().value === "900" && button("保存配置").disabled, "viewing limit requires no second save");
  button("恢复地区默认值").click(); await delay(); check(limitInput().value === "600", "restore auto preset");
  await editLimit(""); check(limitInput().value === "", "empty value disables this group");
  await editLimit("99"); check(button("保存配置").disabled, "invalid ceiling blocks save");
  await editLimit(""); button("保存配置").click(); await wait(() => saves.length === 3 && button("保存配置").disabled, "save explicit off");
  check(saves[2].groupLatencyCeilings.Europe === 0 && saves[2].groupLatencyCeilings.West === 450, "off is per group");
  await select("West");
  const primary = structuredClone(state);
  state = { ...state, profileId: "other" };
  for (const listener of listeners) listener();
  await wait(() => order() === "e2,e1", "another profile does not inherit the current editor group");
  await select("West"); await select("Europe");
  state = structuredClone(primary);
  for (const listener of listeners) listener();
  await wait(() => order() === "w2,w1", "original profile restores its last viewed group");
  state = { ...state, profileId: "other" };
  for (const listener of listeners) listener();
  await wait(() => order() === "e2,e1", "second profile restores its independent choice");
  state = { ...state, groups: state.groups.filter(group => group.tag === "West") };
  for (const listener of listeners) listener();
  await wait(() => order() === "w2,w1", "removed group falls back to an existing group");
  state = { ...state, groups: [] };
  for (const listener of listeners) listener();
  await wait(() => order() === "", "empty profile does not retain a nonexistent group");
  state = { ...structuredClone(primary), profileId: null };
  for (const listener of listeners) listener();
  await wait(() => order() === "e2,e1", "no selected profile uses a valid fallback");
  await select("West");
  check(!Object.hasOwn(preferenceValues["priority-editor-groups"], "null"), "no shared null-profile preference");
  state = structuredClone(primary);
  for (const listener of listeners) listener();
  await wait(() => order() === "w2,w1", "return to original profile after deletion and empty states");
  check(saves.length === 3 && state.settings.group === "Europe", "editor memory must not save or rewrite policy");
  check(state.activeGroups.length === 1 && state.activeGroups[0].group === "West", "viewing groups must not change actual monitoring");
  const invalidPreference = await window.fixturePreferences.set("priority-editor-groups", { fixture: [] });
  check(!invalidPreference.ok, "desktop preference IPC rejects malformed selections");
  saveLanguagePreference("en"); root.unmount(); root = createRoot(document.getElementById("root")); root.render(panel());
  await wait(() => limitInput("Proxy response limit for this group (ms)"), "English latency controls");
  check(document.body.textContent.includes("Three consecutive over-limit probes"), "English rule description");
  check(!document.body.textContent.includes("baseline multiplier"), "no learning controls remain");
  state = { ...state, initializing: true, needsReload: true, active: false, activeGroups: [] };
  for (const listener of listeners) listener();
  await wait(() => document.body.textContent.includes("Initializing monitoring"), "English initialization status");
  check(!button("重载并应用") && !document.body.textContent.includes("正在初始化监测"), "English initializing view remains neutral");
  check(reloads === 0, "save must not reload the core");
  await Promise.all(preferenceWrites);
  root.unmount();
  return { saves: saves.length, reloads, checks: ["West-Europe-West custom order", "unsaved cross-group edits", "one save retains both groups", "no repeated save on region view change", "reopen remembers last viewed group without policy save", "independent editor selection per profile", "removed group and empty profile fallback", "null profile cannot overwrite stored choices", "viewing does not change actual monitoring", "desktop IPC validates editor preferences", "regional presets and independent ceilings", "restore region default", "per-group disable", "invalid ceiling rejected", "English controls", "no learning controls", "no core restart"] };
};
`;
