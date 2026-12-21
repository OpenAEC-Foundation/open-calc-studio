"""Valideer GAEB DA XML-bestanden (.x83, .x84, ...) tegen de officiële XSD's (#197).

Gebruik (vanuit de repo-root):

    python scripts/validate-gaeb.py BESTAND [BESTAND ...] --xsd-dir MAP [--max-errors N]

De XSD's staan niet in de repo. Download ze bij GAEB
(https://www.gaeb.de/de/service/downloads/gaeb-datenaustausch/, bestand
"Leistungsverzeichnis" per versie) en pak ze uit in één map; submappen
mogen. Ook te zetten met de omgevingsvariabele GAEB_XSD_DIR.

Het schema wordt gekozen op versie en fase uit het bestand zelf
(GAEBInfo/Version en Award/DP), bv. GAEB_DA_XML_84_3.3_*.xsd.

Afsluitcode: 0 = alle bestanden geldig, 1 = minstens één bestand ongeldig,
2 = fout in de aanroep (bestand/XSD ontbreekt), 3 = lxml niet
geïnstalleerd (pip install lxml).
"""
import argparse
import glob
import os
import re
import sys


def file_info(path):
    """Versie en fase uit de kop van het bestand, zonder het hele bestand te parsen."""
    with open(path, "rb") as f:
        head = f.read(65536).decode("utf-8", errors="replace")
    version = re.search(r"<(?:\w+:)?Version>\s*([\d.]+)\s*<", head)
    phase = re.search(r"<(?:\w+:)?DP>\s*(\w+)\s*<", head)
    return (version.group(1) if version else None, phase.group(1) if phase else None)


def find_xsd(xsd_dir, version, phase):
    pattern = os.path.join(xsd_dir, "**", f"GAEB_DA_XML_{phase}_{version}_*.xsd")
    found = sorted(glob.glob(pattern, recursive=True))
    if not found and version == "3.1":
        # 3.1 heeft één schema voor X81–X83/X85–X87 en een apart X84-schema.
        found = sorted(glob.glob(os.path.join(xsd_dir, "**", f"*{phase}*3.1*.xsd"), recursive=True))
    return found[-1] if found else None


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("files", nargs="+")
    parser.add_argument("--xsd-dir", default=os.environ.get("GAEB_XSD_DIR"))
    parser.add_argument("--max-errors", type=int, default=20)
    args = parser.parse_args()
    try:
        from lxml import etree
    except ImportError:
        print("lxml ontbreekt: pip install lxml", file=sys.stderr)
        return 3
    if not args.xsd_dir or not os.path.isdir(args.xsd_dir):
        print("Geef de map met de GAEB-XSD's op met --xsd-dir of GAEB_XSD_DIR.", file=sys.stderr)
        return 2

    schemas = {}
    invalid = 0
    for path in args.files:
        if not os.path.isfile(path):
            print(f"{path}: bestand bestaat niet", file=sys.stderr)
            return 2
        version, phase = file_info(path)
        xsd = find_xsd(args.xsd_dir, version, phase)
        if not xsd:
            print(f"{path}: geen XSD voor versie {version}, fase {phase} in {args.xsd_dir}", file=sys.stderr)
            return 2
        if xsd not in schemas:
            schemas[xsd] = etree.XMLSchema(etree.parse(xsd))
        schema = schemas[xsd]
        doc = etree.parse(path)
        if schema.validate(doc):
            print(f"{path}: geldig ({os.path.basename(xsd)})")
            continue
        invalid += 1
        print(f"{path}: ONGELDIG ({os.path.basename(xsd)})")
        for error in list(schema.error_log)[: args.max_errors]:
            print(f"  regel {error.line}: {error.message}")
    return 1 if invalid else 0


if __name__ == "__main__":
    sys.exit(main())
