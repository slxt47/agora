#!/usr/bin/env python3
"""Favicons und App-Icons aus einem SVG der slxt-Icon-Familie rendern (02.12.2026).

Quelle der Familie: ~/startseite/web/icons/marken/slxt-*.svg (Nachtquadrat, Komet, Farbpunkt).
Gerendert wird mit Chromium (Playwright) im Docker-Image startseite-vorschau:local – auf dem Host braucht es nur
Python + Docker. Ergebnis ist reproduzierbar: gleiche Quelle + gleiches Image = gleiche Pixel.
Läuft das Skript schon in einem Playwright-Image (Projekt-Kopie scripts/favicons.py), rendert es direkt ohne Docker.

Aufruf:
    python3 ~/bin/marken/favicons.py QUELLE.svg ZIEL=ART [ZIEL=ART ...]

ART:
    svg              Quelle unverändert kopieren (z. B. favicon.svg, icon.svg)
    ico              favicon.ico mit 16, 32 und 48 px (PNG-Einträge, Ecken rund wie das SVG)
    <px>             PNG, Ecken rund und durchsichtig (Browser-Tab, Manifest „any“)
    <px>:voll        PNG ohne runde Ecken, randvoll (apple-touch-icon: iOS rundet selbst, Durchsichtiges würde schwarz)
    <px>:maskable    PNG randvoll, Inhalt auf 75 % verkleinert (Android-Safe-Zone = Kreis mit 40 % Radius)

Beispiel:
    python3 ~/bin/marken/favicons.py ~/startseite/web/icons/marken/slxt-agenten.svg \\
        web/static/logo.svg=svg web/static/favicon.ico=ico web/static/logo-180.png=180:voll \\
        web/static/icon-192.png=192 web/static/icon-512.png=512 web/static/icon-maskable-512.png=512:maskable
"""
import base64
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

IMAGE = os.environ.get("FAVICONS_IMAGE", "startseite-vorschau:local")
MASKABLE_SKALA = 0.75   # Farbpunkt (51.5|52.5, r 5) liegt dann bei 25 px vom Mittelpunkt – Safe Zone ist 25,6 px
BG_RECT = re.compile(r'<rect\b(?=[^>]*\bwidth="64")(?=[^>]*\bheight="64")[^>]*?/?>')


def variante(svg: str, art: str) -> str:
    """SVG für 'rund' (unverändert), 'voll' (Hintergrund ohne rx) oder 'maskable' (voll + Inhalt verkleinert)."""
    if art == "rund":
        return svg
    m = BG_RECT.search(svg)
    if not m:
        raise SystemExit("Hintergrund-Rechteck (64×64) nicht gefunden – ist das ein Icon der slxt-Familie?")
    rect = re.sub(r'\s+rx="[^"]*"', "", m.group(0))
    rest = svg[m.end():]
    if art == "maskable":
        ende = rest.rfind("</svg>")
        k = MASKABLE_SKALA
        rest = f'<g transform="translate(32 32) scale({k}) translate(-32 -32)">' + rest[:ende] + "</g>" + rest[ende:]
    return svg[:m.start()] + rect + rest


def ico(pngs: list[tuple[int, bytes]]) -> bytes:
    """ICO-Datei mit PNG-Einträgen (seit Windows Vista und in allen Browsern lesbar)."""
    kopf = bytearray(b"\0\0\1\0" + len(pngs).to_bytes(2, "little"))
    daten = bytearray()
    versatz = 6 + 16 * len(pngs)
    for groesse, png in pngs:
        g = 0 if groesse >= 256 else groesse
        kopf += bytes([g, g, 0, 0]) + (1).to_bytes(2, "little") + (32).to_bytes(2, "little")
        kopf += len(png).to_bytes(4, "little") + (versatz + len(daten)).to_bytes(4, "little")
        daten += png
    return bytes(kopf + daten)


def rendern(svg: str, teile: list) -> list[bytes]:
    """Rendert alle Teile (art, px) mit Chromium (Playwright muss importierbar sein)."""
    from playwright.sync_api import sync_playwright
    aus = []
    with sync_playwright() as p:
        browser = p.chromium.launch()
        seite = browser.new_page(device_scale_factor=1)

        def png(art: str, px: int) -> bytes:
            daten = base64.b64encode(variante(svg, art).encode()).decode()
            seite.set_viewport_size({"width": px, "height": px})
            seite.set_content(f'<html><body style="margin:0;background:transparent"><img id="i" width="{px}" height="{px}"'
                              f' style="display:block" src="data:image/svg+xml;base64,{daten}"></body></html>')
            seite.wait_for_function("document.getElementById('i').complete")
            return seite.screenshot(omit_background=True, clip={"x": 0, "y": 0, "width": px, "height": px})

        for art, px in teile:
            aus.append(ico([(g, png("rund", g)) for g in (16, 32, 48)]) if art == "ico" else png(art, px))
        browser.close()
    return aus


def innen(auftrag_datei: str) -> None:
    """Läuft im Container: rendert alle Aufträge."""
    auftrag = json.loads(Path(auftrag_datei).read_text())
    for i, daten in enumerate(rendern(Path(auftrag["quelle"]).read_text(), auftrag["teile"])):
        (Path(auftrag["aus"]) / f"{i}.bin").write_bytes(daten)


def playwright_da() -> bool:
    try:
        import playwright.sync_api  # noqa: F401
        return True
    except ImportError:
        return False


def main(argv: list[str]) -> None:
    if len(argv) >= 2 and argv[0] == "--innen":
        return innen(argv[1])
    if len(argv) < 2 or argv[0] in ("-h", "--help"):
        print(__doc__)
        raise SystemExit(0 if argv[:1] in (["-h"], ["--help"]) else 2)
    quelle = Path(argv[0]).expanduser().resolve()
    if not quelle.is_file():
        raise SystemExit(f"Quelle fehlt: {quelle}")
    ziele, teile = [], []
    for a in argv[1:]:
        ziel, _, art = a.rpartition("=")
        if not ziel:
            raise SystemExit(f"Ziel fehlt: {a} (Form ZIEL=ART)")
        ziel = Path(ziel).expanduser().resolve()
        if art == "svg":
            ziele.append((ziel, None))
            continue
        if art == "ico":
            teile.append(("ico", 0))
        else:
            m = re.fullmatch(r"(\d{2,4})(?::(voll|maskable|rund))?", art)
            if not m:
                raise SystemExit(f"Unbekannte Art: {art}")
            teile.append((m.group(2) or "rund", int(m.group(1))))
        ziele.append((ziel, len(teile) - 1))
    if teile and playwright_da():   # schon in einem Playwright-Image (z. B. Projekt-Skript) → direkt rendern
        bilder = rendern(quelle.read_text(), teile)
        for ziel, nr in ziele:
            ziel.parent.mkdir(parents=True, exist_ok=True)
            if nr is None:
                if ziel != quelle:
                    shutil.copyfile(quelle, ziel)
            else:
                ziel.write_bytes(bilder[nr])
            print(f"✓ {ziel}")
        return
    with tempfile.TemporaryDirectory(prefix="favicons-") as tmp:
        tmp = Path(tmp)
        if teile:
            shutil.copy(quelle, tmp / "quelle.svg")
            shutil.copy(Path(__file__).resolve(), tmp / "favicons.py")
            (tmp / "aus").mkdir()
            (tmp / "auftrag.json").write_text(json.dumps({"quelle": "/arbeit/quelle.svg", "aus": "/arbeit/aus", "teile": teile}))
            os.chmod(tmp, 0o755)
            os.chmod(tmp / "aus", 0o777)
            subprocess.run(["docker", "run", "--rm", "--network", "none", "--user", f"{os.getuid()}:{os.getgid()}",
                            "-e", "HOME=/tmp", "-v", f"{tmp}:/arbeit", IMAGE,
                            "python3", "/arbeit/favicons.py", "--innen", "/arbeit/auftrag.json"], check=True)
        for ziel, nr in ziele:
            ziel.parent.mkdir(parents=True, exist_ok=True)
            if nr is None:
                if ziel != quelle:
                    shutil.copyfile(quelle, ziel)
            else:
                shutil.copyfile(tmp / "aus" / f"{nr}.bin", ziel)
            print(f"✓ {ziel}")


if __name__ == "__main__":
    main(sys.argv[1:])
