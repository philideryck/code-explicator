-- Mode Structure : analyses de gros programmes (fonctions, objets, plan, schémas).
alter table public.explanations add column if not exists structure jsonb;
alter table public.explanations drop constraint if exists explanations_code_check;
alter table public.explanations add constraint explanations_code_check check (char_length(code) <= 1000000);
comment on column public.explanations.structure is 'Mode Structure : unités (fonctions, objets…), parties et schémas Mermaid';
