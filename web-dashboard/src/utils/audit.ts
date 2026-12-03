import { supabase } from '@/utils/supabase';

/** Append an entry to the study activity log via server-verified RPC (auth.uid()-backed), with safe fallback. */
export async function logAudit(studyId: string | null | undefined, action: string, detail?: string) {
  if (!studyId) return;
  try {
    const { error } = await supabase.rpc('log_audit_event', {
      p_study_id: studyId,
      p_action: action,
      p_detail: detail ?? null,
    });
    if (!error) return;
    const { data } = await supabase.auth.getUser();
    await supabase.from('audit_log').insert([
      { study_id: studyId, actor_email: data?.user?.email ?? null, action, detail: detail ?? null },
    ]);
  } catch {
    // Never block user actions on audit log failures
  }
}
