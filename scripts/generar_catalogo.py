#!/usr/bin/env python3
"""
Genera el catálogo web (JSON + JS) y extrae las imágenes desde el Excel.

Uso:
  python scripts/generar_catalogo.py
  python scripts/generar_catalogo.py --excel "LISTA DE PRECIOS DE ROTULADOS IMPORMOTOS LA CATIRA-2.xlsx"

Qué hace:
  - Lee la hoja "lista de precios de rotulados" (todas las filas de productos).
  - Lee precios mayoristas desde la hoja "config".
  - Extrae las imágenes incrustadas a assets/productos/.
  - Normaliza textos (saltos de línea/espacios extra).
  - Genera data/catalogo.json y data/catalogo.js.

Regla de precio al mayor (misma del negocio):
  - Desde 6 unidades en total (combinando modelos) se aplica precio mayor.
  - Los precios base/mayor salen de config:
      12 -> 9.5
      15 -> 10.5

Requisitos:
  pip install openpyxl
"""

from __future__ import annotations

import argparse
import json
import os
import re
from pathlib import Path

from openpyxl import load_workbook

DEFAULT_EXCEL = "LISTA DE PRECIOS DE ROTULADOS IMPORMOTOS LA CATIRA-2.xlsx"


def norm_text(value) -> str:
    if value is None:
        return ""
    text = str(value).replace("\n", " ").replace("\r", " ")
    text = re.sub(r"\s+", " ", text).strip()
    return text


def slugify(text: str) -> str:
    text = text.lower().strip()
    text = re.sub(r"[^a-z0-9]+", "-", text)
    return text.strip("-")[:80] or "producto"


def base_price_from_formula(formula, fallback=None):
    if formula is None:
        return fallback
    if isinstance(formula, (int, float)):
        n = float(formula)
        return int(n) if n.is_integer() else n
    s = str(formula)
    m = re.search(r"VLOOKUP\((\d+)", s)
    if m:
        return int(m.group(1))
    m2 = re.search(r",\s*(\d+)\s*\)\s*$", s)
    if m2:
        return int(m2.group(1))
    return fallback


def brand_from_desc(desc: str) -> str:
    name = re.sub(r"^ROTULADO\s+", "", desc, flags=re.I).strip()
    parts = name.split()
    if not parts:
        return "OTROS"
    first = parts[0].upper()
    if first == "DT" and len(parts) > 1 and parts[1].upper() == "BERA":
        return "BERA"
    mapping = {
        "BERA": "BERA",
        "KLR": "KLR",
        "MD": "MD",
        "TX": "TX",
        "HORSE": "HORSE",
        "OWEN": "OWEN",
        "EK": "EK",
        "YAMAHA": "YAMAHA",
        "SUZUKI": "SUZUKI",
        "RK": "RK",
        "RKV": "RKV",
        "ARSEN": "ARSEN",
        "JAGUAR": "JAGUAR",
        "AVA": "AVA",
        "SPEED": "SPEED",
        "UM": "UM",
    }
    return mapping.get(first, first)


def detect_tags(desc_upper: str):
    tags = []
    if "TORNASOL" in desc_upper:
        tags.append("Tornasol")
    if "ORIGINAL" in desc_upper:
        tags.append("Original")
    if "EDICION ESPECIAL" in desc_upper or "EDICIÓN ESPECIAL" in desc_upper:
        tags.append("Edición especial")
    if "ESTAMPADO" in desc_upper:
        tags.append("Estampado")
    if not tags:
        tags.append("Estándar")
    return tags


def collect_images(ws):
    row_images = {}
    for img in getattr(ws, "_images", []):
        anchor = img.anchor
        if not hasattr(anchor, "_from"):
            continue
        r = anchor._from.row + 1  # 1-based
        c = anchor._from.col + 1
        row_images.setdefault(r, []).append(
            {
                "img": img,
                "col": c,
                "row_off": getattr(anchor._from, "rowOff", 0),
                "col_off": getattr(anchor._from, "colOff", 0),
            }
        )
    for r in row_images:
        row_images[r].sort(key=lambda x: (x["col"], x["col_off"], x["row_off"]))
    return row_images


def load_price_map(config_ws):
    price_map = {}
    for row in config_ws.iter_rows(min_row=2, values_only=True):
        base = row[0]
        mayor = row[1]
        if base is None or mayor is None:
            continue
        try:
            price_map[int(base)] = float(mayor)
        except Exception:
            continue
    return price_map


def build_catalog(excel_path: Path, project_root: Path):
    wb = load_workbook(excel_path, data_only=False)
    if "lista de precios de rotulados" not in wb.sheetnames:
        raise SystemExit("No se encontró la hoja 'lista de precios de rotulados'.")
    if "config" not in wb.sheetnames:
        raise SystemExit("No se encontró la hoja 'config'.")

    ws = wb["lista de precios de rotulados"]
    config_ws = wb["config"]
    price_map = load_price_map(config_ws)
    row_images = collect_images(ws)

    out_img_dir = project_root / "assets" / "productos"
    out_img_dir.mkdir(parents=True, exist_ok=True)

    products = []
    warnings = []

    # Recorremos todo el rango real de la hoja (hasta max_row), sin truncar en 168.
    for r in range(24, ws.max_row + 1):
        code_raw = ws.cell(r, 2).value
        desc_raw = ws.cell(r, 3).value
        price_raw = ws.cell(r, 5).value

        if code_raw is None and desc_raw is None:
            continue

        code = str(code_raw).strip() if code_raw is not None else ""
        desc = norm_text(desc_raw)
        if not code and not desc:
            continue

        base_price = base_price_from_formula(price_raw)
        notes = []

        # Corrección solicitada: MD AGUILA código 1070204009 -> Rojo/Morado
        if code == "1070204009" and "MD AGUILA" in desc.upper() and "ROJO" in desc.upper() and "MORADO" not in desc.upper():
            desc = "ROTULADO MD AGUILA ROJO/MORADO"
            notes.append("Nombre corregido a Rojo/Morado (código termina en 09).")

        # Productos MD CONDOR sin precio en Excel: confirmados por el negocio.
        if "MD CONDOR" in desc.upper() and base_price is None:
            base_price = 15
            notes.append("Precio confirmado: $15 detal / $10.50 mayor (desde 6 unidades en total).")

        wholesale = price_map.get(base_price)
        if base_price is None:
            warnings.append(f"Fila {r} ({code} {desc}): sin precio base.")
        if base_price is not None and wholesale is None:
            warnings.append(f"Fila {r} ({code} {desc}): no se encontró precio mayor para base {base_price}.")

        # Guardar imágenes de la fila
        imgs = row_images.get(r, [])
        image_files = []
        for idx, info in enumerate(imgs):
            img = info["img"]
            fmt = (getattr(img, "format", None) or "png").lower()
            if fmt == "jpeg":
                fmt = "jpg"
            safe_code = slugify(code) if code else f"row-{r}"
            suffix = "" if idx == 0 else f"-{idx + 1}"
            filename = f"{safe_code}{suffix}.{fmt}"
            file_path = out_img_dir / filename
            with open(file_path, "wb") as f:
                f.write(img._data())
            image_files.append(f"assets/productos/{filename}")

        main_image = image_files[0] if image_files else ""
        extra_images = image_files[1:] if len(image_files) > 1 else []
        if not main_image:
            warnings.append(f"Fila {r} ({code} {desc}): sin imagen.")

        desc_upper = desc.upper()
        tags = detect_tags(desc_upper)
        brand = brand_from_desc(desc)
        display_name = re.sub(r"^ROTULADO\s+", "", desc, flags=re.I).strip()

        # Guardamos precios como número; el front formatea enteros sin decimales.
        mayor_value = wholesale
        if isinstance(mayor_value, float) and mayor_value.is_integer():
            mayor_value = int(mayor_value)

        product = {
            "id": code or f"ROW-{r}",
            "codigo": code,
            "nombre": display_name,
            "nombreCompleto": desc,
            "marca": brand,
            "precioDetal": base_price,
            "precioMayor": mayor_value,
            "imagen": main_image,
            "imagenesExtra": extra_images,
            "etiquetas": tags,
            "filaExcel": r,
        }
        if notes:
            product["nota"] = " ".join(notes)
        products.append(product)

    catalog = {
        "meta": {
            "nombre": "Impormotos La Catira",
            "negocio": "Impormotos La Catira C.A",
            "rif": "J-505117645",
            "ubicacion": "Barquisimeto, Lara, Venezuela",
            "moneda": "USD",
            "simbolo": "$",
            "whatsapp": "+584225557890",
            "whatsappLinkBase": "https://wa.me/584225557890",
            "umbralMayor": 6,
            "reglaMayor": "El precio al mayor aplica desde 6 unidades en total, combinando distintos productos o modelos.",
            "notaVenta": "Solo se vende el rotulado. No incluye instalación.",
            "fuente": excel_path.name,
        },
        "precios": {
            "base12": {"detal": 12, "mayor": price_map.get(12, 9.5)},
            "base15": {"detal": 15, "mayor": price_map.get(15, 10.5)},
        },
        "productos": products,
    }

    return catalog, warnings


def main():
    parser = argparse.ArgumentParser(description="Genera el catálogo web desde el Excel.")
    parser.add_argument("--excel", default=DEFAULT_EXCEL, help="Ruta al archivo Excel (por defecto: el de la carpeta raíz).")
    parser.add_argument("--root", default=".", help="Carpeta raíz del proyecto web (por defecto: carpeta actual).")
    args = parser.parse_args()

    project_root = Path(args.root).resolve()
    excel_path = (project_root / args.excel).resolve() if not os.path.isabs(args.excel) else Path(args.excel)

    if not excel_path.exists():
        raise SystemExit(f"No se encontró el Excel: {excel_path}")

    catalog, warnings = build_catalog(excel_path, project_root)

    data_dir = project_root / "data"
    data_dir.mkdir(parents=True, exist_ok=True)

    json_path = data_dir / "catalogo.json"
    js_path = data_dir / "catalogo.js"

    with open(json_path, "w", encoding="utf-8") as f:
        json.dump(catalog, f, ensure_ascii=False, indent=2)

    with open(js_path, "w", encoding="utf-8") as f:
        f.write("window.CATALOGO = ")
        json.dump(catalog, f, ensure_ascii=False, indent=2)
        f.write(";\n")

    products = catalog["productos"]
    print(f"Excel: {excel_path}")
    print(f"Productos exportados: {len(products)}")
    print(f"JSON: {json_path}")
    print(f"JS:   {js_path}")
    print(f"Imágenes: {project_root / 'assets' / 'productos'}")

    missing_price = [p for p in products if p.get("precioDetal") is None]
    missing_img = [p for p in products if not p.get("imagen")]
    if missing_price:
        print("\nATENCIÓN - productos sin precio:")
        for p in missing_price:
            print(f"  - fila {p['filaExcel']}: {p['codigo']} {p['nombre']}")
    if missing_img:
        print("\nATENCIÓN - productos sin imagen:")
        for p in missing_img:
            print(f"  - fila {p['filaExcel']}: {p['codigo']} {p['nombre']}")
    if warnings:
        print("\nAvisos:")
        for w in warnings:
            print(f"  - {w}")

    print("\nListo. Abre index.html en el navegador o usa un servidor local.")


if __name__ == "__main__":
    main()
