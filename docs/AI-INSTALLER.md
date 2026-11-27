# AI-assisted installation and customization

This guide is for an assistant helping a new owner install or modify Corevo Home. Read the repository's [AGENTS.md](../AGENTS.md), [README](../README.md), [installation choices](SETUP-CHOICES.md), [installation guide](INSTALL.md) and relevant source before changing anything.

Corevo Home is a downloadable launcher with optional integrations. Do not assume the new owner's TV, home, network, account or preferred modules match another installation. No real geographic area is bundled. Keep the fictional mock, turn it off or import the owner's own model.

## 1. Ask a compact set of setup questions

Ask only for information not already available through the owner's authorized local environment:

- What exact Samsung TV model and Tizen/firmware version are in use? Can current device information be read using the owner's existing connection?
- Which computer OS will build/install it? Is the TV on the same trusted LAN, and which developer/relay route already works?
- Is this a fresh installation or an update? Which launcher/app IDs and signing profile already exist? Is a known-good signed package/settings backup available?
- Is Vetro/root already installed and working, and what versions/capabilities does it actually expose? Does the owner want ordinary Home as an app or global native Home ownership?
- Which optional features are wanted: no area/mock/custom area, weather/solar, departures/GPS, Bluetooth shortcut, web remote, hub API, Player or media?
- Does the owner want to keep Home independent of a computer, or is a separate always-available server acceptable?

Do not ask for passwords, tokens, certificates or private keys in chat. Keep paired secrets and detailed fingerprints/DUID reports local. A city label or approximate public location is enough for weather; do not require an exact residential address.

## 2. Verify the current tools and upstream requirements

Use primary sources and the installed tool's `--help`/version. Software and TV firmware can change.

- [Garage Home README](https://github.com/zerodevb/garage-home/blob/main/README.md) and [upstream development guidance](https://github.com/zerodevb/garage-home/blob/main/CLAUDE.md): compare requirements and architecture, without blindly replacing Corevo customizations.
- [Apps2Samsung releases](https://github.com/Apps2Samsung/Apps2Samsung/releases/latest), [product README](https://github.com/Apps2Samsung/Apps2Samsung/blob/beta/README.md) and the matching release's help: inspect own-WGT signing/install and diagnostics for the owner's platform. The repository's main channel can be a manifest rather than the product README.
- [Samsung TV device/developer guide](https://developer.samsung.com/smarttv/develop/getting-started/using-sdk/tv-device.html): apply the steps for the actual model/firmware.
- The owner's installed Vetro release documentation/API: use it only for selected root/native capabilities. A bundled historical dependency is not a reason to replace working Vetro.

Treat upstream reference-device results, the widget's declared minimum, build/runtime targets and a real physical test as different evidence. Do not promise every Samsung/Tizen TV is supported. Document the exact target and remaining unknowns.

Read [DEVICE-PROFILES.md](DEVICE-PROFILES.md) before enabling firmware-specific picture writes. The default R3 path is read-only without a trusted host profile plus verified matching identity. The current named reference profile is not universal hardware acceptance. Another model needs an evidence-backed server adapter/profile and tests, not a client setting or a copied model string. Unknown model/firmware stays unknown.

## 3. Produce a plan matched to that owner

Start with the launcher. For a neutral ready-built install, use the release's unsigned WGT through the owner's suitable signing/install route; do not require an entire development environment unnecessarily. For source customization, use `python3 tools/setup_home.py --wizard` (Windows: `py -3`) or validate a deliberate `config/home.local.json`. Keep unchosen services null/off. Map, weather and transit are separate inputs.

Choose one established installation route. Apps2Samsung can handle an owner's local WGT through its GUI or documented CLI; inspect current signing/install options before executing. Preserve the existing author identity for an upgrade. Do not uninstall a working app, change Developer IP or create another app ID merely to get past a signing error. Avoid competing SDB connections.

If custom mapping is requested, read [map-source/README.md](../map-source/README.md), validate owned local geometry and registration, then configure GPS only when the model and provider match. Another transit provider needs an actual adapter, not a renamed city or sample payload.

Native/global Home is an advanced separate decision. Inspect the existing owner/remaps, backups, compatible runtime and plugin trust. Use [INSTALL-NATIVE.md](INSTALL-NATIVE.md); no silent root/trust/network changes. Do not describe this path as finished solely because files transferred.

## 4. Make changes in the owning source

Before editing run the Git checks in AGENTS.md. Reuse the launcher's existing navigation/state, runtime adapters, settings and PIN policy. The existing Tizen launcher intentionally uses browser JavaScript and native collaborators; a framework rewrite is not required for installation.

Keep local TV/place/transit/map/service configuration and generated signed artifacts out of commits. Use explicit fictional fixtures for tests. Preserve LICENSE/NOTICE and component-specific terms. Do not copy someone else's household, screenshots, accounts or runtime backups into an example.

For optional lamp/media modules, explain current limits before promising a UI: DIRIGERA is an API backend; the TV lamp screen is not connected. Companion HLS is configured media, not general TV screen mirroring.

## 5. Verify and hand over

Run appropriate source/setup/build tests and test ordinary preview navigation, direct reload and back/forward where applicable. Verify generated WGT contents and local private configuration separately from public neutral artifacts.

After an authorized TV installation, check actual app identity/version and loaded files, then the visible screen, app launch, Back, saved choices and chosen integrations. For native Home, physically test first press quick selection/second press full Home from another app, after waiting, after restart and after standby. Mark unavailable physical checks **unverified**.

Give the owner the exact local start/install commands, selected modules, prerequisites, private configuration locations, host uptime needs and rollback path. Say separately what was built, installed, software-tested and physically accepted. An HTTP success, PID or status flag is not a visible-device test.
