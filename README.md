# Corevo Home

A configurable Samsung Tizen **launcher**, derived from [Garage Home](https://github.com/zerodevb/garage-home). Download it, modify it and install only the optional services you choose.

**Version 1.14.0 · Public source distribution · PolyForm Noncommercial 1.0.0**

[Kom igång på svenska](docs/START-HAR.md) · [Choose your installation](docs/SETUP-CHOICES.md) · [Installation A–Z](docs/INSTALL.md) · [AI-assisted setup](docs/AI-INSTALLER.md)

![Corevo Home launcher preview — labelled sample apps, area view off](docs/images/home.png)

*The default launcher leaves the area view off. This is a browser preview with labelled example apps, not a TV screenshot. Optional [2D](docs/images/map-2d.png) and [3D](docs/images/map-3d.png) screenshots use wholly invented geometry.*

## Install the ready-built launcher

Download the unsigned Home WGT from [Releases](https://github.com/ZivarMahmod/Corevo-Home/releases/latest), then use the [Apps2Samsung signing/install steps](docs/INSTALL.md#7-use-apps2samsung-for-your-own-wgt) for your TV. You do not need Node/Python just to use a downloaded package. The neutral package has no connected services; normal launcher appearance/app choices can be adjusted after installation. Build from source when you want to change code or add per-installation map/data settings.

## Try the launcher on a computer

Install **Python 3.12+**, download/extract this repository and open its folder. With Git:

```sh
git clone https://github.com/ZivarMahmod/Corevo-Home.git
cd Corevo-Home
python3 tools/preview.py
```

Open **http://127.0.0.1:9082/**. On Windows, double-click `START-WINDOWS.cmd` or use `py -3 tools/preview.py`. On Linux, run `sh START-LINUX.sh`. Keep the terminal open; Ctrl+C stops it.

The default installation has **no location, TV address, transit stops, account or backend**. The area view is **off by default**. You can choose an explicitly fictional mock or your own local model when wanted. Weather/transit requests stay off until configured. The browser preview cannot control a TV; its sample app tiles are labelled.

## Build your own installation

Install **Node.js 20+** as well as Python, then use guided local configuration:

```sh
npm ci --ignore-scripts
python3 tools/setup_home.py --wizard
npm run build
```

On Windows, replace `python3` with `py -3`. For a neutral build use `npm run setup` instead of the wizard. Local customization stays in ignored files; never put signing keys or service credentials in Home configuration.

Follow [installation choices](docs/SETUP-CHOICES.md) and [Installation A–Z](docs/INSTALL.md):

1. Preview Home and choose which features you want.
2. Identify your own TV model, firmware/Tizen, installation route and existing signing identity.
3. Keep, hide or replace the fictional 2D/3D scene.
4. Optionally configure your own weather/solar location, supported transit stops and services.
5. Build, sign using a suitable identity, install through Apps2Samsung or your established Tizen route, and verify on the TV.
6. Add native Home handling, a companion server, hub integration or Player separately if needed.

The output is **`dist/corevo-home-1.14.0.unsigned.wgt`**. The wizard configures local settings; it does not root a TV, sign/install an app or pair services. TV compatibility, certificates and native controls depend on model/firmware. The [AI installer guide](docs/AI-INSTALLER.md) gives an assistant the questions and verification steps needed to adapt this to another person's equipment.

## Capabilities

- Home, favourites, app library, search, ordering, PIN rules and directional/OK/Back navigation.
- Optional fictional **2D overhead / 3D isometric** view, four angles, framing, zoom and full screen. Import your own local model; no real neighbourhood is bundled.
- Configurable Östgötatrafiken departure/GPS adapters, inactive by default. Other providers require their own adapter; a city name does not generate a map or configure transit.
- Optional solar colours, manual themes, reduced motion and ambient views.
- Supported TV-control, Bluetooth audio-panel, running-app and resource shortcuts when connected to a suitable runtime.
- Separate optional native quick selector/Home router, companion server/web remote, DIRIGERA backend API and Garage Player sources.

No household area, residential geometry, default geographic registration, private sales/kiosk dashboard, playlist, account, certificate or device configuration is supplied. See [FEATURES.md](docs/FEATURES.md) for prerequisites.

## Compatibility and acceptance

The widget declares Tizen 6.0 as its minimum; its JavaScript build target is Chromium 76. Those declarations are not a tested-device list or a promise that every Tizen 6+ TV works. Other models and firmware need their own checks. Preserve a working Vetro installation; bundled source is not an instruction to replace it.

**Physical Home routing and standby/wake are not accepted as working for this public release.** On each target TV, prove first Home press from another app → quick selection, second press → full Corevo Home, including after waiting, restart and wake. Software routing/status tests are not physical acceptance. Advanced native setup is [manual](docs/INSTALL-NATIVE.md).

DIRIGERA is **backend API-only**; a TV lamp-control screen is not wired up. Companion video is a configured media source, not Samsung screen mirroring.

## Does a computer need to stay on?

The installed launcher runs on the TV. Configured direct public weather/transit calls run there too. An optional companion backend, hub integration or media producer needs its own host available while used. The build/development computer need not stay on for ordinary Home use. A browser preview needs its preview process.

## Documentation

- [Installation choices](docs/SETUP-CHOICES.md), [A–Z installation/signing/rollback](docs/INSTALL.md)
- [AI-assisted installation](docs/AI-INSTALLER.md), [custom map contract](map-source/README.md)
- [Native Home selector and handoff](docs/INSTALL-NATIVE.md)
- [Feature matrix](docs/FEATURES.md), [native device profiles](docs/DEVICE-PROFILES.md), [troubleshooting](docs/TROUBLESHOOTING.md)
- [Development](docs/DEVELOPMENT.md), [architecture](docs/ARCHITECTURE.md)
- [Security](SECURITY.md), [contributing](CONTRIBUTING.md), [changes](CHANGELOG.md)
- [Licenses](docs/LICENSES.md), [credits/notices](NOTICE.md)

## License and credit

Home retains Garage Home's **[PolyForm Noncommercial 1.0.0](LICENSE)** and The Garage Devs' required notice. Public source does not mean unrestricted commercial use. Third-party components keep their own terms. Imported map data needs its own attribution/distribution notices.

Independent project; not affiliated with Samsung, The Garage Devs, Vetro or data providers. Names and trademarks belong to their owners.
