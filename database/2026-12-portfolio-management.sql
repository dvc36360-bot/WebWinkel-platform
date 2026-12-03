-- WebWinkel Portfolio Management
-- Run once in Supabase SQL Editor. Creates the public portfolio and admin-only management policies.
CREATE TABLE IF NOT EXISTS public.portfolio_projects (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 100),
 description text NOT NULL DEFAULT '',
 category text NOT NULL DEFAULT 'Website project',
 project_url text,
 image_url text,
 image_path text,
 published boolean NOT NULL DEFAULT false,
 sort_order integer NOT NULL DEFAULT 0,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.portfolio_projects ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Public can view published portfolio projects" ON public.portfolio_projects;
CREATE POLICY "Public can view published portfolio projects" ON public.portfolio_projects FOR SELECT TO anon, authenticated USING (published = true OR public.is_admin());
DROP POLICY IF EXISTS "Admins insert portfolio projects" ON public.portfolio_projects;
CREATE POLICY "Admins insert portfolio projects" ON public.portfolio_projects FOR INSERT TO authenticated WITH CHECK (public.is_admin());
DROP POLICY IF EXISTS "Admins update portfolio projects" ON public.portfolio_projects;
CREATE POLICY "Admins update portfolio projects" ON public.portfolio_projects FOR UPDATE TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());
DROP POLICY IF EXISTS "Admins delete portfolio projects" ON public.portfolio_projects;
CREATE POLICY "Admins delete portfolio projects" ON public.portfolio_projects FOR DELETE TO authenticated USING (public.is_admin());
INSERT INTO storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
VALUES ('portfolio-projects','portfolio-projects',true,5242880,ARRAY['image/jpeg','image/png','image/webp'])
ON CONFLICT (id) DO UPDATE SET public=true,file_size_limit=5242880,allowed_mime_types=EXCLUDED.allowed_mime_types;
DROP POLICY IF EXISTS "Public read portfolio images" ON storage.objects;
CREATE POLICY "Public read portfolio images" ON storage.objects FOR SELECT TO anon,authenticated USING (bucket_id='portfolio-projects');
DROP POLICY IF EXISTS "Admins upload portfolio images" ON storage.objects;
CREATE POLICY "Admins upload portfolio images" ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id='portfolio-projects' AND public.is_admin());
DROP POLICY IF EXISTS "Admins update portfolio images" ON storage.objects;
CREATE POLICY "Admins update portfolio images" ON storage.objects FOR UPDATE TO authenticated USING (bucket_id='portfolio-projects' AND public.is_admin()) WITH CHECK (bucket_id='portfolio-projects' AND public.is_admin());
DROP POLICY IF EXISTS "Admins delete portfolio images" ON storage.objects;
CREATE POLICY "Admins delete portfolio images" ON storage.objects FOR DELETE TO authenticated USING (bucket_id='portfolio-projects' AND public.is_admin());
