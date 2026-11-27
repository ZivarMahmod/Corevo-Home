/* Fictional example map; no real address or geographic registration. */
(function(root,factory){ var data=factory(); if(typeof module==="object"&&module.exports)module.exports=data; if(root)root.CorevoAreaData=data; }(typeof window!=="undefined"?window:null,function(){ "use strict"; return {
  "version": 1,
  "mode": "mock",
  "id": "example-village",
  "title": "Ett exempel att prova.",
  "areaName": "Exempelbyn · fiktiv miljö",
  "bounds": {
    "width": 1600,
    "height": 1100,
    "unit": "model-units"
  },
  "home": {
    "buildingId": null,
    "x": 800,
    "y": 550,
    "label": "Exempelparken",
    "source": "fictional-example"
  },
  "buildings": [
    {
      "id": "example-building-1",
      "name": "Exempelhus 1",
      "polygon": [
        [
          310,
          60
        ],
        [
          440,
          60
        ],
        [
          440,
          155
        ],
        [
          310,
          155
        ]
      ],
      "height": 25,
      "roof": "pitched",
      "color": "#c6b595",
      "roofColor": "#a48978",
      "construction": false,
      "source": {
        "kind": "fictional"
      }
    },
    {
      "id": "example-building-2",
      "name": "Exempelhus 2",
      "polygon": [
        [
          530,
          65
        ],
        [
          680,
          65
        ],
        [
          680,
          155
        ],
        [
          530,
          155
        ]
      ],
      "height": 35,
      "roof": "flat",
      "color": "#a9baa7",
      "roofColor": "#a48978",
      "construction": false,
      "source": {
        "kind": "fictional"
      }
    },
    {
      "id": "example-building-3",
      "name": "Exempelhus 3",
      "polygon": [
        [
          920,
          55
        ],
        [
          1065,
          55
        ],
        [
          1065,
          155
        ],
        [
          920,
          155
        ]
      ],
      "height": 40,
      "roof": "flat",
      "color": "#c0ab9c",
      "roofColor": "#a48978",
      "construction": false,
      "source": {
        "kind": "fictional"
      }
    },
    {
      "id": "example-building-4",
      "name": "Exempelhus 4",
      "polygon": [
        [
          1150,
          60
        ],
        [
          1280,
          60
        ],
        [
          1280,
          150
        ],
        [
          1150,
          150
        ]
      ],
      "height": 28,
      "roof": "pitched",
      "color": "#b4c1bb",
      "roofColor": "#a48978",
      "construction": false,
      "source": {
        "kind": "fictional"
      }
    },
    {
      "id": "example-building-5",
      "name": "Exempelhus 5",
      "polygon": [
        [
          305,
          955
        ],
        [
          435,
          955
        ],
        [
          435,
          1050
        ],
        [
          305,
          1050
        ]
      ],
      "height": 22,
      "roof": "flat",
      "color": "#c6b595",
      "roofColor": "#a48978",
      "construction": false,
      "source": {
        "kind": "fictional"
      }
    },
    {
      "id": "example-building-6",
      "name": "Exempelhus 6",
      "polygon": [
        [
          540,
          950
        ],
        [
          685,
          950
        ],
        [
          685,
          1050
        ],
        [
          540,
          1050
        ]
      ],
      "height": 35,
      "roof": "flat",
      "color": "#a9baa7",
      "roofColor": "#a48978",
      "construction": false,
      "source": {
        "kind": "fictional"
      }
    },
    {
      "id": "example-building-7",
      "name": "Exempelhus 7",
      "polygon": [
        [
          920,
          950
        ],
        [
          1065,
          950
        ],
        [
          1065,
          1050
        ],
        [
          920,
          1050
        ]
      ],
      "height": 32,
      "roof": "pitched",
      "color": "#c0ab9c",
      "roofColor": "#a48978",
      "construction": false,
      "source": {
        "kind": "fictional"
      }
    },
    {
      "id": "example-building-8",
      "name": "Exempelhus 8",
      "polygon": [
        [
          1150,
          955
        ],
        [
          1280,
          955
        ],
        [
          1280,
          1045
        ],
        [
          1150,
          1045
        ]
      ],
      "height": 24,
      "roof": "flat",
      "color": "#b4c1bb",
      "roofColor": "#a48978",
      "construction": false,
      "source": {
        "kind": "fictional"
      }
    },
    {
      "id": "example-building-9",
      "name": "Exempelhus 9",
      "polygon": [
        [
          35,
          280
        ],
        [
          135,
          280
        ],
        [
          135,
          410
        ],
        [
          35,
          410
        ]
      ],
      "height": 23,
      "roof": "flat",
      "color": "#c6b595",
      "roofColor": "#a48978",
      "construction": false,
      "source": {
        "kind": "fictional"
      }
    },
    {
      "id": "example-building-10",
      "name": "Exempelhus 10",
      "polygon": [
        [
          40,
          650
        ],
        [
          140,
          650
        ],
        [
          140,
          780
        ],
        [
          40,
          780
        ]
      ],
      "height": 35,
      "roof": "pitched",
      "color": "#a9baa7",
      "roofColor": "#a48978",
      "construction": false,
      "source": {
        "kind": "fictional"
      }
    },
    {
      "id": "example-building-11",
      "name": "Exempelhus 11",
      "polygon": [
        [
          1460,
          290
        ],
        [
          1560,
          290
        ],
        [
          1560,
          420
        ],
        [
          1460,
          420
        ]
      ],
      "height": 29,
      "roof": "flat",
      "color": "#c0ab9c",
      "roofColor": "#a48978",
      "construction": false,
      "source": {
        "kind": "fictional"
      }
    },
    {
      "id": "example-building-12",
      "name": "Exempelhus 12",
      "polygon": [
        [
          1465,
          650
        ],
        [
          1560,
          650
        ],
        [
          1560,
          780
        ],
        [
          1465,
          780
        ]
      ],
      "height": 25,
      "roof": "flat",
      "color": "#b4c1bb",
      "roofColor": "#a48978",
      "construction": false,
      "source": {
        "kind": "fictional"
      }
    },
    {
      "id": "example-building-13",
      "name": "Exempelhus 13",
      "polygon": [
        [
          320,
          310
        ],
        [
          420,
          310
        ],
        [
          420,
          400
        ],
        [
          320,
          400
        ]
      ],
      "height": 20,
      "roof": "pitched",
      "color": "#c6b595",
      "roofColor": "#a48978",
      "construction": false,
      "source": {
        "kind": "fictional"
      }
    },
    {
      "id": "example-building-14",
      "name": "Exempelhus 14",
      "polygon": [
        [
          1180,
          310
        ],
        [
          1280,
          310
        ],
        [
          1280,
          400
        ],
        [
          1180,
          400
        ]
      ],
      "height": 20,
      "roof": "flat",
      "color": "#a9baa7",
      "roofColor": "#a48978",
      "construction": false,
      "source": {
        "kind": "fictional"
      }
    },
    {
      "id": "example-building-15",
      "name": "Exempelhus 15",
      "polygon": [
        [
          320,
          700
        ],
        [
          420,
          700
        ],
        [
          420,
          790
        ],
        [
          320,
          790
        ]
      ],
      "height": 22,
      "roof": "flat",
      "color": "#c0ab9c",
      "roofColor": "#a48978",
      "construction": false,
      "source": {
        "kind": "fictional"
      }
    },
    {
      "id": "example-building-16",
      "name": "Exempelhus 16",
      "polygon": [
        [
          1180,
          700
        ],
        [
          1280,
          700
        ],
        [
          1280,
          790
        ],
        [
          1180,
          790
        ]
      ],
      "height": 20,
      "roof": "pitched",
      "color": "#b4c1bb",
      "roofColor": "#a48978",
      "construction": false,
      "source": {
        "kind": "fictional"
      }
    }
  ],
  "roads": [
    {
      "id": "road-loop",
      "name": "Exempelvägen",
      "path": [
        [
          200,
          200
        ],
        [
          1400,
          200
        ],
        [
          1400,
          900
        ],
        [
          200,
          900
        ],
        [
          200,
          200
        ]
      ],
      "width": 42,
      "source": {
        "kind": "fictional"
      }
    },
    {
      "id": "road-access",
      "name": "Torgvägen",
      "path": [
        [
          0,
          550
        ],
        [
          200,
          550
        ]
      ],
      "width": 36,
      "source": {
        "kind": "fictional"
      }
    }
  ],
  "paths": [
    {
      "id": "park-east-west",
      "path": [
        [
          270,
          550
        ],
        [
          1330,
          550
        ]
      ],
      "width": 13
    },
    {
      "id": "park-north-south",
      "path": [
        [
          800,
          270
        ],
        [
          800,
          830
        ]
      ],
      "width": 13
    },
    {
      "id": "park-ring",
      "path": [
        [
          550,
          370
        ],
        [
          1050,
          370
        ],
        [
          1130,
          550
        ],
        [
          1050,
          730
        ],
        [
          550,
          730
        ],
        [
          470,
          550
        ],
        [
          550,
          370
        ]
      ],
      "width": 10
    }
  ],
  "greens": [
    {
      "id": "example-park",
      "polygon": [
        [
          450,
          310
        ],
        [
          1150,
          310
        ],
        [
          1260,
          550
        ],
        [
          1150,
          790
        ],
        [
          450,
          790
        ],
        [
          340,
          550
        ]
      ],
      "color": "#92a17b",
      "type": "park",
      "source": {
        "kind": "fictional"
      }
    }
  ],
  "trees": [
    {
      "x": 480,
      "y": 320,
      "r": 12,
      "source": {
        "kind": "fictional"
      }
    },
    {
      "x": 480,
      "y": 780,
      "r": 12,
      "source": {
        "kind": "fictional"
      }
    },
    {
      "x": 547,
      "y": 320,
      "r": 14,
      "source": {
        "kind": "fictional"
      }
    },
    {
      "x": 547,
      "y": 780,
      "r": 14,
      "source": {
        "kind": "fictional"
      }
    },
    {
      "x": 614,
      "y": 320,
      "r": 16,
      "source": {
        "kind": "fictional"
      }
    },
    {
      "x": 614,
      "y": 780,
      "r": 16,
      "source": {
        "kind": "fictional"
      }
    },
    {
      "x": 681,
      "y": 320,
      "r": 12,
      "source": {
        "kind": "fictional"
      }
    },
    {
      "x": 681,
      "y": 780,
      "r": 12,
      "source": {
        "kind": "fictional"
      }
    },
    {
      "x": 748,
      "y": 320,
      "r": 14,
      "source": {
        "kind": "fictional"
      }
    },
    {
      "x": 748,
      "y": 780,
      "r": 14,
      "source": {
        "kind": "fictional"
      }
    },
    {
      "x": 815,
      "y": 320,
      "r": 16,
      "source": {
        "kind": "fictional"
      }
    },
    {
      "x": 815,
      "y": 780,
      "r": 16,
      "source": {
        "kind": "fictional"
      }
    },
    {
      "x": 882,
      "y": 320,
      "r": 12,
      "source": {
        "kind": "fictional"
      }
    },
    {
      "x": 882,
      "y": 780,
      "r": 12,
      "source": {
        "kind": "fictional"
      }
    },
    {
      "x": 949,
      "y": 320,
      "r": 14,
      "source": {
        "kind": "fictional"
      }
    },
    {
      "x": 949,
      "y": 780,
      "r": 14,
      "source": {
        "kind": "fictional"
      }
    },
    {
      "x": 1016,
      "y": 320,
      "r": 16,
      "source": {
        "kind": "fictional"
      }
    },
    {
      "x": 1016,
      "y": 780,
      "r": 16,
      "source": {
        "kind": "fictional"
      }
    },
    {
      "x": 1083,
      "y": 320,
      "r": 12,
      "source": {
        "kind": "fictional"
      }
    },
    {
      "x": 1083,
      "y": 780,
      "r": 12,
      "source": {
        "kind": "fictional"
      }
    },
    {
      "x": 370,
      "y": 420,
      "r": 14,
      "source": {
        "kind": "fictional"
      }
    },
    {
      "x": 1230,
      "y": 420,
      "r": 14,
      "source": {
        "kind": "fictional"
      }
    },
    {
      "x": 370,
      "y": 485,
      "r": 14,
      "source": {
        "kind": "fictional"
      }
    },
    {
      "x": 1230,
      "y": 485,
      "r": 14,
      "source": {
        "kind": "fictional"
      }
    },
    {
      "x": 370,
      "y": 550,
      "r": 14,
      "source": {
        "kind": "fictional"
      }
    },
    {
      "x": 1230,
      "y": 550,
      "r": 14,
      "source": {
        "kind": "fictional"
      }
    },
    {
      "x": 370,
      "y": 615,
      "r": 14,
      "source": {
        "kind": "fictional"
      }
    },
    {
      "x": 1230,
      "y": 615,
      "r": 14,
      "source": {
        "kind": "fictional"
      }
    },
    {
      "x": 370,
      "y": 680,
      "r": 14,
      "source": {
        "kind": "fictional"
      }
    },
    {
      "x": 1230,
      "y": 680,
      "r": 14,
      "source": {
        "kind": "fictional"
      }
    }
  ],
  "route": {
    "id": "example-route",
    "label": "Fiktiv exempelsträcka · inga livebussar",
    "path": [
      [
        200,
        200
      ],
      [
        1400,
        200
      ],
      [
        1400,
        900
      ],
      [
        200,
        900
      ]
    ],
    "width": 5,
    "source": "fictional",
    "live": false
  },
  "stops": [
    {
      "id": "stop-north",
      "label": "Exempelstationen",
      "x": 800,
      "y": 200,
      "description": "Fiktiv hållplats; ingen tidtabell är ansluten."
    },
    {
      "id": "stop-home",
      "label": "Exempelparken",
      "x": 1400,
      "y": 550,
      "description": "Fiktiv hållplats; ingen tidtabell är ansluten."
    },
    {
      "id": "stop-east",
      "label": "Exempeltorget",
      "x": 800,
      "y": 900,
      "description": "Fiktiv hållplats; ingen tidtabell är ansluten."
    }
  ],
  "landmarks": [
    {
      "id": "example-building-13",
      "label": "Exempelkafé",
      "x": 370,
      "y": 355
    },
    {
      "id": "example-building-14",
      "label": "Exempelbibliotek",
      "x": 1230,
      "y": 355
    }
  ],
  "pedestrianPaths": [
    {
      "id": "walk-park",
      "path": [
        [
          470,
          550
        ],
        [
          550,
          370
        ],
        [
          1050,
          370
        ],
        [
          1130,
          550
        ],
        [
          1050,
          730
        ],
        [
          550,
          730
        ],
        [
          470,
          550
        ]
      ]
    }
  ],
  "precision": {
    "reference": "Entirely invented layout. No real address, map export, GPS registration or residence is included.",
    "vehicles": "The mock map has no live GPS feed. Any configured transport is a separate explicit user choice."
  },
  "provenance": {
    "source": "New project-authored fictional shapes",
    "build": "tools/regenerate_map.py",
    "purpose": "Optional mock for learning and setup; not a geographic model."
  },
  "furniture": [
    {
      "id": "example-bench-0",
      "type": "bench",
      "x": 700,
      "y": 590,
      "width": 7,
      "length": 18,
      "height": 6,
      "angle": 0,
      "illustrative": true,
      "source": {
        "kind": "fictional"
      }
    },
    {
      "id": "example-bench-1",
      "type": "bench",
      "x": 770,
      "y": 590,
      "width": 7,
      "length": 18,
      "height": 6,
      "angle": 0,
      "illustrative": true,
      "source": {
        "kind": "fictional"
      }
    },
    {
      "id": "example-bench-2",
      "type": "bench",
      "x": 840,
      "y": 590,
      "width": 7,
      "length": 18,
      "height": 6,
      "angle": 0,
      "illustrative": true,
      "source": {
        "kind": "fictional"
      }
    },
    {
      "id": "example-bench-3",
      "type": "bench",
      "x": 910,
      "y": 590,
      "width": 7,
      "length": 18,
      "height": 6,
      "angle": 0,
      "illustrative": true,
      "source": {
        "kind": "fictional"
      }
    }
  ],
  "crossings": [
    {
      "id": "crossing-north",
      "x": 800,
      "y": 200,
      "angle": 0,
      "width": 42,
      "illustrative": true
    },
    {
      "id": "crossing-east",
      "x": 1400,
      "y": 550,
      "angle": 90,
      "width": 42,
      "illustrative": true
    }
  ],
  "trafficRoutes": [],
  "attribution": {
    "text": "Fiktiv exempelmiljö · inga verkliga adresser",
    "href": ""
  }
}; }));
