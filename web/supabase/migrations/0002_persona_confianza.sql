-- Persona de confianza (hijo, nieta o asesor) que recibe copia de hallazgos y resúmenes. Dueño: Maxi.
alter table agricultores
  add column confianza_nombre text,
  add column confianza_telefono text,
  add column confianza_autorizada_at timestamptz;
