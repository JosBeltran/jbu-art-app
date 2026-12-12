alter table public.print_room_scenes
  add column include_in_preview_gallery boolean not null default false,
  add column preview_gallery_order integer not null default 0 check (preview_gallery_order between 0 and 10000);
