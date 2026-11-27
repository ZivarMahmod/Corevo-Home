# Corevo Home notices and credits

Corevo Home is derived from [Garage Home](https://github.com/zerodevb/garage-home)
by The Garage Devs. The Home launcher, Garage Player and Corevo's Home
improvements use **PolyForm Noncommercial 1.0.0**, in [LICENSE](LICENSE).
This is public, source-available software for noncommercial use. Public source
does not remove the upstream restriction or make Home unrestricted open source.

Required Notice: Copyright (c) 2026 The Garage Devs (https://thegaragedevs.com)

Corevo enhancements: Copyright (c) 2026 Corevo contributors.
Existing permissive grants and third-party components keep their own licenses.
The Home noncommercial restriction does not restrict those independent grants.

| Component | Credit / source | License |
|---|---|---|
| Home and Garage Player | [The Garage Devs](https://github.com/zerodevb/garage-home) | [PolyForm Noncommercial 1.0.0](LICENSE) |
| Independently authored R5/R6 server, web UI, MCP, media and tools | Corevo contributors; exact original scope in LICENSE-R5-MIT.txt | [MIT](licenses/Corevo-R5-MIT.txt) |
| Vetro service and native Dock, including adapted router components | [Andrea Ricci and Vetro contributors](https://github.com/andrearicci93/vetro); native owner based on 42bceac690aed4c3ac42cfd2c85f20054fc8c81b | [MIT](licenses/Vetro-MIT.txt), [upstream notices](Vetro-kallkod/THIRD_PARTY_NOTICES.md) |
| Dock glyphs and derived system icons | [Phosphor Icons](https://phosphoricons.com) | [MIT](licenses/Phosphor-MIT.txt) |
| QR Code Generator, Home and Player | [Kazuhiko Arase](https://github.com/kazuhikoarase/qrcode-generator) | [MIT](licenses/qrcode-generator-MIT.txt) |
| pako 2.1.0, Player gzip/XMLTV helper | [Vitaly Puzrin and Andrei Tuputcyn / nodeca](https://github.com/nodeca/pako); zlib by Jean-loup Gailly and Mark Adler | [MIT](licenses/pako-MIT.txt) and [Zlib](licenses/pako-Zlib.txt) |
| hls.js 1.6.15, optional web player | [video-dev / Dailymotion](https://github.com/video-dev/hls.js), with identified Brightcove contributions | [Apache-2.0](licenses/Apache-2.0.txt), [notice](licenses/hls.js-NOTICE.txt) |
| Outfit font, where packaged | [The Outfit Project Authors](https://github.com/Outfitio/Outfit-Fonts) | [SIL OFL 1.1](licenses/Outfit-OFL-1.1.txt) |
| Solar helpers adapted from SunCalc 1.9.0 | [Vladimir Agafonkin](https://github.com/mourner/suncalc/tree/f6fe07c430af198f7c42788f01989a22a1269b08) | [BSD-2-Clause](licenses/SunCalc-BSD-2-Clause.txt) |
| Fictional example area | Original Corevo illustration; no real geographic database bundled | Home license above; [optional imported data notice](licenses/OSM-NOTICE.md) |

Vetro's own notices retain credits for Apps2Samsung/Glasshouse adaptations and
Phosphor assets. Do not remove those notices or adapted source headers.

The supplied area renderer and fictional example model are project-owned
work under the Home license. No real-area snapshot, address geometry or
geographic registration is bundled. [map-source/](map-source/) and
[tools/regenerate_map.py](tools/regenerate_map.py) supply the fictional source
and validated local custom-model import. Model units are not survey measurements.

User-imported third-party map data retains its own terms. For example,
OSM-derived databases remain under ODbL, with attribution/source requirements;
the Home noncommercial license does not replace that data license. The ODbL
text and conditional notice are retained for optional imports, not as a claim
that the fictional model was derived from OSM.

TizenBrew, TizenTube, Apps2Samsung, Samsung/Tizen SDKs and TV system libraries
are external dependencies. Apps2Samsung is obtained separately and retains
its own GPL-3.0 terms; its product is not bundled or relicensed as Home.
The optional `reisxd/tizen.js` signing tool is also obtained separately for
development and retains GPL-3.0. It is not part of
the Home runtime WGT and is not relicensed here. Other installed build
packages retain their upstream licenses and notices.

No rights to third-party applications, SDK binaries, signing keys,
certificates, accounts or media are granted here. Samsung, Tizen, app names
and other service marks belong to their owners. This independent project
does not imply endorsement or transfer trademark rights. The Corevo name
and mark identify this project.

Keep LICENSE, this notice, licenses/ and applicable component notices with
redistributed source archives and component packages. See
[docs/LICENSES.md](docs/LICENSES.md) for packaging requirements.
