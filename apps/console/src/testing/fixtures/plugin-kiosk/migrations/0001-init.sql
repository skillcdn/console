create table visits (
  id bigint generated always as identity primary key,
  who text not null
);
