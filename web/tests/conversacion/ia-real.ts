// IA real (Velum/Gemini) para las pruebas con IA_REAL=1. Solo el audio sigue simulado:
// el "audio" de prueba trae el texto en sus bytes, así no se depende de ElevenLabs.
export * from "../../lib/ia/index.ts";
export { transcribirAudio } from "./ia-mock.ts";
