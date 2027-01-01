# Photo Words

A free Photoshop panel that puts designed words on a photo. It has 36 designs. You see each one on your own photo, type your words, adjust any part, and place it.

- The words become real Photoshop layers in one group above the photo. The photo's own layer is not changed, scaled or recolored.
- Straight text stays editable text. Words that are bent along a curve become vector shapes. To change those, type in the panel and press Update.
- Effects that change how the photo looks (grain, darker edges, black and white) are off until you turn them on, and sit on their own layers.
- Designs with paper around the photo make the canvas larger. They do not shrink the photo.
- Designs with paper over the photo (30 to 36) cover part of it with a paper layer. Photoshop finds the person or the sky, and the person stands in front of the paper. Windows and words can be holes that show the photo. Hide the "Paper" group and the whole photo is there.
- Save a full-size TIFF, PNG or JPEG copy in the document's own color profile. TIFF and PNG lose nothing. A JPEG is compressed again when it is saved.

Needs Photoshop 2025 (26.0) or later.

## Languages

The designs are made for English. They also take Hebrew, Japanese and Portuguese: every design font has a Hebrew and a Japanese partner that fits it, Japanese lines break between phrases, and Portuguese accents are in the fonts. Fonts for all four are in the fonts zip.

## Use

Choose a design, tap a word on the picture and type. Drag words to move them. With nothing selected, the panel shows color harmonies built from the photo (monochromatic, analogous, complementary, split complementary, triadic, square), the design's own color sets, a color wheel, "Big words behind the person" (uses Photoshop's Select Subject and one mask, so the photo layer isn't changed) and the other looks.

## Install

1. Install the fonts in `photo-words-fonts.zip`.
2. Double-click `photo-words.ccx`. Creative Cloud warns that the plugin is not from its marketplace; choose Install.
3. Restart Photoshop, open a photo, and choose Plugins > Photo Words.
4. To update, first remove the old version in Creative Cloud (this clears the panel's saved settings), then install the new one. Photoshop loads only one copy, and an old one blocks the new one.

A RAW file opens through Camera Raw first. From Lightroom, use Edit in Photoshop.

## How it is made

| Folder | What is in it |
| --- | --- |
| `designs/` | One file per design. Every font, size, position, spacing, color and layer is a value you can change. |
| `core/` | Reads a design and gives the place of every element. Draws the preview. |
| `plugin/` | The Photoshop side (`place.js`) and the panel. |
| `fonts/` | Free fonts with their licenses, prepared by `tools/fonts.py`. |
| `tools/` | `build.py` makes the installer in `dist/`. `panel-test.js` tests the panel in Chrome. |

In a design file, 1000 units are the width of the picture and `H` is its height. A position can be a sum such as `"big.y + big.h*0.3"`, which follows another part.

Fonts of your own go in `private/fonts` as `<id>.ttf`. Run `python3 tools/fonts.py private`, then `python3 tools/build.py private`. That folder is ignored by git.

MIT license for the code. The fonts keep their own licenses, listed in `fonts/LICENSES.md`.
