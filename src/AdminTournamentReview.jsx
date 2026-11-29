import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { isSupabaseConfigured, supabase } from './lib/supabase.js';

function dateLabel(value, timezone) {
  try {
    return new Intl.DateTimeFormat(undefined, {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: timezone || 'Asia/Kolkata'
    }).format(new Date(value));
  } catch {
    return new Date(value).toLocaleString();
  }
}

async function invokeReview(body) {
  const { data, error } = await supabase.functions.invoke('admin-tournament-review', { body });
  if (error) {
    let message = error.message || 'Tournament review request failed.';
    try {
      const payload = await error.context?.json();
      if (payload?.error) message = payload.error;
    } catch { /* Keep the safe SDK message. */ }
    throw new Error(message);
  }
  if (data?.error) throw new Error(data.error);
  return data;
}

export default function AdminTournamentReview() {
  const [session, setSession] = useState(null);
  const [ready, setReady] = useState(false);
  const [drafts, setDrafts] = useState([]);
  const [reasons, setReasons] = useState({});
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadDrafts = useCallback(async () => {
    if (!supabase || !session?.user) return;
    setLoading(true);
    setError('');
    try {
      const data = await invokeReview({ action: 'list_drafts' });
      setDrafts(Array.isArray(data?.drafts) ? data.drafts : []);
    } catch (err) {
      setDrafts([]);
      setError(err.message || 'Could not load tournament drafts.');
    } finally {
      setLoading(false);
    }
  }, [session?.user?.id]);

  useEffect(() => {
    if (!supabase) { setReady(true); setLoading(false); return; }
    supabase.auth.getSession().then(({ data, error: authError }) => {
      if (authError) setError(authError.message);
      setSession(data?.session || null);
      setReady(true);
    });
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, next) => {
      setSession(next);
      setNotice('');
      setError('');
    });
    return () => subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!ready) return;
    if (!session?.user) {
      setDrafts([]);
      setLoading(false);
      return;
    }
    loadDrafts();
  }, [ready, session?.user?.id, loadDrafts]);

  async function publishDraft(item) {
    const reason = (reasons[item.id] || '').trim();
    if (reason.length < 5) {
      setError('Har publish action ke liye kam se kam 5 characters ka review reason likhein.');
      return;
    }
    setBusyId(item.id);
    setError('');
    setNotice('');
    try {
      await invokeReview({ action: 'publish', tournament_id: item.id, reason });
      setNotice('Tournament successfully published. Public listing will now show the verified event details.');
      setReasons(current => ({ ...current, [item.id]: '' }));
      await loadDrafts();
    } catch (err) {
      setError(err.message || 'Tournament could not be published.');
    } finally {
      setBusyId('');
    }
  }

  return <main className="admin-review-page">
    <div className="eyebrow"><i/> ROUTER.ESPORTS / SECURE REVIEW</div>
    <div className="admin-review-heading">
      <div><h1>TOURNAMENT<br/><span>REVIEW QUEUE.</span></h1><p>Review organiser drafts before they become public events.</p></div>
      <div className="admin-review-mark">R<span>.</span></div>
    </div>
    <div className="admin-review-security"><b>SECURITY GATE</b><p>Every review request is checked on the server for an active tournament moderator membership and an MFA-verified AAL2 session. Browser-side role labels are not trusted.</p></div>

    {!isSupabaseConfigured ? <div className="admin-review-state"><b>Backend configuration required</b><p>Connect the Supabase public client before using tournament review.</p></div>
      : !ready || loading ? <div className="admin-review-state">Checking your secure session and review permissions…</div>
      : !session?.user ? <div className="admin-review-state"><b>Sign in required</b><p>Sign in with your ROUTER.ESPORTS account, then return to this page.</p><Link className="button primary" to="/login">Sign in ↗</Link></div>
      : error && drafts.length === 0 ? <div className="admin-review-state admin-review-error"><b>Review access not available</b><p>{error}</p><p>Access requires an active super admin or tournament moderator membership and MFA AAL2. No role is granted automatically.</p><button className="button secondary" onClick={loadDrafts}>Retry access check</button></div>
      : <section className="admin-review-list">
        <div className="admin-review-list-head"><div><small>01 / PENDING REVIEW</small><h2>ORGANISER DRAFTS</h2></div><span>{drafts.length} DRAFT{drafts.length===1?'':'S'}</span></div>
        {drafts.length === 0 ? <div className="admin-review-state"><b>NO DRAFTS WAITING</b><p>New organiser drafts will appear here after they are saved. Nothing is published automatically.</p></div>
          : drafts.map(item => <article className="admin-review-card" key={item.id}>
            <div className="admin-review-card-top"><span>{item.game_code.replaceAll('_',' ').toUpperCase()} / {item.format.toUpperCase()}</span><b>PRIVATE DRAFT</b></div>
            <h3>{item.title}</h3>
            <p>{item.description || 'No event description provided.'}</p>
            <div className="admin-review-meta"><div><small>REGION</small><b>{item.region}</b></div><div><small>REGISTRATION OPENS</small><b>{dateLabel(item.registration_opens_at,item.timezone)}</b></div><div><small>REGISTRATION CLOSES</small><b>{dateLabel(item.registration_closes_at,item.timezone)}</b></div><div><small>EVENT STARTS</small><b>{dateLabel(item.starts_at,item.timezone)}</b></div></div>
            <details className="admin-review-rules"><summary>Read submitted rules</summary><p>{item.rules}</p></details>
            <label className="admin-review-reason">REVIEW REASON (REQUIRED)<textarea value={reasons[item.id] || ''} onChange={event=>setReasons(current=>({...current,[item.id]:event.target.value}))} minLength={5} maxLength={500} placeholder="Confirm that event details and rules have been reviewed…"/></label>
            <div className="admin-review-actions"><small>Publishing makes this event visible to players. This action is recorded in the private audit log.</small><button className="button primary" disabled={Boolean(busyId)} onClick={()=>publishDraft(item)}>{busyId===item.id?'Publishing…':'Approve & publish ↗'}</button></div>
          </article>)}
      </section>}

    {error && drafts.length > 0 && <p className="admin-review-feedback error" role="alert">{error}</p>}
    {notice && <p className="admin-review-feedback success" role="status">{notice}</p>}
    <div className="admin-review-footer"><Link className="button secondary" to="/admin">← Control room</Link><button className="button secondary" onClick={loadDrafts} disabled={!session?.user || loading || Boolean(busyId)}>Refresh queue ↻</button></div>
  </main>;
}
