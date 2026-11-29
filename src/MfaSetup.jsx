import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { isSupabaseConfigured, supabase } from './lib/supabase.js';

export default function MfaSetup() {
  const [session,setSession]=useState(null);
  const [loading,setLoading]=useState(true);
  const [factor,setFactor]=useState(null);
  const [challenge,setChallenge]=useState(null);
  const [code,setCode]=useState('');
  const [secret,setSecret]=useState('');
  const [qr,setQr]=useState('');
  const [message,setMessage]=useState('');
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const [aal,setAal]=useState('');

  async function inspect(nextSession) {
    setSession(nextSession);
    if (!nextSession?.user) { setLoading(false); return; }
    const [{data: factorsData},{data: assurance}] = await Promise.all([
      supabase.auth.mfa.listFactors(),
      supabase.auth.mfa.getAuthenticatorAssuranceLevel()
    ]);
    setAal(assurance?.currentLevel || '');
    const verified=(factorsData?.totp || []).find(item=>item.status==='verified');
    setFactor(verified || null);
    setLoading(false);
  }

  useEffect(()=>{
    if (!supabase) { setLoading(false); return; }
    supabase.auth.getSession().then(({data})=>inspect(data?.session || null));
    const {data:{subscription}}=supabase.auth.onAuthStateChange((_event,next)=>inspect(next));
    return ()=>subscription.unsubscribe();
  },[]);

  async function startSetup() {
    setBusy(true);setError('');setMessage('');
    try {
      const {data,error:enrollError}=await supabase.auth.mfa.enroll({factorType:'totp',friendlyName:'ROUTER.ESPORTS Authenticator'});
      if(enrollError) throw enrollError;
      setFactor(data);setSecret(data?.totp?.secret || '');setQr(data?.totp?.qr_code || '');
      setMessage('Authenticator app mein QR scan karein, phir 6-digit code yahan verify karein.');
    } catch(err) { setError(err.message || 'MFA setup could not start.'); }
    finally { setBusy(false); }
  }

  async function verify() {
    if(!factor?.id || !/^\\d{6}$/.test(code)) { setError('6-digit authenticator code enter karein.');return; }
    setBusy(true);setError('');setMessage('');
    try {
      let challengeId=challenge?.id;
      if(!challengeId) {
        const {data,error:challengeError}=await supabase.auth.mfa.challenge({factorId:factor.id});
        if(challengeError) throw challengeError;
        challengeId=challenge?.id || data?.id;
      }
      const {error:verifyError}=await supabase.auth.mfa.verify({factorId:factor.id,challengeId,code});
      if(verifyError) throw verifyError;
      setSecret('');setQr('');setChallenge(null);setCode('');
      const {data}=await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
      setAal(data?.currentLevel || 'aal2');
      setFactor(current=>current ? {...current,status:'verified'} : current);
      setMessage('MFA successfully verified. Your session is now protected with the authenticator.');
    } catch(err) { setError(err.message || 'Code verification failed. Check your phone time and try again.'); }
    finally { setBusy(false); }
  }

  async function refreshChallenge() {
    setBusy(true);setError('');
    try {
      const {data,error:challengeError}=await supabase.auth.mfa.challenge({factorId:factor.id});
      if(challengeError) throw challengeError;
      setChallenge(data);setMessage('Naya 6-digit code enter karein.');
    } catch(err) { setError(err.message || 'Could not start verification.'); }
    finally { setBusy(false); }
  }

  return <main className="mfa-page">
    <div className="eyebrow"><i/> ROUTER.ESPORTS / ACCOUNT SECURITY</div>
    <div className="mfa-heading"><div><h1>SECURE YOUR<br/><span>ADMIN ACCESS.</span></h1><p>Connect an authenticator app to your own ROUTER.ESPORTS account.</p></div><div className="mfa-mark">R<span>.</span></div></div>
    {!isSupabaseConfigured ? <section className="mfa-panel"><b>Backend configuration required</b><p>Supabase client is not configured.</p></section>
      : loading ? <section className="mfa-panel">Checking your account…</section>
      : !session?.user ? <section className="mfa-panel"><b>Sign in required</b><p>Sign in with the ROUTER.ESPORTS account you intend to protect.</p><Link className="button primary" to="/login">Sign in ↗</Link></section>
      : <section className="mfa-panel">
        {factor?.status==='verified' ? <>
          <span className="mfa-status">AUTHENTICATOR CONNECTED</span>
          <h2>{aal==='aal2'?'MFA IS ACTIVE':'VERIFY YOUR AUTHENTICATOR'}</h2>
          <p>{aal==='aal2'?'Your current session has AAL2 protection.':'Enter the current 6-digit code from your authenticator app to elevate this session to AAL2.'}</p>
          {aal!=='aal2' && <><button className="button secondary" onClick={refreshChallenge} disabled={busy}>Start code verification</button><label className="mfa-code-label">6-DIGIT CODE<input inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={e=>setCode(e.target.value.replace(/\\D/g,'').slice(0,6))} placeholder="000000"/></label><button className="button primary" onClick={verify} disabled={busy || code.length!==6}>{busy?'Verifying…':'Verify authenticator'}</button></>}
        </> : <>
          <span className="mfa-status">STEP 1 / CONNECT APP</span><h2>ADD AUTHENTICATOR</h2>
          <p>Start setup to generate a private QR code. Scan it with Google Authenticator, then verify the 6-digit code.</p>
          {!factor && <button className="button primary" onClick={startSetup} disabled={busy}>{busy?'Preparing…':'Generate secure QR code'}</button>}
          {qr && <div className="mfa-qr"><img src={qr} alt="Private authenticator setup QR code"/></div>}
          {secret && <div className="mfa-secret"><small>MANUAL SETUP KEY — KEEP PRIVATE</small><code>{secret}</code></div>}
          {factor && <><label className="mfa-code-label">6-DIGIT CODE<input inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={e=>setCode(e.target.value.replace(/\\D/g,'').slice(0,6))} placeholder="000000"/></label><button className="button primary" onClick={verify} disabled={busy || code.length!==6}>{busy?'Verifying…':'Verify and enable MFA'}</button></>}
        </>}
        {error && <p className="mfa-feedback error" role="alert">{error}</p>}
        {message && <p className="mfa-feedback" role="status">{message}</p>}
      </section>}
    <div className="mfa-safety"><b>IMPORTANT</b><p>Never share your QR code, setup key, authenticator code or recovery codes with anyone—including support. Keep your phone time set automatically.</p></div>
    <Link className="button secondary" to="/admin/tournaments">← Back to tournament review</Link>
  </main>;
}
