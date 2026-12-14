-- =====================================================================
-- 024 — "no se sabe" es una respuesta válida
--
-- EL PROBLEMA
--
-- visita.ubicacion_simulada y ubicacion.ubicacion_simulada nacieron
-- como boolean not null default false. En Android eso está bien: el
-- sistema avisa cuando la ubicación viene de una aplicación que la
-- simula, así que false quiere decir "se preguntó y no lo está".
--
-- En el navegador no existe esa pregunta. No hay forma de saber si la
-- ubicación es real o la está inventando otra aplicación, y no la va
-- a haber: no es un descuido de la implementación, es que la web no
-- lo expone.
--
-- Guardar false ahí sería AFIRMAR que se comprobó. El día que haya
-- una discusión sobre si un promotor estuvo o no en una tienda, ese
-- false diría que su ubicación fue verificada cuando nadie la
-- verificó. Es justo el tipo de dato que no se debe inventar.
--
-- Y mientras tanto, mandar null contra una columna obligatoria hacía
-- que la base rechazara la visita entera. El sincronizador tomaba ese
-- rechazo como permanente y BORRABA el apunte con sus respuestas: el
-- promotor registraba su llegada, llenaba el formulario, y todo se
-- tiraba sin que nada avisara. Eso se corrige aparte, en sinSenal.ts,
-- porque borrar en silencio está mal aunque el rechazo sea legítimo.
--
-- LA DECISIÓN
--
-- La columna admite null, y null significa "no se pudo saber". Quedan
-- tres estados en vez de dos, que son los tres que existen de verdad:
--
--   false  se preguntó y la ubicación es legítima   (Android)
--   true   se preguntó y está simulada              (Android)
--   null   no hay forma de preguntarlo              (navegador)
--
-- Lo ya guardado no se toca: esos renglones vienen de la aplicación
-- nativa, donde false sí fue una comprobación.
-- =====================================================================

alter table visita    alter column ubicacion_simulada drop not null;
alter table ubicacion alter column ubicacion_simulada drop not null;

comment on column visita.ubicacion_simulada is
  'true simulada, false legítima, null no se pudo saber (navegador).';
comment on column ubicacion.ubicacion_simulada is
  'true simulada, false legítima, null no se pudo saber (navegador).';
