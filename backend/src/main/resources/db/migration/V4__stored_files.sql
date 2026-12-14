-- Covers and book files uploaded by staff, kept in S3 or in a folder on the server.
alter table books add column cover_key varchar(300);
alter table books add column file_key varchar(300);
alter table books add column file_name varchar(255);
alter table books add column file_type varchar(100);
alter table books add column file_size bigint;
