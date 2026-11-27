# Troubleshooting

Start with the ordinary Corevo Home app and the actual TV screen. A successful network reply, a saved preference, a running PID and a displayed result are separate checks. Record the model, firmware, Tizen version, Corevo version and which step failed; do not put passwords, tokens, certificate files or private runtime data in an issue.

## The screen shows only the map

The map is in **Helskärm** mode. Choose **Visa översikt**, or press Back once, to return to the Home overview. The normal Home content has not been removed. Back first closes an open customization dialog, so a second Back may then be needed to leave the expanded map.

**2D uppifrån** and **3D** select the projection. **Anpassa kvarteret** contains angle, framing, zoom, light and motion choices. 3D restores the preceding isometric angle rather than choosing an unrelated view. The initial map/scene rebuild after a projection change is different from its idle state; wait for painting to settle before interpreting a screenshot.

## Home opens Samsung

This is a failed Home acceptance test. Do not call it fixed based on a status flag or substitute a scheduled Samsung close as proof.

1. Open Corevo directly from the installed-app list. Confirm its app ID is `GarageHome.launcher` and that the expected version is installed.
2. Check that the Vetro root service is connected and that the installed version supports the Corevo plugin API. Ordinary Vetro launcher/custom-launcher ownership, an old Home remap and the Corevo native owner must not compete for the same input.
3. For an intentionally installed Corevo native owner, read its status. `componentInstalled:true`, `running:true`, no handoff/error and complete input capture are useful diagnostics, not physical proof. `partial` or `unknown` capture is not accepted.
4. Check the native runtime file manifest and that the process uses Corevo's own native directory, private runtime files and separate service. Installing only the plugin JSON does not install the native DLL/resources.
5. Use the existing supported owner-retirement/installation procedure. Do not disable random Samsung services, change Developer Mode's Host PC IP, stop arbitrary `dotnet` processes or reinstall Vetro just to make a status indicator green.
6. Test the **physical** remote from another app. One short Home press should show Corevo quick selection; the next should show the full Home page. Test a delayed return, standby/wake and a cold start separately.

The generic injected key named `XF86Home` is not the same test as physical input captured by Corevo's native owner. `/plugins/corevo-home/api/home` exercises the native FIFO/software path and is also not a physical-key test. Physical Home/standby acceptance remains unverified for the public release; do not treat one route as evidence for another.

If the native component is unavailable, launch Corevo directly while investigating. Keep a recovery path to the previous signed app and owner configuration. Do not publish credentials or automatically discard the owner's saved Home intent.

## The app installs, but root controls do not work

Installing the Home WGT installs a web app. It does not root the television or install Vetro's service. Basic Tizen app launch and local UI may work while root-powered controls remain unavailable.

Use a Vetro release that supports your TV and the integration you intend to enable. The public default `runtime:'vetro-monitor'` uses supported monitor/settings fallbacks where available. Some advanced shared settings, task-manager actions and quick-owner features require the Corevo-specific modules; their existence in this repository does not mean stock Vetro exposes those endpoints.

A 404 for an extension is not a reason to fabricate a success or write directly into the TV's databases. Follow the model's supported native settings panel when no verified writer exists.

If an R3 picture write reports `DEVICE_PROFILE_REQUIRED`, the server has not established the exact trusted device profile/identity required by that adapter. Read [DEVICE-PROFILES.md](DEVICE-PROFILES.md). Default/unknown/mismatched devices stay read-only for these writes. A client field, copied model string or reference-family name must not be used to bypass the gate.

## Pairing, credentials and connection failures

Keep TV control on a trusted local network. Pair the operator/companion through the supported Vetro flow and store its token in the local private configuration, never in tracked JavaScript or a public issue.

Do not assume that the TV's LAN address belongs in the Developer Mode **Host PC IP** field. Those settings have different purposes. Existing Vetro/TizenTube installations may depend on a loopback Host PC IP; preserve it when the approved installation route already works. A reachable debug/relay port alone does not prove install permission, signing authority or a working service.

When using the companion server, its exact configured origin and the request's Host/Origin must match. A denied request should remain denied; do not solve it by exposing credentials in the browser, disabling CSRF or opening access to all origins.

## Signing or update identity is rejected

An unsigned WGT is not installable release proof. Sign it with the profile appropriate to the target TV. Keep the exact `GarageHome.launcher` / `GarageHome` application/package identity for an in-place upgrade and use the same author certificate as the existing installation.

A new author certificate cannot silently replace the old author. Do not uninstall the existing app or choose a different app ID as an automatic workaround: that can create a second launcher or lose local state. Preserve the current signing profile and backup/restore route. A first installation on another owner's TV uses that owner's own certificate; the maintainer's private keys are never part of the repository.

Read the actual installed inventory after the update. An installer saying the request was submitted is not enough. Cached inventory may show the earlier version; the Vetro inventory supports an explicit refresh. Check installed payload/version and visible behaviour as well.

## The scene is blank or larger than expected

First distinguish an error message, a released hidden scene, the current 2D/3D view, and a still-painting screen. When Home is hidden, the scene deliberately releases its backing raster. It should be recreated when the visible Home page returns. A hidden 1 × 1 canvas is an optimization, not itself a defect.

On the actual TV, capture the whole compositor after rendering settles. A browser fixture or an app buffer from a previous frame is not the same picture. Do not change production code solely because one image viewer renders a thumbnail incorrectly; inspect the original image and reproduce on screen.

Full screen expands the existing Home canvas and retains the eco raster cap. It does not request a 4K raster just because the panel is 4K. This is intentional to bound memory and paint work.

## GPS shows no bus

Start with configuration: default GPS is unconfigured, and mock/off mode intentionally makes no GPS request or overlay. Live GPS requires your own supported provider/group/line, bounds, three map anchors and matching custom geometry. Changing the weather city does not configure them. A successful provider response may contain no matching bus inside your custom model; that should display no bus.

Check the UI's fetched time and connection state. GPS is read on a nominal 10-second foreground cadence. After a failure or an old snapshot, positions are hidden. Returning from another app may require a fresh read. Never fill a network failure with a simulated bus or silently extrapolate an old location.

The feed does not supply the GPS observation's own timestamp. “GPS hämtad” is the receiver's fetch time. Approximate map registration can place a real received coordinate imperfectly relative to the illustration.

## A stop has no departure, or there is no countdown

Check the selected stop, platform and the provider response. “No upcoming departures”, “time missing”, “cancelled”, stale data and connection error mean different things. Do not convert an empty/error response into a timetable row or claim a prediction for a scheduled-only time.

No stops are bundled. Configure your own supported provider and valid stop-area IDs/names. Unconfigured transit is intentionally inactive. An empty reply for one configured stop does not prove another stop or the client is broken. Active departures poll at a nominal 30-second cadence while the panel/dialog is relevant; full-screen area pauses the hidden departure card.

## Weather is missing or the theme does not follow the expected sun time

No weather location is configured by default, so no weather request is made. If wanted, run the local wizard or set your own optional place in the local configuration. The fictional/custom area and weather location are separate inputs. Check that the clock, date and coordinates are correct. Weather uses the last valid Open-Meteo response and has a bounded refresh cadence; it is not a constant real-time sensor.

A manual light/dark choice overrides automatic appearance. Without usable coordinates, Home falls back to a time schedule. Changing a background to black does not necessarily change the TV panel's brightness or every other app's output.

## Bluetooth is visible, but the device is not connected

The shortcut opens Samsung's Bluetooth audio panel. Discovery, selection and pairing occur there, using the TV's supported device flow. A paired device can still be disconnected. A screenshot of a device list does not prove a new pairing or audio playback. Device compatibility and native panel IDs vary by model.

## IKEA lights do not appear on Home

The optional DIRIGERA backend is API-only in this launcher version; there is no wired Home lamp-control UI. Preserve this distinction when testing or reporting a feature.

The pairing helper requires the owner's hub address and a previously verified certificate fingerprint. Start a new pairing request before pressing DIRIGERA's ACTION button briefly, then finish within the request's validity window. Do not use the reset hole or keep pressing indefinitely. The hub token and any TV-request key remain private. Backend tests use controlled collaborators and do not prove that a physical lamp changed.

## Companion video is not the current TV picture

The optional companion can serve a separately configured media/HLS source. A playable stream or `HTTP 200` does not prove that the Samsung display is being captured. Describe the source honestly; do not call a separate player “TV mirroring”.

## Browser preview or tests behave differently from the TV

The read-only preview is for UI work. It strips TV/backend control configuration. Neutral settings make no external location/transit requests; explicitly configured public data remains subject to the preview's allowed-source policy. App tiles are labelled samples because no physical installed-app inventory is attached. The real public provider replies and any test fixtures are different sources; fixtures and TESTDATA must stay labelled. Do not present sample apps as an actual installed inventory or the browser page as a TV screenshot.

The maintained target is a Tizen 6 generation web engine (Chromium 76), using compatible JavaScript. Modern Chromium/jsdom tests are useful but do not establish rendering, native APIs, input ownership or signing on that engine. Run the repository's listed checks and then validate the relevant flow on the target hardware.

For a useful public bug report, include the reproducible steps, expected and actual behaviour, version and relevant sanitized log/error code. Include a screenshot only after checking that it does not reveal account names, addresses, home markers, kiosk/customer information or access keys.
