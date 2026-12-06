"""Actualiza la referencia local desde el boletín semanal publicado por ODEPA."""

import argparse
from datetime import date, timedelta
from html.parser import HTMLParser
from io import BytesIO
import json
import os
from pathlib import Path
import re
import sys
from tempfile import NamedTemporaryFile
from unicodedata import combining, normalize
from urllib.parse import urljoin, urlsplit
from urllib.request import Request, urlopen
from xml.etree import ElementTree as XML
from zipfile import BadZipFile, ZipFile


INDICE = (
    "https://www.odepa.gob.cl/contenidos-rubro/boletines-del-rubro/"
    "boletin-semanal-de-precios-y-volumenes-de-frutas-y-hortalizas-en-mercados-mayoristas-del-pais"
)
DESTINO = Path(__file__).resolve().parents[1] / "lib/fuentes/odepa.json"
ARCHIVO = re.compile(r"/wp-content/uploads/\d{4}/\d{2}/Boletin_Semanal_Precios_Mayoristas_(\d{8})\.xlsx")
MERCADO = "Terminal Hortofrutícola Agro Chillán"
# Una serie por producto. La variedad y el envase identifican el precio publicado.
SERIES = {
    "Cebolla": ("Sin especificar", "$/malla 18 kilos"),
    "Frambuesa": None,
    "Frutilla": None,
    "Lechuga": ("Conconina", "$/caja 10 unidades"),
    "Nuez": None,
    "Papa": ("Asterix", "$/saco 25 kilos"),
    "Tomate": ("Larga vida", "$/bandeja 18 kilos"),
}
HOJAS_ALTERNATIVAS = {"Frambuesa": "Frambuesas", "Frutilla": "Frutillas", "Nuez": "Nueces"}
DIAS = ("lunes", "martes", "miercoles", "jueves", "viernes")
MESES = (
    "enero", "febrero", "marzo", "abril", "mayo", "junio",
    "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre",
)
ENCABEZADO = ("variedad", "mercado", *DIAS, "unidad de comercializacion")
SEMANA = re.compile(
    r"semana del (\d{1,2})(?: de ([a-z]+)(?: (?:de )?(\d{4}))?)?"
    r" al (\d{1,2}) de ([a-z]+) (?:de )?(\d{4})"
)
NS = {"x": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}
REL = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}"


def normalizar(texto):
    sin_tildes = "".join(letra for letra in normalize("NFD", texto) if not combining(letra))
    return " ".join(sin_tildes.lower().split())


def fecha_archivo(url):
    enlace = urlsplit(url)
    nombre = ARCHIVO.fullmatch(enlace.path)
    if enlace.scheme != "https" or enlace.netloc not in {"www.odepa.gob.cl", "odepa.gob.cl"} or not nombre:
        raise ValueError("El enlace debe corresponder a un XLSX semanal oficial de ODEPA.")
    return date.fromisoformat(nombre[1])


class Enlaces(HTMLParser):
    def __init__(self):
        super().__init__()
        self.boletines = set()

    def handle_starttag(self, tag, attrs):
        href = dict(attrs).get("href")
        if tag == "a" and href and ".xlsx" in href:
            url = urljoin(INDICE, href)
            try:
                self.boletines.add((fecha_archivo(url), url))
            except ValueError:
                pass


def descargar(url):
    solicitud = Request(url, headers={"User-Agent": "Acordao/1.0"})
    with urlopen(solicitud, timeout=25) as respuesta:
        if urlsplit(respuesta.url).netloc not in {"www.odepa.gob.cl", "odepa.gob.cl"}:
            raise ValueError("ODEPA redirigió la descarga a otro dominio.")
        contenido = respuesta.read(10_000_001)
    if len(contenido) > 10_000_000:
        raise ValueError("El archivo de ODEPA supera el tamaño admitido.")
    return contenido


def ultimo_boletin():
    enlaces = Enlaces()
    enlaces.feed(descargar(INDICE).decode("utf-8"))
    if not enlaces.boletines:
        raise ValueError("El índice oficial no contiene enlaces a boletines XLSX reconocibles.")
    return max(enlaces.boletines)[1]


def filas_hoja(xml, cadenas):
    for fila in xml.findall("x:sheetData/x:row", NS):
        celdas = [""] * 8
        for celda in fila.findall("x:c", NS):
            coordenada = re.fullmatch(r"([A-H])\d+", celda.attrib["r"])
            if not coordenada:
                continue
            tipo = celda.get("t")
            valor = celda.findtext("x:v", "", NS)
            if tipo == "s":
                valor = cadenas[int(valor)]
            elif tipo == "inlineStr":
                valor = "".join(nodo.text or "" for nodo in celda.findall("x:is//x:t", NS))
            celdas[ord(coordenada[1]) - ord("A")] = valor.strip()
        yield celdas


def leer_serie(filas, producto, nombres_producto, fuente):
    rotulos = [normalizar(fila[0]) for fila in filas]
    inicio = rotulos.index("precios mayoristas promedio de primera calidad")
    fin = next(
        (i for i in range(inicio + 1, len(rotulos))
         if rotulos[i].startswith(("fuente:", "volumen ingresado"))),
        len(filas),
    )
    encabezados = [i for i in range(inicio + 1, fin) if rotulos[i] == "variedad"]
    if not encabezados or any(tuple(map(normalizar, filas[i])) != ENCABEZADO for i in encabezados):
        raise ValueError(f"Encabezado de precios desconocido en {producto}.")

    titulos = rotulos[inicio + 1:encabezados[0]]
    periodos = [coincidencia for titulo in titulos if (coincidencia := SEMANA.fullmatch(titulo))]
    if len(periodos) != 1 or "(pesos nominales con iva)" not in titulos or nombres_producto.isdisjoint(titulos):
        raise ValueError(f"Falta identificar la semana, moneda, IVA o producto en {producto}.")
    primer_dia, primer_mes, primer_anio, ultimo_dia, ultimo_mes, ultimo_anio = periodos[0].groups()
    mes_final = MESES.index(ultimo_mes) + 1
    mes_inicial = MESES.index(primer_mes) + 1 if primer_mes else mes_final
    anio_inicial = int(primer_anio) if primer_anio else int(ultimo_anio) - (mes_inicial > mes_final)
    desde = date(anio_inicial, mes_inicial, int(primer_dia))
    hasta = date(int(ultimo_anio), mes_final, int(ultimo_dia))
    lunes = hasta - timedelta(days=hasta.weekday())
    if hasta != fecha_archivo(fuente) or not lunes <= desde <= hasta or hasta.weekday() >= len(DIAS):
        raise ValueError(f"La semana de {producto} no coincide con la fecha del archivo.")

    seleccionadas = [
        fila for fila in filas[encabezados[0] + 1:fin]
        if fila[1] == MERCADO and fila[0] and re.fullmatch(r"\$/\S.*", fila[7])
        and (SERIES[producto] is None or (fila[0], fila[7]) == SERIES[producto])
    ]
    if len(seleccionadas) != 1:
        return None

    fila = seleccionadas[0]
    variedad, unidad = fila[0], fila[7]
    precios = []
    for indice, celda in enumerate(fila[2:7]):
        if celda in {"", "-", "–", "0"}:
            continue
        dia = lunes + timedelta(days=indice)
        if not re.fullmatch(r"[1-9][0-9]{0,14}", celda) or not desde <= dia <= hasta:
            raise ValueError(f"Precio diario inválido para {producto}.")
        precios.append((dia, int(celda)))
    if not precios:
        return None
    fecha, precio = precios[-1]
    envase = unidad.removeprefix("$/").replace(" kilos", " kg")
    envase = re.sub(r"^(\w+) (\d+)", r"\1 de \2", envase)
    detalle_variedad = f", variedad {variedad}" if variedad != "Sin especificar" else ""
    referencia = {
        "producto": producto.lower(), "mercado": MERCADO, "fecha": fecha.isoformat(),
        "unidad": f"CLP con IVA por {envase}, primera calidad{detalle_variedad}",
        "precioPromedio": precio, "fuenteUrl": fuente,
    }
    observaciones = [
        {"producto": producto.lower(), "mercado": MERCADO, "variedad": variedad,
         "calidad": "primera calidad", "unidad": unidad, "iva": "incluido",
         "eslabon": "mayorista", "fecha": dia.isoformat(), "precioPublicado": monto,
         "fuenteUrl": fuente}
        for dia, monto in precios
    ]
    return referencia, observaciones


def leer_boletin(archivo, fuente):
    referencias = []
    observaciones = []
    with ZipFile(archivo) as libro:
        hojas = XML.fromstring(libro.read("xl/workbook.xml")).findall("x:sheets/x:sheet", NS)
        relaciones = XML.fromstring(libro.read("xl/_rels/workbook.xml.rels"))
        rutas = {nodo.attrib["Id"]: nodo.attrib["Target"] for nodo in relaciones}
        cadenas = []
        if "xl/sharedStrings.xml" in libro.namelist():
            tabla = XML.fromstring(libro.read("xl/sharedStrings.xml"))
            cadenas = ["".join(t.text or "" for t in celda.findall(".//x:t", NS)) for celda in tabla]

        for producto in SERIES:
            nombres = {normalizar(producto), normalizar(HOJAS_ALTERNATIVAS.get(producto, producto))}
            candidatas = [hoja for hoja in hojas if normalizar(hoja.attrib["name"]) in nombres]
            if len(candidatas) > 1:
                raise ValueError(f"El boletín contiene más de una hoja para {producto}.")
            if not candidatas:
                continue
            hoja = candidatas[0]
            destino = rutas[hoja.attrib[REL + "id"]]
            ruta = destino.lstrip("/") if destino.startswith("/") else "xl/" + destino
            if not re.fullmatch(r"xl/worksheets/sheet\d+\.xml", ruta):
                raise ValueError(f"Ruta interna de hoja desconocida en {producto}.")
            xml = XML.fromstring(libro.read(ruta))
            referencia = leer_serie(list(filas_hoja(xml, cadenas)), producto, nombres, fuente)
            if referencia:
                referencias.append(referencia[0])
                observaciones.extend(referencia[1])
    if not referencias:
        raise ValueError("El boletín no contiene una referencia válida para los productos configurados.")
    return referencias, observaciones


def guardar(referencias, observaciones, salida):
    fuente = referencias[0]["fuenteUrl"]
    cierre = fecha_archivo(fuente).isoformat()
    anterior = json.loads(salida.read_text(encoding="utf-8")) if salida.exists() else {}
    # Reemplazar la edición completa también permite corregir precios retirados.
    historico = [fila for fila in anterior.get("historico", []) if fila["fuenteUrl"] != fuente]
    historico.extend(observaciones)
    historico.sort(key=lambda fila: (fila["fecha"], fila["producto"], fila["mercado"], fila["fuenteUrl"]))
    if cierre < anterior.get("cierreBoletin", ""):
        cierre = anterior["cierreBoletin"]
        referencias = anterior["referencias"]
    boletin = {"cierreBoletin": cierre, "referencias": referencias, "historico": historico}

    # Escribir junto al destino y publicar solo el archivo completo.
    temporal = None
    try:
        with NamedTemporaryFile(mode="w", encoding="utf-8", newline="\n", dir=salida.parent, delete=False) as archivo:
            temporal = Path(archivo.name)
            json.dump(boletin, archivo, ensure_ascii=False, indent=2)
            archivo.write("\n")
        os.replace(temporal, salida)
    finally:
        if temporal is not None:
            temporal.unlink(missing_ok=True)


def main():
    argumentos = argparse.ArgumentParser(description=__doc__)
    argumentos.add_argument("--xlsx", type=Path, help="Copia local del boletín oficial para actualizar sin red.")
    argumentos.add_argument("--fuente", help="URL oficial del archivo descargado indicado en --xlsx.")
    argumentos.add_argument("--salida", type=Path, default=DESTINO)
    opciones = argumentos.parse_args()
    if bool(opciones.xlsx) != bool(opciones.fuente):
        argumentos.error("--xlsx y --fuente se deben indicar juntos.")
    try:
        fuente = opciones.fuente or ultimo_boletin()
        fecha_archivo(fuente)
        archivo = opciones.xlsx or BytesIO(descargar(fuente))
        referencias, observaciones = leer_boletin(archivo, fuente)
        guardar(referencias, observaciones, opciones.salida)
    except (OSError, BadZipFile, XML.ParseError, IndexError, KeyError, ValueError) as error:
        print(f"No se actualizó ODEPA: {error}", file=sys.stderr)
        return 1
    print(f"ODEPA: {len(referencias)} referencias guardadas en {opciones.salida}.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
