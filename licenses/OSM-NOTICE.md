# Optional OpenStreetMap data imports

No OpenStreetMap snapshot, real-area geometry or geographic registration is bundled in this release. The default model in [map-source/](../map-source/) is a wholly fictional project illustration under Home's license.

This notice and the [Open Database License 1.0](ODbL-1.0.txt) text are retained as reference for optional user-supplied imports. They do not identify the fictional model as an OSM-derived database.

If you import OpenStreetMap data, the imported source and any derived database remain subject to the applicable ODbL terms:

- Credit **© OpenStreetMap contributors** with access to https://www.openstreetmap.org/copyright.
- Preserve the data license and appropriate attribution in the resulting map/package.
- Provide the applicable database/source/alteration access required by ODbL when distributing data or produced works.

License: https://opendatacommons.org/licenses/odbl/1-0/

The Home program's noncommercial license does not relicense an imported ODbL database or restrict its separate grants. Renderer code and independently invented illustration are distinct from such imported data.

[tools/regenerate_map.py](../tools/regenerate_map.py) validates local models and rebuilds the fictional default offline. It does not fetch OSM, license a user's chosen input or turn private household data into public data automatically. No proprietary map tiles or satellite images are granted by this notice.
