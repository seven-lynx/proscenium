#!/usr/bin/env python3
"""Subset the two Interval faces and write the asset manifest.

Both faces are SIL OFL 1.1 with no reserved name. A subset is a Modified Version under the OFL,
so each file is renamed to a family id this repository owns ("Archivo Interval",
"RobotoMono Interval") and the full licence text sits beside it. The manifest row is written by
this script from the file it just wrote: hash, bytes, source, tool version, modification record,
so no row can describe a file that is not on disk.

    python showcase/interval/tools/build-fonts.py

The source TTFs are the Google Fonts variable originals; the script downloads them to a temp
directory if they are not already there.
"""

from __future__ import annotations

import hashlib
import json
import os
import pathlib
import re
import sys
import tempfile
import urllib.request

from fontTools import subset, version as fonttools_version
from fontTools.ttLib import TTFont

ROOT = pathlib.Path(__file__).resolve().parents[3]
SITE = ROOT / "showcase" / "interval"
ASSETS = SITE / "assets"
DATA = SITE / "content" / "readings.json"

FACES = [
    {
        "id": "face-archivo-var",
        "sourceUrl": "https://github.com/google/fonts/tree/main/ofl/archivo",
        "sourceFile": "Archivo[wdth,wght].ttf",
        "download": "https://raw.githubusercontent.com/google/fonts/main/ofl/archivo/Archivo%5Bwdth%2Cwght%5D.ttf",
        "out": "archivo-var-subset.woff2",
        "family": "Archivo Interval",
        "author": "The Archivo Project Authors",
        "title": "Archivo, variable, wdth 62 to 125, wght 100 to 900",
        "licenseText": "archivo.LICENSE.txt",
        "attribution": "Archivo, Copyright 2020 The Archivo Project Authors, SIL Open Font License 1.1.",
        "placement": "every station and the log",
        "modifications": "subset to the Latin set and figures used by the copy; the wdth and wght axes are kept; family id renamed Archivo Interval",
    },
    {
        "id": "face-robotomono-var",
        "sourceUrl": "https://github.com/google/fonts/tree/main/ofl/robotomono",
        "sourceFile": "RobotoMono[wght].ttf",
        "download": "https://raw.githubusercontent.com/google/fonts/main/ofl/robotomono/RobotoMono%5Bwght%5D.ttf",
        "out": "robotomono-var-subset.woff2",
        "family": "RobotoMono Interval",
        "author": "The Roboto Mono Project Authors",
        "title": "Roboto Mono, variable, wght 100 to 700",
        "licenseText": "robotomono.LICENSE.txt",
        "attribution": "Roboto Mono, Copyright 2015 The Roboto Mono Project Authors, SIL Open Font License 1.1.",
        "placement": "every frequency, hour and reading",
        "modifications": "subset to digits, units and the label set; the wght axis is kept; family id renamed RobotoMono Interval",
    },
]

PUNCTUATION = " !\"#$%&'()*+,-./:;<=>?@[\\]^_`{|}~" + "0123456789" + "ABCDEFGHIJKLMNOPQRSTUVWXYZ" + "abcdefghijklmnopqrstuvwxyz"


def copy_characters() -> str:
    data = json.loads(DATA.read_text(encoding="utf-8"))
    seen: set[str] = set(PUNCTUATION)

    def walk(value):
        if isinstance(value, str):
            seen.update(value)
        elif isinstance(value, list):
            for item in value:
                walk(item)
        elif isinstance(value, dict):
            for item in value.values():
                walk(item)

    walk(data)
    return "".join(sorted(seen))


def fetch(url: str) -> pathlib.Path:
    target = pathlib.Path(tempfile.gettempdir()) / pathlib.Path(url).name.split("%5B")[0]
    suffix = "_var.ttf"
    target = pathlib.Path(tempfile.gettempdir()) / (pathlib.Path(url).stem.replace("%5B", "-").replace("%2C", "-") + suffix)
    if not target.exists():
        print(f"  fetching {url}")
        urllib.request.urlretrieve(url, target)
    return target


def rename(font: TTFont, old: str, new: str) -> None:
    """A subset is a Modified Version and may not carry the original family name. Set the
    family and subfamily explicitly rather than rewriting whatever the variable source called
    its default instance, so a CSS family name matches on every platform."""
    values = {
        1: new,
        2: "Regular",
        3: f"{new};subset;2026",
        4: f"{new} Regular",
        6: f"{new.replace(' ', '')}-Regular",
        16: new,
        17: "Regular",
    }
    for record in font["name"].names:
        if record.nameID in values:
            record.string = values[record.nameID].encode(record.getEncoding())
        elif record.nameID in (21, 22, 25):
            value = record.toUnicode().replace(old, new)
            value = re.sub(r"\[[^\]]*\]", "", value)
            value = re.sub(r"\s+", " ", value).strip()
            record.string = value.encode(record.getEncoding())


def build(face: dict, text: str) -> dict:
    source = fetch(face["download"])
    options = subset.Options()
    options.flavor = "woff2"
    options.layout_features = ["kern", "liga", "calt", "ccmp", "tnum", "zero"]
    options.name_IDs = ["*"]
    options.name_legacy = True
    options.name_languages = ["*"]
    options.notdef_outline = True
    options.recommended_glyphs = True
    options.drop_tables += ["DSIG"]
    font = subset.load_font(str(source), options)
    subsetter = subset.Subsetter(options=options)
    subsetter.populate(text=text)
    subsetter.subset(font)
    rename(font, "Archivo" if face["id"].startswith("face-archivo") else "RobotoMono", face["family"])
    font.flavor = "woff2"
    out = ASSETS / face["out"]
    font.save(str(out))
    font.close()

    blob = out.read_bytes()
    return {
        "id": face["id"],
        "path": f"showcase/interval/assets/{face['out']}",
        "sha256": hashlib.sha256(blob).hexdigest(),
        "bytes": len(blob),
        "type": "font/woff2",
        "family": face["family"],
        "sourceUrl": face["sourceUrl"],
        "author": face["author"],
        "title": face["title"],
        "licenseId": "OFL-1.1",
        "licenseVersion": "1.1",
        "licenseUrl": "https://openfontlicense.org/open-font-license-official-text/",
        "licenseTextPath": f"showcase/interval/assets/{face['licenseText']}",
        "retrieved": "2026-12-25",
        "modifications": face["modifications"],
        "tool": f"fontTools {fonttools_version} pyftsubset, woff2 flavor, python {sys.version.split()[0]}",
        "attributionText": face["attribution"],
        "placement": face["placement"],
        "review": "reports/2026-12-25-interval-v2-art-direction.md section 9",
    }


def main() -> int:
    ASSETS.mkdir(parents=True, exist_ok=True)
    text = copy_characters()
    print(f"build-fonts  {len(text)} characters from the data file")
    rows = []
    for face in FACES:
        row = build(face, text)
        rows.append(row)
        print(f"  {row['path']}  {row['bytes']} B  {row['sha256'][:16]}")
    manifest = {
        "site": "interval",
        "note": "One row per asset. Every figure and every reading is drawn or computed from code; these two files are the only binary payload and there is no recorded audio, image or icon.",
        "assets": rows,
    }
    (SITE / "assets" / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    print(f"  manifest written with {len(rows)} rows")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
