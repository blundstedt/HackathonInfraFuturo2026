# Voz local en español

En el computador Windows x64 del equipo, desde `web/`, ejecuta `python lib/ia/local/instalar-voz.py` con Python 3.12 y FFmpeg en PATH. La instalación descarga los modelos públicos, verifica sus SHA-256 y deja los pesos y el entorno Python en `web/.venv/`, fuera de Git. El archivo `voz-windows.txt` fija las versiones comprobadas.

Al arrancar Next desde `web/`, el backend detecta la instalación. Vosk transcribe los audios en español y Piper genera respuestas MP3 con la voz davefx. Cada archivo entrante se procesa en memoria, con un límite de 90 segundos y 3 MiB. El transporte a WhatsApp sigue a cargo del proceso Baileys. Esta instalación cubre el backend alojado en el propio computador del equipo.

Puedes verificar la transcripción, la síntesis y el flujo de confirmación de la foto con `node --experimental-strip-types --test lib/canal/voz.test.mjs`. La prueba emplea voces sintéticas generadas en el momento, dos formatos de archivo y una imagen de liquidación de prueba. Para pruebas HTTP que requieran únicamente texto, configura `VOZ_LOCAL_DESACTIVADA=1` en el entorno de ese proceso.

El modelo de reconocimiento es [Vosk small ES 0.42](https://alphacephei.com/vosk/models). La voz y su procedencia están descritas en la [ficha de davefx para Piper](https://huggingface.co/rhasspy/piper-voices/blob/a6a610ca99eea18a5730d7db5b46ad129b80d5ac/es/es_ES/davefx/medium/MODEL_CARD).
