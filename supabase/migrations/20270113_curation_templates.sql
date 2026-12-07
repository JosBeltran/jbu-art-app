begin;

CREATE TABLE IF NOT EXISTS public.curation_templates (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 created_by uuid NOT NULL,
 source_space_id uuid REFERENCES public.saved_curated_spaces(id) ON DELETE SET NULL,
 name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 100),
 composition jsonb NOT NULL CHECK (jsonb_typeof(composition)='object' AND octet_length(composition::text)<=65536),
 photo_data text CHECK (photo_data IS NULL OR (octet_length(photo_data)<=4194330 AND photo_data LIKE 'data:image/jpeg;base64,%')),
 preview_data text NOT NULL CHECK (octet_length(preview_data)<=900000 AND preview_data LIKE 'data:image/jpeg;base64,%'),
 published boolean NOT NULL DEFAULT true,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON public.curation_templates FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.curation_templates TO service_role;
ALTER TABLE public.curation_templates ENABLE ROW LEVEL SECURITY;
CREATE INDEX IF NOT EXISTS curation_templates_creator_idx ON public.curation_templates(created_by,created_at DESC);
CREATE INDEX IF NOT EXISTS curation_templates_source_idx ON public.curation_templates(source_space_id);
CREATE OR REPLACE FUNCTION public.touch_curation_template() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$ BEGIN NEW.updated_at=now(); RETURN NEW; END; $$;
REVOKE ALL ON FUNCTION public.touch_curation_template() FROM PUBLIC,anon,authenticated;
DROP TRIGGER IF EXISTS curation_templates_updated ON public.curation_templates;
CREATE TRIGGER curation_templates_updated BEFORE UPDATE ON public.curation_templates FOR EACH ROW EXECUTE FUNCTION public.touch_curation_template();

notify pgrst, 'reload schema';
commit;
