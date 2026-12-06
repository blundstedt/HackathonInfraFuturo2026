"""Instala voz española para la demo. Solo escribe en web/.venv/."""
import hashlib
import shutil
import subprocess
import sys
import urllib.request
import venv
import zipfile
from pathlib import Path

WEB = Path(__file__).resolve().parents[3]
MODELOS = WEB / ".venv" / "modelos-voz"
ENTORNO = WEB / ".venv" / "voz"
VOSK = "vosk-model-small-es-0.42"
PIPER = "es_ES-davefx-medium.onnx"
BASE_PIPER = ("https://huggingface.co/rhasspy/piper-voices/resolve/"
              "a6a610ca99eea18a5730d7db5b46ad129b80d5ac/es/es_ES/davefx/medium/")
ARCHIVOS = {
    VOSK + ".zip": ("https://alphacephei.com/vosk/models/" + VOSK + ".zip",
                    "09b239888f633ef2f0b4e09736e3d9936acfd810bc65d53fad45261762c6511f"),
    PIPER: (BASE_PIPER + PIPER, "d2c9224e122321aac3c33343957fff4d0f465226cb74c66b0f520ca3f8c0dd07"),
    PIPER + ".json": (BASE_PIPER + PIPER + ".json", "7d82d069eccca0f87963bd23c33166fe1ef6d24a6b231543931bfe692397f256"),
}

def sha256(path):
    with path.open("rb") as data:
        return hashlib.file_digest(data, "sha256").hexdigest()

def instalar():
    if sys.platform != "win32" or sys.version_info[:2] != (3, 12) or not shutil.which("ffmpeg"):
        raise SystemExit("Esta instalación requiere Windows x64, Python 3.12 y ffmpeg en PATH.")
    python = ENTORNO / "Scripts" / "python.exe"
    if not python.exists():
        venv.EnvBuilder(with_pip=True).create(ENTORNO)
    lock = Path(__file__).with_name("voz-windows.txt")
    subprocess.run([str(python), "-m", "pip", "install", "--disable-pip-version-check", "-r", str(lock)], check=True)
    MODELOS.mkdir(parents=True, exist_ok=True)
    for nombre, (url, digest) in ARCHIVOS.items():
        destino = MODELOS / nombre
        if destino.is_file() and sha256(destino) == digest:
            continue
        temporal = MODELOS / (nombre + ".part")
        with urllib.request.urlopen(url, timeout=90) as origen, temporal.open("wb") as salida:
            shutil.copyfileobj(origen, salida)
        if sha256(temporal) != digest:
            raise RuntimeError("No coincide la huella de " + nombre)
        temporal.replace(destino)
    with zipfile.ZipFile(MODELOS / (VOSK + ".zip")) as archivo:
        archivo.extractall(MODELOS)
    subprocess.run([str(python), "-c", "import piper, vosk, text_to_num"], check=True)
    (MODELOS / "instalado.txt").write_text("Piper davefx y Vosk es-0.42\n", encoding="utf8")
    print("Voz local en español instalada.")

if __name__ == "__main__":
    instalar()
