# Optional area view: fictional by default

The included model is **Exempelbyn**, a new, entirely invented layout. Its buildings, roads, park and three example stops are not a map of any real address. It contains no geographic coordinates, source map snapshot, home footprint or GPS registration. The default focus point is in the fictional example park, not a residence.

The same lightweight Canvas renderer supports 2D overhead, 3D, rotation, zoom and full screen. These are presentation choices, not claims of geographic accuracy. No live bus feed belongs to this mock. An unconfigured data source must remain unconfigured; sample geometry must never appear as a live result after a network error.

## Rebuild the default example

From the repository root:

~~~sh
python3 tools/regenerate_map.py
~~~

On Windows use **py -3** instead of **python3**. This reads the tracked **map-source/model-base.json** and writes the generated Home model. It performs no download, geocoding or API call. Repeating it produces the same UTF8/LF bytes.

Choose **areaMode: "mock"** to show the example, or **"off"** to omit the area view. See [the installation guide](../docs/INSTALL.md) for the rest of the local settings.

## Bring your own map, optionally

1. Start with the fictional example and ordinary Home installation first.
2. Copy model-base.json to **map-source/own-map.local.json**. Keep this local file and generated personal packages out of Git and public releases.
3. Set mode to **"custom"** and home.source to **"local-custom"**. Give it your own short id, title and areaName.
4. Replace the model-unit geometry with your own data. **home** is the renderer's historical name for a focus point; use a public square or any other focus if you do not want a home marker. buildingId may remain null.
5. Preserve source licenses and include an accurate attribution.text; optional attribution.href must be a public HTTPS source link without credentials. Only import data you are authorized to use.
6. Validate and generate your map:

~~~sh
python3 tools/regenerate_map.py --config map-source/own-map.local.json
~~~

7. Select **areaMode: "custom"** in your ignored Home configuration and run the normal Home build. The local generator does not change TV installation, signing or input routing.
8. Check every orientation, 2D/3D, labels, full screen and exit on your own installation. Inspect source attribution and verify the generated package contains only your intended data.

Running the generator again **without --config** restores the fictional model. Changing weather coordinates alone does not create a geographic map.

There is no automatic map/geocoder/OSM downloader in this release. Converting a licensed geographic export to this drawing model and calibrating GPS are separate advanced steps. Keep any such source export private. A GPS adapter needs your own explicit provider configuration, map dimensions and non-collinear geographic-to-model anchors; do not put live positions on the fictional default map. See the [feature requirements](../docs/FEATURES.md).

## Version 1 JSON model contract

Required top-level data:

~~~json
{
  "version": 1,
  "mode": "custom",
  "id": "my-area",
  "title": "My area",
  "areaName": "My chosen place",
  "bounds": {"width": 1600, "height": 1100, "unit": "model-units"},
  "home": {
    "buildingId": null,
    "x": 800,
    "y": 550,
    "label": "My focus",
    "source": "local-custom"
  },
  "buildings": [{
    "id": "building-1",
    "polygon": [[100,100],[200,100],[200,200],[100,200]],
    "height": 25,
    "roof": "flat",
    "source": {"kind": "local-custom"}
  }],
  "route": {
    "id": "route-1",
    "label": "My route geometry",
    "path": [[50,50],[1500,50]],
    "live": false
  },
  "attribution": {"text": "Describe your authorized source", "href": ""}
}
~~~

Optional lists reuse the fields visible in model-base.json:

- roads, paths, pedestrianPaths: model-unit paths and widths.
- greens: polygon, optional color/type.
- trees: x/y and radius.
- stops: id, label and x/y. These are drawing points; actual departures need separate provider stop IDs.
- landmarks: id, label and x/y; an ID may refer to a building.
- furniture, crossings: bounded illustrative objects.
- trafficRoutes: up to eight optional illustrative car routes with lane and speed. Simulated buses remain disabled.

The parser accepts JSON data only, rejects duplicate keys and unexpected fields, checks finite coordinates inside the model bounds and refuses symlink input/output. Dimensions must be 100–10000; building heights 0–300. Individual paths/polygons have at most 128 points. The input limit is 2 MiB; list limits are 500 buildings, 32 roads, 128 each of paths/pedestrian paths/greens, 1000 trees, 32 stops, 32 landmarks, 256 furniture objects, 64 crossings and 8 traffic routes. Smaller models usually render faster on TV.

The bounds are drawing units, not latitude/longitude. The generator does not evaluate JavaScript or trust executable map expressions. Invalid input leaves the current generated model untouched.

## Licensing

The fictional example is original project illustration, included under Home's existing license. No third-party geographic database is included here. If you supply a different map, its source-specific obligations still apply; Home's license does not replace them.
