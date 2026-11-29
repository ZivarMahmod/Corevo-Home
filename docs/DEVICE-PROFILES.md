# Device profiles for optional native settings

Ordinary Home navigation, app selection and local appearance are separate from firmware-specific native writes. A downloadable launcher is not proof that every low-level TV setting is writable on every Samsung model.

The default public runtime does not select a native picture-write profile or supply verified device identity. The affected R3 picture controls therefore remain read-only. Unknown model/firmware metadata must stay unknown, rather than borrowing a reference TV's identity. Other supported operations keep their own capability checks.

## Current reference profile

| Item | Declared scope |
| --- | --- |
| Server profile ID | `q75a-2310` |
| Exact model match | `QE55Q75AATXXC` |
| Exact firmware match | `T-NKM2DEUC-2310.0` |
| Bounded picture-write IDs | `backlight`, `contrast`, `sharpness`, `color` |
| Native adapter | The context-bound R3 AVOC implementation in `Vetro-kallkod/app/service/corevo-r3-settings.js` |

This is a narrow source reference profile, **not evidence that every TV in that family or firmware was physically tested**, and not a requirement that every launcher user own this model. It is not an automatic profile-discovery service. It must not grant write access on a different or unidentified device.

Other picture settings remain read-only unless a separately verified implementation explicitly supports them. Global Home routing, app launch, Bluetooth-panel shortcuts and companion services have separate dependencies; selecting this profile does not enable them.

## Server-owned gate

For the JavaScript R3 factory, the trusted host must supply both:

- `options.deviceProfile` equal to the declared profile ID.
- `options.deviceInfo`, a trusted identity object or synchronous function returning an identity object, with matching `model`, matching `firmware` and `verified: true`.

These observations must come from the authorized host's actual device discovery/verification, never from a browser request. Do not manufacture a match by typing the reference values or setting `verified: true` on an unverified assumption. The host adapter is responsible for trustworthy identity and for reflecting a changed/unknown device.

Missing profile, missing verification, identity mismatch or unknown identity keeps these writes unavailable. The JavaScript write route reports `DEVICE_PROFILE_REQUIRED` with blocked status/HTTP 409 instead of dispatching a firmware-specific command. The server rechecks the gate in the write path; a UI flag is not permission.

There is **no `deviceProfile` field in Home's local configuration or wizard**. Adding a client-supplied field must not unlock native operations. The public host injects neither trusted profile nor identity by default.

## Adapting another model or firmware

1. Record the actual model, Tizen and firmware through an authorized read-only route. Keep identifying device reports private. If identity cannot be verified, retain read-only behavior.
2. Inspect current primary Samsung/Vetro/Garage Home sources and the installed runtime's real capabilities. Do not assume a setter name, D-Bus signature, range or return value is shared across models.
3. Add a distinct server capability profile/adapter for only the operations supported by that evidence. Use a trusted host identity source; never use the launcher label or a request body as verification.
4. Verify exact command signatures, value bounds, input/source/picture/HDR context, readback and failure handling. Preserve freshness, conflict detection, concurrency limits and uncertainty handling.
5. Extend `Vetro-kallkod/app/tests/corevo-r3-settings.test.cjs` for default/unknown/mismatch refusal, the supported positive case, device-identity changes and readback/context failures. A successful fixture does not establish hardware safety or compatibility.
6. Build and deploy only the affected authorized component with a rollback path. Verify each intended write and its readback on the actual target TV; record physical acceptance separately from software tests.
7. Update this matrix with the exact scope and evidence. Do not broaden a profile to every model/firmware merely because one setter happened to return success.

The implementation owner is `Vetro-kallkod/app/service/corevo-r3-settings.js`. Its tests in `Vetro-kallkod/app/tests/corevo-r3-settings.test.cjs` import that same service module. R4 target metadata must remain neutral when actual identity is unknown; it must not present the reference model as the connected device.

Home, the Vetro dashboard and the companion pair the setting's revision with the context observed for that read. They require verified readback for the submitted value and matching context. Legacy TV settings remain available for read-only observations.

For installation and other optional components see [INSTALL.md](INSTALL.md), [FEATURES.md](FEATURES.md) and [AI-INSTALLER.md](AI-INSTALLER.md).
