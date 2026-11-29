# Install Corevo Home from A to Z

Public version **1.14.0**. Begin with the launcher and add only the modules you want. There is no preconfigured household, TV, geographic area, account or server. The map is fictional. [SETUP-CHOICES.md](SETUP-CHOICES.md) lists the choices and [AI-INSTALLER.md](AI-INSTALLER.md) helps an assistant adapt these steps to your equipment.

## 1. Identify your target and choose a route

For a TV installation record your exact TV model, Tizen/firmware, computer OS, existing launcher/app identity, signing profile and working developer/relay connection. Determine whether Vetro/root is already available and whether you want ordinary Home as an app or advanced global Home ownership. No root integration is needed merely to preview the UI.

The widget declares **Tizen 6.0 minimum** and targets Chromium 76 JavaScript. These are compatibility declarations, not proof that all such TVs work. Check [Garage Home's current upstream requirements](https://github.com/zerodevb/garage-home/blob/main/README.md), [Apps2Samsung's product guidance](https://github.com/Apps2Samsung/Apps2Samsung/blob/beta/README.md) and the actual device's supported route.

## 2. Download a package or source

For a neutral ready-built launcher, download the unsigned Home WGT from [Releases](https://github.com/ZivarMahmod/Corevo-Home/releases/latest) and continue at step 6. No Python/Node build environment is needed to sign/install an existing package. Confirm its version and SHA256SUMS first. For per-installation map/data configuration, code changes or a computer preview, use the source route below.

Install **Python 3.12+**. A TV build also requires **Node.js 20+**. Download/extract the repository or clone it:

```sh
git clone https://github.com/ZivarMahmod/Corevo-Home.git
cd Corevo-Home
python3 tools/preview.py
```

Open **http://127.0.0.1:9082/**. Windows: use `py -3` instead of `python3`, or double-click `START-WINDOWS.cmd`. Linux: `sh START-LINUX.sh`. Keep the terminal open; Ctrl+C stops it.

The actual launcher UI uses labelled sample apps. The area view is off by default; choose the optional fictional mock to try 2D/3D. Default settings make no location/weather/transit request. The preview has no TV authority or account enrolment. It can display explicitly configured public data, while TV/backend control settings are stripped from its preview configuration.

## 3. Configure your launcher

Install dependencies and run the local wizard:

```sh
npm ci --ignore-scripts
python3 tools/setup_home.py --wizard
```

The wizard asks about:

1. Preview or your own TV connection.
2. Optional city/coordinates for weather and solar colours; none by default.
3. Fictional mock area, area off, or import of your own local map JSON.
4. Optional supported departures with your own stop IDs/names.
5. Optional own community/public-board URLs, without credentials.

It writes ignored **config/home.local.json** and generates **Corevo-Home-R2/source/home/launcher/garage-config.js**. Read the selected values before building. The advanced GPS registration is prepared as local JSON; for a custom map the wizard can load that file instead of asking for individual anchor values. Native, hub, Player and server installation remain separate steps.

For a neutral build use `npm run setup`. For repeatable custom settings, edit your ignored JSON and apply it:

```sh
python3 tools/setup_home.py --config config/home.local.json --force
```

`--force` explicitly permits replacing the generated local settings. See [config/README.md](../config/README.md) for accepted fields and validation. Do not put passwords, paired tokens, private keys or certificates into Home JSON/JavaScript.

## 4. Choose a map and data sources

Leave area off for the simplest launcher, choose the invented mock to try 2D/3D, or import a local custom model according to [map-source/README.md](../map-source/README.md):

```sh
python3 tools/regenerate_map.py --config map-source/own-map.local.json
```

The wizard can invoke this import for a selected custom model. To restore the fictional model run `python3 tools/regenerate_map.py`. Never use the generated JS as the only source of a custom map. Changing weather coordinates does not generate geography.

Departures need explicitly selected stops for the supported provider. GPS needs an explicitly configured line/group, bounds, three valid affine anchors and matching custom geometry. GPS is off over mock/off mode. No original stop, area, bounds or coordinate registration is supplied. Other providers need their own verified adapter; no simulator substitutes for failed live data.

## 5. Build

```sh
npm run build
```

Output: **dist/corevo-home-1.14.0.unsigned.wgt**. Identity: `GarageHome.launcher` / `GarageHome`. This command neither signs nor installs.

The widget builder defaults to Home. Release builders can use `tools/build_widgets.py --destination dist --source-revision FULL_COMMIT` for a clean matching reviewed commit. The optional historical Vetro build uses `--legacy-vetro` and its own native inputs. Do not publish a personalized build as a neutral release or include ignored owner settings in a source archive.

## 6. Prepare your TV and signing identity

Follow [Samsung's developer device guide](https://developer.samsung.com/smarttv/develop/getting-started/using-sdk/tv-device.html) for the actual TV/firmware. Keep TV and computer on a trusted private LAN. Use your own addresses and supported installation route.

The Developer Mode Host PC IP is not necessarily the TV's address. A fresh developer setup typically authorizes the install computer. A working TV-local Vetro/relay setup can have different requirements; preserve its established configuration. Do not copy a maintainer's Developer IP or start competing SDB connections.

For an update save the last working signed WGT, original author profile and private settings backup. Read installed app ID/version before changing anything. A matching app ID signed by another author is not automatically a valid upgrade. Do not uninstall a working launcher, remove its data or silently create a second ID to work around signing.

## 7. Use Apps2Samsung for your own WGT

Obtain Apps2Samsung separately from its [official releases](https://github.com/Apps2Samsung/Apps2Samsung/releases/latest). Read the [product README](https://github.com/Apps2Samsung/Apps2Samsung/blob/beta/README.md) for your computer/phone platform and matching release. The signing/install tool has its own license and is not bundled in Home.

With the **GUI**, connect/select your own TV, use diagnostics to check its model/Tizen and existing installed apps, then choose the built local WGT. Use the appropriate own-file signing/install flow for that TV. Enter signing/account details only in the tool's supported local authorization flow. Preserve the existing author and declared app identity for an upgrade. Confirm installation on the TV when required.

With the **CLI**, inspect the installed version's current help before using its signing/install options:

```sh
apps2samsung-cli --help
apps2samsung-cli sign --help
apps2samsung-cli install --help
apps2samsung-cli installed --tv YOUR_TV_IP --json
```

Windows may use `apps2samsung-cli.exe`; replace `YOUR_TV_IP`. For a compatible Samsung-certificate route, the current CLI command shape is:

```sh
apps2samsung-cli sign dist/corevo-home-1.14.0.unsigned.wgt -o dist/corevo-home-1.14.0.signed.wgt --tv YOUR_TV_IP --samsung-cert --json
apps2samsung-cli install dist/corevo-home-1.14.0.signed.wgt --tv YOUR_TV_IP --own-id --launch --json
apps2samsung-cli installed --tv YOUR_TV_IP --json
```

If your TV and existing installation specifically use the Tizen public profile, the alternative signing shape is:

```sh
apps2samsung-cli sign dist/corevo-home-1.14.0.unsigned.wgt -o dist/corevo-home-1.14.0.signed.wgt --tizen-cert public --json
```

These are alternative signing routes, not instructions to change authors. Use the existing Samsung/Tizen identity supported by your model and installed tool. The examples are based on [Apps2Samsung's primary CLI help source](https://github.com/Apps2Samsung/Apps2Samsung/blob/beta/Apps2Samsung.Cli/Help.cs); check your own release's help first.

Install the **signed local file**, retaining `GarageHome.launcher` / `GarageHome`. `--own-id` preserves the declared identity; it does not make a mismatched author certificate compatible. Avoid remove-first, allow-remove or new-ID workarounds during an in-place update. Tizen Studio with the correct existing profile is an alternative established route.

A transfer may mean awaiting confirmation, not installed. Refresh the actual inventory, verify **1.14.0** under the correct ID, launch and inspect the screen. A submitted request, cached inventory or PID is not visible acceptance.

## 8. Verify ordinary Home before advanced modules

Test actual app startup, favourite launch, app library, search, Back, focus, saved settings and your selected mock/off/custom area. Verify chosen data-source states; unconfigured, loading, empty, stale and error are different outcomes. Model-specific root controls can remain unavailable in an ordinary launcher installation. Native R3 picture writes default to read-only without a verified server capability profile; [DEVICE-PROFILES.md](DEVICE-PROFILES.md) lists the current narrow reference and how another device must be evaluated. Do not copy that profile into client settings to enable unsupported controls.

Home's `Kom igång` menu summarizes setup and routes to existing relevant settings. It is a guide/status view; it does not collect service credentials or automatically install device modules.

## 9. Add native Home ownership only if needed

Read **[INSTALL-NATIVE.md](INSTALL-NATIVE.md)**. This is a separate manual installation with compatible Vetro/root capabilities, legacy Tizen .NET runtime, trust decision, backups, explicit old-owner handoff and physical tests. Bundled historical source is not a recommendation to overwrite working Vetro.

**Physical Home and standby/wake are not accepted as working for this public release.** On the actual target remote, test first Home press from another app → quick selection, second press → full Corevo Home. Repeat after waiting, restart and standby. Complete capture/software status does not replace these checks.

## 10. Add only optional services you need

**Garage Player:** `python3 tools/build_player.py --destination dist` produces `dist/garage-player-1.1.0.unsigned.wgt`, separate identity `GaragePlay.player`. Sign/install using your own suitable route. No playlist, account or channel is supplied.

**Companion development server, no TV authority by default:**

```sh
python3 -m venv .venv
. .venv/bin/activate
python -m pip install -r server/requirements.txt
python tools/run_local.py
```

Open **http://127.0.0.1:9081/**. Windows: create the venv with `py -3 -m venv .venv`, then use `.venv\Scripts\python.exe` instead of activation/`python`. The terminal prints the private first-owner setup-token file's location. Open it locally and enter it in the first-owner form; never publish the value. `--catalog-fixture` supplies labelled examples, not TV authority.

**Optional Linux/WSL Docker host:**

```sh
python3 tools/configure.py --origin http://localhost:9080 --bind 127.0.0.1
docker compose --env-file .env up -d --build
```

Open **http://localhost:9080/**. Configuration creates private `.env` and `.corevo/`, refusing an unintended overwrite. The private first-owner token is `.corevo/secrets/bootstrap-stable`. No TV is paired by default.

Connect a TV separately through the supported paired Vetro flow. Configure explicit backend Vetro URL, private token file and expected fingerprint together. `python3 tools/tv_fingerprint.py http://YOUR_TV_IP:8001` obtains the fingerprint; keep device reports private. Review `tools/configure.py`, `server/config.py` and [SECURITY.md](../SECURITY.md). Do not expose the backend directly to the Internet.

**DIRIGERA:** optional backend API, no wired TV lamp-control screen. Use your own hub, verified certificate fingerprint and private paired token. Read `python3 tools/pair_dirigera.py --help`.

The installed launcher does not need its build computer online. A selected companion, hub integration or media producer needs its own host available. Companion HLS is configured media, not Samsung screen mirroring. [SETUP-CHOICES.md](SETUP-CHOICES.md) lists each dependency.

## 11. Update and recover

Retain the working signed package, author profile and private settings before updates. Roll back by reinstalling the known compatible package with the same identity, then verify actual inventory, settings and screen. Native/router rollback is separate; use its guide. Do not delete app data, reset every remap or re-enable Samsung as an automatic repair.

Keep a record of your selected modules, configuration file locations, required hosts and physical tests. See [troubleshooting](TROUBLESHOOTING.md), [development](DEVELOPMENT.md), [features](FEATURES.md) and [licenses](LICENSES.md).
