"""Exterior sRGB colours shared by the STEP and Blender study exports."""

VIOLET = "683ab1"
IVORY = "eee9e2"
BUTTONS = {"white": "faf9f6", "yellow": "ffce36"}


def button_options(choice):
    return tuple(BUTTONS) if choice == "both" else (choice,)
