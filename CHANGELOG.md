# Changelog

## Unreleased

- Use revision-bound R3 capabilities and verified readback for the four supported picture writes in Home, the Vetro dashboard and the companion. Keep legacy Vetro settings read-only.
- Read the canonical ConnMan IPv4 field and preserve older address forms in Home.
- Remove unused launcher styles and use layout properties supported by the Tizen 6.0 web engine in the affected views.
- Default both Python builders to Home and make the Home widget payload explicit. The historical Vetro build is available via `--legacy-vetro`.

## 1.14.0 — 2026-11-27

Standalone launcher distribution based on Garage Home, with neutral defaults and explicit optional integrations.

- Replaces all bundled real-area geometry, map-source snapshots, geographic registration and local stop defaults with a genuinely fictional model. The area view is off by default; choose the mock or import an owned local custom model.
- Leaves weather location, TV address and transit unconfigured. No weather/transit calls occur until explicitly configured. GPS requires a matching custom map.
- Adds guided local configuration, setup status/navigation, installation choices and AI-assisted onboarding that starts with the new owner's model/firmware, tools, signing identity and desired modules.
- Preserves Home/app library/favourites/search, PIN policy, 2D/3D/full-screen renderer, solar/manual appearance, reduced motion, supported TV shortcuts, Bluetooth-panel shortcut and ambient views.
- Preserves configurable supported transit adapters with real-data semantics, freshness, cancellation and bounded foreground work.
- Documents the Apps2Samsung route, neutral/custom build, optional server/Player/native/hub modules, independent host requirements and recovery.
- Gates firmware-specific R3 picture writes behind a trusted server capability profile and verified matching identity; unknown/mismatched/default devices remain read-only for those operations. R4 metadata no longer assumes the reference device. The documented reference is not universal hardware acceptance.
- Retains Garage Home's PolyForm Noncommercial license/required notice and other components' own licenses.

### Compatibility boundaries

- The manifest declares Tizen 6.0 minimum; the JavaScript target is Chromium 76. Neither is universal hardware acceptance.
- Physical Home routing and standby/wake remain unaccepted for this public release and require real target-device tests.
- The native selector is optional, manual and depends on compatible Vetro/root and the legacy Tizen .NET runtime.
- DIRIGERA is backend API-only; Home lamp buttons are not wired up.
- Preview apps/data are labelled examples. Companion video is configured media, not TV screen mirroring.
- Another transit provider or an automatically generated real map needs a genuine implementation, not a relabelled mock.

See [features](docs/FEATURES.md), [installation choices](docs/SETUP-CHOICES.md) and [troubleshooting](docs/TROUBLESHOOTING.md).
