ALTER TABLE public.artworks DROP CONSTRAINT artworks_artwork_kind_check;
ALTER TABLE public.artworks ADD CONSTRAINT artworks_artwork_kind_check CHECK (artwork_kind IN ('PAINTING', 'PHOTOGRAPHY', 'SCULPTURE', 'WORK_ON_PAPER'));
COMMENT ON COLUMN public.artworks.artwork_kind IS 'Editorial discipline of the source artwork, independent of original/limited editions and print products.';