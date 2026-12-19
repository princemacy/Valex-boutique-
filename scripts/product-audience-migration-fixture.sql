-- Disposable PostgreSQL fixture for product-audience migration tests.
DROP TABLE IF EXISTS public.products CASCADE;
DROP TABLE IF EXISTS public.categories CASCADE;

CREATE TABLE public.categories (
  id uuid PRIMARY KEY,
  parent_id uuid REFERENCES public.categories(id),
  slug text NOT NULL UNIQUE
);

CREATE TABLE public.products (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  category_id uuid NOT NULL REFERENCES public.categories(id),
  audience text CHECK (audience IS NULL OR audience IN ('femme','homme','enfant','mixte')),
  age_group text CHECK (age_group IS NULL OR age_group IN ('0-3','4-7','8-12','13-16')),
  kid_gender text CHECK (kid_gender IS NULL OR kid_gender IN ('fille','garcon','mixte')),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published','suspended'))
);

INSERT INTO public.categories (id,parent_id,slug) VALUES
  ('10000000-0000-0000-0000-000000000001',NULL,'mode'),
  ('10000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001','mode-hauts-femme'),
  ('10000000-0000-0000-0000-000000000003','10000000-0000-0000-0000-000000000001','mode-hauts-homme'),
  ('10000000-0000-0000-0000-000000000004','10000000-0000-0000-0000-000000000001','mode-ensembles'),
  ('10000000-0000-0000-0000-000000000005',NULL,'chaussures'),
  ('10000000-0000-0000-0000-000000000006','10000000-0000-0000-0000-000000000005','chaussures-femme'),
  ('10000000-0000-0000-0000-000000000007','10000000-0000-0000-0000-000000000005','chaussures-homme'),
  ('10000000-0000-0000-0000-000000000008','10000000-0000-0000-0000-000000000005','chaussures-baskets'),
  ('10000000-0000-0000-0000-000000000009',NULL,'bebe'),
  ('10000000-0000-0000-0000-000000000010','10000000-0000-0000-0000-000000000009','bebe-vetements');

INSERT INTO public.products (id,category_id,audience,age_group,kid_gender,status) VALUES
  ('20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000002',NULL,NULL,NULL,'published'),
  ('20000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000003','homme',NULL,NULL,'published'),
  ('20000000-0000-0000-0000-000000000003','10000000-0000-0000-0000-000000000010',NULL,NULL,NULL,'published'),
  ('20000000-0000-0000-0000-000000000004','10000000-0000-0000-0000-000000000004','mixte',NULL,NULL,'published'),
  ('20000000-0000-0000-0000-000000000005','10000000-0000-0000-0000-000000000004',NULL,NULL,NULL,'draft'),
  ('20000000-0000-0000-0000-000000000006','10000000-0000-0000-0000-000000000004',NULL,'8-12','garcon','draft');
