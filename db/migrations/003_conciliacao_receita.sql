-- Guarda as diferencas entre a soma dos municipios e o TOTAL publicado.
-- O TOTAL oficial nunca e substituido pelo calculo municipal.
-- Nova migracao para preservar os hashes de 001 e 002 em volumes existentes.
ALTER TABLE estatistica_receita_estado_ano
    ADD COLUMN IF NOT EXISTS conciliacao jsonb;
