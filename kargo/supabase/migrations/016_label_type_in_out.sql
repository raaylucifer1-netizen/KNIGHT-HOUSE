-- Separate Stock IN vs Stock OUT encrypted label types
alter table serialized_labels
  add column if not exists label_type text not null default 'IN'
  check (label_type in ('IN', 'OUT'));
