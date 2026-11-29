# Native Home and quick selection: manual installation

This is an advanced, device-dependent step. Ordinary Home installation is covered in [Install A–Z](INSTALL.md). **There is no automatic native installer in this release.** Build/ZIP checks do not prove physical input or standby behavior.

## Requirements and artifacts

For this optional component, verify a compatible Vetro custom-plugin host with the required APIs, authorized owner pairing/root operator access and the Tizen .NET 3.1 runtime. The reference contract was checked against Vetro 0.5/upstream commit `42bceac690aed4c3ac42cfd2c85f20054fc8c81b`; confirm the actual installed release's compatibility instead of assuming the version. Ordinary launcher use does not require this native setup. Preserved build dependencies are not a recommendation to overwrite working Vetro with a historical whole-app WGT.

The native target is `netcoreapp3.1`, a legacy runtime that generates SDK out-of-support warnings. Building with a newer SDK does not update the TV runtime. Treat this as an advanced compatibility requirement, not universal support for every Tizen TV.

Download corevo-home-plugin.json and corevo-home-native.zip from [Releases](https://github.com/ZivarMahmod/Corevo-Home/releases) and verify SHA256SUMS. The plugin is text; the ZIP contains the native DLL, deps/runtimeconfig, complete res/ assets, licenses and a per-file manifest. Neither is a signed Home widget.

To build them yourself:

~~~sh
python3 tools/build_native.py --dotnet /path/to/dotnet
python3 tools/package_native.py --destination dist
~~~

The native builder defaults to Home. `--home-only` explicitly selects that path. Use `--legacy-vetro` to build the historical full Vetro inputs, including TV-state.

The component uses a separate durable directory on TV: /opt/usr/home/owner/share/corevo-home. Native code belongs under native/; run/, intent and approved catalog must survive plugin updates. Do not put durable files inside the plugin source directory that the host installer replaces.

## Operator sequence

The complete [router installation/API contract](../tools/tv-home-router/README.md) is part of this repository. Follow its exact preconditions, supported methods, response checks and rollback instructions. The sequence is:

1. Install and verify ordinary Corevo Home first. Record the model, existing owners, app ID and current plugin trust. Back up the previous signed Home, Corevo native directory/state and relevant old owner settings privately.
2. Read GET /plugins through your existing paired Vetro operator. If custom plugins are not already permitted, the owner must decide and configure trust in Vetro before continuing. Do not silently change trust, Developer Mode, developer IP or network exposure.
3. Install the exact verified plugin bundle through POST /plugins/install with its SHA256 header. The host initially leaves it disabled. An existing plugin update must use the host's supported disabled/update state.
4. Transfer the verified native/ tree to a new temporary folder within the durable Corevo root using the existing trusted file-transfer/operator route. An already working SDB connection can transfer files to temporary storage; root filesystem operations still require the authorized operator. Verify every file against the ZIP manifest on TV, preserve the prior native tree and move the complete replacement into native/ atomically. Do not copy host executables, PDB or dev runtime files.
5. Retire the old Vetro custom launcher through its supported POST /dock disableCustom action (ordinary Vetro mode disable too if enabled). Verify its old intent is off and old PID/unit stopped. Do not disable unrelated plugins or kill all .NET processes.
6. Enable the Corevo plugin through POST /plugins/corevo-home/enable. GET /plugins/corevo-home/api/status must confirm the distinct Corevo unit/native PID, no error and no handoff conflict.
7. Only after the replacement is healthy, disable the exact legacy Home-to-GarageHome physical remap if present. Read/preserve every other rule and confirm the supported remap save. Verify the old exclusive input filter stopped so the new owner can receive Home.
8. Open Home so it publishes its approved visible catalog. Wait for catalogPending:false. Confirm the actual native process uses the private Corevo DLL, expected flags and matching deployed hash. inputCapture must be complete for all selected physical devices, not merely running/unknown/partial.

The router contract supplies JSON bodies, fixed paths and ownership checks. Keep Vetro keys in private files/headers, never source, shell history, screenshots or issues. A transfer, FIFO reply, PID or HTTP200 does not prove that the intended screen appeared.

## Required physical acceptance

From another app, press the actual remote Home once for quick selection, again for full Corevo Home. Repeat after waiting, after standby/wake and after reboot. Test PIN-locked apps and inputs/settings/audio panel selections. Confirm other remote keys and releases still work. A delayed Samsung fallback does not meet this requirement.

POST /plugins/corevo-home/api/home exercises the native FIFO/software path; generic XF86Home injection uses a different route. Neither replaces a physical remote test. **Physical Home and standby are not accepted as solved by this public release.** Record the outcome for your own TV before relying on permanent ownership.

## Recovery

Keep the previous verified native files/state. Use the distinct Corevo unit and verify its PID belongs to the exact Corevo DLL before stopping it. Restore only the owned component, then verify status and actual behavior. Do not reset every remap or re-enable Samsung as an automatic failure fallback. Full removal/restoring Autorun is a deliberate separate owner operation. See the detailed [rollback contract](../tools/tv-home-router/README.md#rollback).
