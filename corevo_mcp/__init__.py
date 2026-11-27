"""Corevo MCP bridge. The server remains the authority for every operation."""

VETRO_KEYS = {
    "up": "Up", "down": "Down", "left": "Left", "right": "Right", "ok": "Return",
    "back": "XF86Back", "vol-up": "XF86AudioRaiseVolume", "vol-down": "XF86AudioLowerVolume",
    "mute": "XF86AudioMute", "play": "XF86AudioPlay", "pause": "XF86AudioPause",
    "stop": "XF86AudioStop", "next": "XF86AudioNext", "previous": "XF86AudioPrev",
    "rewind": "XF86AudioRewind", "fast-forward": "XF86AudioForward",
    "menu": "XF86Menu", "info": "XF86Info", "exit": "XF86Exit",
    "channel-list": "XF86ChannelList", "guide": "XF86ChannelGuide",
    "source-tv": "XF86DiscretSourceTV", "source-hdmi1": "XF86DiscretHDMI1",
    "source-hdmi2": "XF86DiscretHDMI2", "source-hdmi3": "XF86DiscretHDMI3",
    "source-hdmi4": "XF86DiscretHDMI4", "power-off": "XF86PowerOff",
    **{str(digit): str(digit) for digit in range(10)},
}

VETRO_SETTINGS = {
    "backlight": (0, 50), "contrast": (0, 50), "sharpness": (0, 20), "color": (0, 50),
    "localDimming": (1, 2), "filmmakerAuto": (0, 1), "blurReduction": (0, 10),
    "judderReduction": (0, 10), "ledClearMotion": (0, 2), "hdmiBlackLevel": (0, 2),
}
