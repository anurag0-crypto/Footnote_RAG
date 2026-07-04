
ALTER FUNCTION public.match_chunks_semantic(vector, uuid, uuid[], int) SET search_path = public;
ALTER FUNCTION public.match_chunks_keyword(text, uuid, uuid[], int) SET search_path = public;

REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.match_chunks_semantic(vector, uuid, uuid[], int) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.match_chunks_keyword(text, uuid, uuid[], int) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.match_chunks_semantic(vector, uuid, uuid[], int) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.match_chunks_keyword(text, uuid, uuid[], int) TO authenticated, service_role;
