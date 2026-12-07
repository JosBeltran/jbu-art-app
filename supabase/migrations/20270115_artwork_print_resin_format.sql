insert into public.artwork_print_sizes (code, width_mm, height_mm)
values ('55X85CM', 550, 850)
on conflict (code) do nothing;
