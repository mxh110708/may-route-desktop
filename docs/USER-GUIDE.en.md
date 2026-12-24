# May Route user guide

Baseline: Windows x64, 1.14.8-may.2. See the [Chinese manual](USER-GUIDE.zh-CN.md) for detailed parameters and troubleshooting.

## Install and import

Download the Windows installer from the owned Release channel and verify the corresponding checksum information. Updates validate version, installer identity and signer. Existing installations retain their recorded location; data and application binaries have distinct ownership.

For 1.14.8-may.2, compare `Get-FileHash -Algorithm SHA256 -LiteralPath '.\May-Route-1.14.8-may.2-windows-x64.exe'` with `SHA256SUMS.txt` from the [same release](https://github.com/mxh110708/may-route-desktop/releases/tag/v1.14.8-may.2). Back up your data and use the full installer. It keeps the `may-route-daemon` service and switches the executable to `may-route-daemon.exe`. The Core CLI cannot replace it. Reconfigure standalone browser connections under `may-route-dashboard.*`. The embedded Dashboard still reads the desktop database.

Import a trusted sing-box profile, select it, choose the required nodes and start the service. The application does not provide private nodes or a universal service password. May VPS Manager export, Route import and loading the active runtime are separate steps.

Node cards share one width baseline: wider windows add columns and narrower windows remove columns, without a column-count cap. Name length does not change the column count at the same available width. Full names wrap, cards in each row share a height, and protocol and latency stay aligned at the bottom. Check the full IPv4/IPv6 suffix when choosing an exit; those exits may have different destination compatibility.

The data directory contains profiles, settings, fonts and bounded logs, potentially with private credentials. Use the application's open-data-directory action rather than guessing its location after a custom install. Uninstall can retain or remove data; retaining is the default. Do not override an unknown non-empty directory to bypass ownership checks.

## Capture versus routing

| Control | Meaning |
| --- | --- |
| System Proxy | Captures applications that honor the Windows proxy setting; some applications do not. |
| TUN | Captures matching traffic through a virtual network interface. |
| Rule | Routes already captured requests using the active rules and groups. |
| Global | Uses the global path for captured traffic; does not force an uncaptured program to honor system proxy. |
| Direct | Direct routing mode, different from stopping the service or exiting the app. |

Establish which program owns capture before enabling Route alongside another proxy client. Do not repeatedly toggle multiple clients during read-only diagnosis.

Campus-licensed databases may require DIRECT plus an actual campus-authorized network. Direct routing does not provide that network off campus. Check the real host, redirects, rule order and selected category, rather than forcing every research/model-download domain into interactive AI routing.

## Failover

The status panel displays actual monitored entry groups. The editor dropdown only selects which group's settings you view or edit, and remembers that choice. Order and latency limits are saved per group; viewing another group does not reset them.

The automatic failover switch saves and applies immediately, without a separate Save action. It shows the new state only after a successful save; disabling it survives application restarts and proxy stop/start. Failed saves keep the acknowledged state and display an error. Order, latency and advanced parameter drafts still require Save; toggling monitoring neither saves nor discards those drafts.

Real user connection chains, including explicit detours, activate monitoring. One used group gets one monitor; multiple used groups are monitored independently. About one minute of activity grace prevents repeated stop/start. Internal probes do not activate idle groups, and direct concrete-node use is not inferred to traverse a selector merely because it is a member.

Three HTTPS targets are checked; two must succeed. Response-phase and complete-request timing remain separate from ICMP RTT. Regional limits, confirmed high latency and a bounded repeated-anomaly window filter jitter. Backups need their own fresh verification and a 20% margin below limits. If none qualifies, keep the current selection; never silently switch to DIRECT.

A participating manually selected node becomes preferred. Default unreachable confirmation is three rounds, backup readiness two successes, preferred recovery three successes plus 120 seconds of stability, with a 60-second failback cooldown. Actual switch time also includes request duration and backup readiness. See [policy details](PRIORITY-FAILOVER.zh-CN.md).

## Proxy ownership, tray and updates

The guard separates local CONNECT health from Windows proxy settings. With Route's system-proxy capture on, it confirms and repairs disabled or changed endpoints and active PAC/auto-detection, retrying no more than once per ten seconds. Healthy identical settings are not rewritten. Turn the master switch off before using another proxy client; this immediately cancels queued recovery. TUN does not run this guard; Direct routing skips the separate Internet quality probes.

Left-click the Windows tray icon to show/restore the main window. Right-click opens a native menu; submenus expand on hover. Hidden windows do not stop a running proxy. Simplified Chinese and English are supported. Imported TTF/OTF fonts remain local to the application; native menus use the Windows font.

Update connection settings support unauthenticated HTTP, HTTPS and SOCKS5 proxies. Empty means the updater uses no explicit application proxy; OS TUN routing may still apply. A failed explicit proxy does not fall back to direct. Downloads can be cancelled before installer handoff, with stream and partial-file cleanup. See [update connection](UPDATE-CONNECTION.zh-CN.md).

## Diagnostics

Hidden UI work pauses while backend proxy, monitoring and diagnostic duties continue. Compare memory/CPU only across equivalent service, foreground/background, profile and traffic conditions. Historical benchmarks do not promise a fixed RAM number or improvement in every state.

Use `core-runtime.log` and `system-proxy-health.log` from the application data directory, retaining exact time and error category but removing credentials, node addresses and private destinations. See [troubleshooting](TROUBLESHOOTING.zh-CN.md).
