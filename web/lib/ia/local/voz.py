"""Proceso privado de una solicitud. Audio y texto entran/salen por pipes."""
import io
import json
import re
import subprocess
import sys
import wave
from pathlib import Path

MODELOS = Path(__file__).resolve().parents[3] / ".venv" / "modelos-voz"
MAX_SEGUNDOS = 90
FORMATOS = {"audio/ogg": "ogg", "audio/mp4": "mov", "audio/mpeg": "mp3", "audio/wav": "wav"}

def convertir(entrada, formato, opciones):
    args = ["ffmpeg", "-nostdin", "-hide_banner", "-loglevel", "error", "-protocol_whitelist", "pipe",
            "-threads", "1", "-f", formato, "-i", "pipe:0", "-vn", "-map", "0:a:0", *opciones, "pipe:1"]
    return subprocess.run(args, input=entrada, capture_output=True, timeout=30, check=True).stdout

def transcribir(audio, mime):
    from text_to_num import alpha2digit
    from vosk import KaldiRecognizer, Model, SetLogLevel
    pcm = convertir(audio, FORMATOS[mime], ["-t", str(MAX_SEGUNDOS + 1), "-ar", "16000", "-ac", "1", "-f", "s16le"])
    if not pcm or len(pcm) > MAX_SEGUNDOS * 32000:
        raise ValueError("Duración de audio no admitida")
    SetLogLevel(-1)
    modelo = Model(str(MODELOS / "vosk-model-small-es-0.42"))
    reconocimiento = KaldiRecognizer(modelo, 16000)
    partes = []
    for offset in range(0, len(pcm), 8000):
        if reconocimiento.AcceptWaveform(pcm[offset:offset + 8000]):
            partes.append(json.loads(reconocimiento.Result())["text"])
    partes.append(json.loads(reconocimiento.FinalResult())["text"])
    texto = " ".join(s.strip() for s in partes if s.strip())
    if not texto:
        raise ValueError("Voz ilegible")
    if texto in {"primera", "segunda", "primero", "segundo"}:
        return texto
    return alpha2digit(texto, "es", threshold=0)

def sintetizar(texto):
    from piper import PiperVoice, SynthesisConfig
    voz = PiperVoice.load(MODELOS / "es_ES-davefx-medium.onnx")
    # El fonetizador español interpreta "$" como dólar; los montos del motor son CLP.
    texto = re.sub(r"\$\s*(-?\d+(?:\.\d{3})*)(?:\s+pesos\b)?", r"\1 pesos", texto)
    wav = io.BytesIO()
    with wave.open(wav, "wb") as salida:
        voz.synthesize_wav(texto, salida, syn_config=SynthesisConfig(length_scale=1.1, noise_scale=0, noise_w_scale=0))
    return convertir(wav.getvalue(), "wav", ["-codec:a", "libmp3lame", "-b:a", "64k", "-f", "mp3"])

if __name__ == "__main__":
    datos = sys.stdin.buffer.read(3 * 1024 * 1024 + 1)
    if not datos or len(datos) > 3 * 1024 * 1024:
        raise SystemExit(2)
    if sys.argv[1] == "stt":
        resultado = transcribir(datos, sys.argv[2]).encode("utf8")
    elif sys.argv[1] == "tts":
        texto = datos.decode("utf8").strip()
        if not texto or len(texto) > 3000:
            raise SystemExit(2)
        resultado = sintetizar(texto)
    else:
        raise SystemExit(2)
    sys.stdout.buffer.write(resultado)
