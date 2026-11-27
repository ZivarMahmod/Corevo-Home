# Working on Corevo Home

Follow the current user's request and applicable instructions nearest the edited files. Treat this repository as a configurable public launcher, not a copy of any owner's TV or household.

## Start with the target installation

Read README.md, docs/SETUP-CHOICES.md, docs/INSTALL.md and docs/AI-INSTALLER.md. For firmware-specific native settings also read docs/DEVICE-PROFILES.md; only trusted server identity/profile verification can permit the narrow supported writes. A launcher setting or copied model string is not authority. Before device work, establish the exact model, Tizen/firmware, computer OS, existing launcher/signing route, Vetro/root availability and desired modules. Prefer authorized read-only discovery over asking for facts already available locally. Never ask for passwords, private keys, tokens or certificates in chat.

Check current primary Garage Home, Apps2Samsung, Samsung and selected Vetro documentation plus the installed tool's help. Do not copy another owner's TV address, Developer IP, certificate, home region or reference-device assumptions. Declared Tizen minimum, upstream tested hardware and actual Corevo physical acceptance are separate claims.

## Preserve source and ownership

Before changes run:

```sh
git rev-parse --show-toplevel HEAD
git status --short --branch
```

Preserve mixed work. Do not broad reset, clean, stash, overwrite unrelated files or force-push without the current user's authority. Stage only task-owned files.

The launcher uses existing Tizen-compatible browser JavaScript and runtime/native adapters. Modify the owning source and reuse navigation, state, settings, focus and PIN checks. Do not add a parallel demo/UI or rewrite frameworks merely to install it. Rebuild generated outputs from source.

## Keep installations independent

Default configuration is neutral: no TV address, location, stops, credentials or backend. Area view is off by default; the optional bundled model is fictional. Keep unchosen services null/off and do not make location/transit calls until explicitly configured. GPS requires a matching custom map and registration; no live bus over mock geometry.

Store owner configuration, custom local map source, paired keys, signing profiles, signed WGTs and device reports in ignored local files. Never put them in public commits, fixtures, screenshots, release assets or issues. Preserve the PolyForm license, required notices and all component-specific terms.

## Validate and report truthfully

Use documented tests appropriate to the change. Verify neutral and configured setup, actual navigation, canceled/hidden requests and real error/empty/unconfigured states. Test fixtures must be labelled and must not replace failed live data.

Publishing, installation, root/trust/network changes and destructive actions require authority from the current task. Preserve working installation/signing identities and a rollback route. Read docs/INSTALL-NATIVE.md before native handoff.

Physical Home and standby/wake are not accepted as working for this public release. Required behavior is first actual Home press from another app to quick selection, then full Corevo Home on the next press, including after waiting/restart/wake. Software injection, FIFO/status success and a PID do not prove physical acceptance.

Report source reviewed, tests run, artifacts built, installed runtime and physical checks separately. State unverified items plainly. Do not claim universal TV support, a wired TV lamp UI or general Samsung screen mirroring.
