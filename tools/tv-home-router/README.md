# Corevo Home native router

This user plugin owns the permanent Corevo Home route. It does not replace Vetro's signed package. The installed Vetro 0.5.0 service owner corresponds to upstream `42bceac690aed4c3ac42cfd2c85f20054fc8c81b` (installed package namespace `e7rQWd7ZPx`). `dock.js`, `dock-catalog.js`, `atomic-file.js` and the corresponding service/catalog tests were imported from that exact owner before the small Corevo options were added.

## Build and focused checks

From `the repository root`:

```sh
node Vetro-kallkod/app/tests/dock.test.cjs
node Vetro-kallkod/app/tests/dock-catalog.test.cjs
node Vetro-kallkod/app/tests/corevo-home-dock.test.cjs
node tools/tv-home-router/index.test.cjs
node tools/tv-home-router/build.cjs "$(pwd)/dist/corevo-home-plugin.json"
```

Only the four text JS files are bundled. Native artifacts are built separately from `Vetro-kallkod/dock/Launcher.csproj`, target netcoreapp3.1. Do not use the donor-wide native build or re-sign/install Vetro's whole WGT.

## Runtime ownership and paths

Fixed durable data root: `/opt/usr/home/owner/share/corevo-home` (created for the existing TV service identity, normally UID 5001, mode 0700). The plugin installer replaces its own source folder and preserves only config.json, so native/state data deliberately lives outside that folder.

- `native/`: reviewed `tvlauncher-dotnet.dll`, `.deps.json`, `.runtimeconfig.json`, `res/`.
- `run/`: private `tvlauncher.pid`, `tvlauncher.fifo`, `tvlauncher.log`.
- `home-state.json`: private pinned `GarageHome.launcher` intent and saved Autorun value.
- `approved-apps.json`, `apps.tsv`, `inputs.tsv`: Corevo's approved visible app catalog.
- Unit: `corevo-home-dock.service`.

The native component runs with `--quick-home --exclusive-home --home-launch GarageHome.launcher`, the full approved catalog and the private runtime directory. Physical Home is consumed before Samsung receives it. Other remote keys, mouse movement, repeats and releases must be forwarded. The private root-owned component holds this interception independently of Vetro service sockets. The delayed Samsung kill guard is absent in this mode. Process failures retain intent and retry; no failure counter clears Home or enables Samsung as a fallback. The transient native unit restarts on failure. Its `StartLimitIntervalSec=0` assignment was verified on this TV's systemd244. Permanent Corevo mode requires that unit and reports a start failure rather than detaching into the root agent's standby-sensitive process group. Plugin/service shutdown leaves that native owner running; controlled maintenance explicitly stops its separate unit.

Before first start the plugin checks the legacy JSON is off and the old native PID/unit is stopped. This makes a half-finished handoff visible. An operator who later re-enables Vetro's old launcher creates a configuration conflict: status reports `handoffRequired`; this is not a supported dual-owner mode. Keep the old launcher controls off. The original updater sees the old state off and its stop paths cannot target Corevo's private PID/unit.

## Operator installation sequence (not performed by these files)

Use the existing authenticated local Vetro operator path and the verified TLS staging channel. Keep credentials in the existing secret files/headers, never command output.

1. GET `/plugins`; record existing `developer`, `developerAllowed`, `signed`, `safeMode`, and registry trust. Do not enable new developer access or bypass a signature requirement. POST `/plugins/install` with this exact JSON bundle and header `X-Vetro-SHA256` only if existing trust permits it. The installer leaves it switched off.
2. Stage the reviewed native runtime under a temporary directory inside the durable Corevo data root; verify every manifest hash. Move the complete directory into `native` atomically. Keep the prior Corevo runtime and Home WGT for rollback. No `.exe`, `.pdb`, or `.runtimeconfig.dev.json` is needed.
3. Retire the old custom owner using supported POST `/dock` body `{"action":"disableCustom"}` (if ordinary Vetro mode was enabled, its supported `disable` action too). This clears old intent, stops `vetro-dock.service`, and restores the old saved Autorun setting. Verify old JSON has `enabled:false, customApp:null` and no matching old PID/unit remains. Do not try to disable the bundled launcher plugin itself; the host forbids that.
4. POST `/plugins/corevo-home/enable`. The new owner pins Home, starts the separate native component and switches Autorun off again while retaining its previous value. Read GET `/plugins/corevo-home/api/status` and verify `componentInstalled:true`, `running:true`, `handoffRequired:false`, and `error:null`.
5. Retire only the old physical63 `garage_home` remap after the new native owner is healthy. GET `/remap`, preserve every other rule, POST the same rules with that exact Home-to-GarageHome rule `enabled:false`, and verify `persisted:true`. Confirm GET `/input` no longer holds the exclusive Home filter and the previous input helper has stopped. Otherwise the native owner cannot receive physical Home.
6. Home posts its actual approved visible order to the catalog route. Wait until status `catalogPending:false`, verify the actual native process points to the private DLL and has the expected flags, and compare deployed DLL hash with the runtime manifest.
7. Require `inputCapture.state:complete` with the current native PID and every selected physical input intercepted. Missing evidence is unknown; partial interception is an error. Confirm virtual forwarding nodes are excluded from capture. Test the physical Home key from another app and after waiting, first quick selection then full Hem. Test app selection with locked/unlocked apps and the three panels. A `/api/home` FIFO test exercises the same router after input receipt; it is not evidence that the physical remote subscription works. Verify sleep/wake and restart separately before calling the requirement accepted.

The underlying scripts use quoted fixed paths. Maintenance stop is `systemctl stop corevo-home-dock.service`, then verify its private PID belongs to the exact Corevo DLL before any kill. Do not use the legacy global PID file or stop arbitrary dotnet processes.

## API contract

POST `/plugins/corevo-home/api/catalog`, content type JSON:

```json
{"apps":[{"id":"org.tizen.netflix-app","name":"Netflix","locked":false}]}
```

Only actual loopback peers and an absent or opaque `null` Origin are accepted. Maximum body 32 KiB; at most 37 unique safe app IDs plus the three panel tiles (native capacity 40). Unknown fields/unsafe labels are rejected. Home and Samsung Home entries are filtered. The locked label is informational: every app and special selection passes through Home's persisted PIN/visibility/nonce policy again. No native direct-launch fallback is added.

Success: `{"ok":true,"count":1,"changed":true,"pending":true}`. The file is saved atomically. Metadata/icons are read only when inventory/order/lock state changes, then one native restart applies the catalog. Identical catalogs cause no registry read or restart. There is no FIFO catalog reload in this exact native owner, so a changed catalog has a short controlled restart gap. Latest pending changes coalesce; supervision runs every 15 seconds.

POST `/plugins/corevo-home/api/home` with `{}` sends the fixed `home` command to the verified private native FIFO with a bounded writer; it does not inject Samsung's Home key. `delivered:true` confirms FIFO delivery, not physical display acceptance.

GET `/plugins/corevo-home/api/status` is read-only and reports owner/target, native presence/PID, errors, handoff conflict, catalog count and pending state. `inputCapture` distinguishes `complete`, `partial`, and `unknown`; running alone does not prove physical input ownership.

Special target strings are exactly `home`, `panel:inputs`, `panel:settings`, `panel:audio`, all relayed through the same AppControl data keys and Home policy. No raw HDMI selection is advertised here.

## Rollback

Preserve the durable state and app approval files. For a component rollback, disable this plugin's supervision, stop/verify the distinct Corevo unit, restore the previously verified Corevo native directory atomically, re-enable the plugin and verify the Home flow. The plugin installer requires it off before an update and does not preserve native files in the plugin source folder. Keep durable files outside that folder.

Do not automatically re-enable Samsung Home or the old failed physical handler as a rollback. If the new component fails on the real TV, keep the Corevo intent/state, retain evidence, and repair the authoritative component. Explicit full removal is a separate operator task that must account for the saved Autorun setting.

## Verification boundary

The source and focused tests are checked. This implementation alone does not prove real physical-key delivery, TV rendering/timing, PIN entry on the actual remote, or boot/wake behavior. Those require the operator's live post-install checks.
