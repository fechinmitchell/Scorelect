// src/ClubSetup.js
// The analyst sets up their club or county team and picks a plan.
import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Swal from 'sweetalert2';
import { useClub } from './components/ClubContext';
import {
  CLUB_PRICE_EUR, ANALYST_LIMIT, FREE_LIMITS, COUNTIES, TEAM_OPTIONS, STRIPE_CLUB_LINK,
  createClub, initials,
} from './components/clubs';
import useIsPhone from './components/useIsPhone';
import './Club.css';

const SWAL = { background: '#1a1a2e', color: '#ffffff', confirmButtonColor: '#8b5cf6' };

export default function ClubSetup() {
  const navigate = useNavigate();
  const isPhone = useIsPhone();
  const { user, refresh } = useClub();

  const [type, setType] = useState('club');
  const [name, setName] = useState('');
  const [county, setCounty] = useState('');
  const [colours, setColours] = useState(['#2f8f4e', '#f4f4f4']);
  const [teams, setTeams] = useState(['Senior Football']);
  const [otherOn, setOtherOn] = useState(false);
  const [otherText, setOtherText] = useState('');
  const [plan, setPlan] = useState('club');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const toggleTeam = (t) => setTeams((list) => (list.includes(t) ? list.filter((x) => x !== t) : [...list, t]));
  const customTeams = teams.filter((t) => !TEAM_OPTIONS.includes(t));
  const addOther = () => {
    const t = otherText.trim();
    if (!t) return;
    if (!teams.includes(t)) setTeams((list) => [...list, t]);
    setOtherText('');
  };

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    if (plan === 'free') { navigate('/'); return; }
    if (!user) { navigate('/signin'); return; }
    if (!name.trim()) { setError(type === 'county' ? 'Enter the county team\'s name.' : 'Enter your club\'s name.'); return; }
    const allTeams = otherOn && otherText.trim() && !teams.includes(otherText.trim()) ? [...teams, otherText.trim()] : teams;
    if (!allTeams.length) { setError('Pick at least one team.'); return; }
    setSaving(true);
    try {
      const club = await createClub(user, { type, name, county, colours, teams: allTeams, plan });
      await refresh();
      if (STRIPE_CLUB_LINK) {
        const url = `${STRIPE_CLUB_LINK}?client_reference_id=${encodeURIComponent(club.id)}${user.email ? `&prefilled_email=${encodeURIComponent(user.email)}` : ''}`;
        window.location.href = url;
        return;
      }
      await Swal.fire({
        title: `${club.name} is set up`,
        html: 'You\'re on a free 30-day trial while payments are being set up.<br/>Next, invite your panel.',
        icon: 'success',
        confirmButtonText: 'Invite my panel',
        ...SWAL,
      });
      navigate('/club');
    } catch (err) {
      console.error(err);
      setError(err.message || 'Could not create the club. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const displayName = name.trim() || (type === 'county' ? 'Your county team' : 'Your club');
  const shownTeams = [...teams, ...(otherOn && otherText.trim() ? [otherText.trim()] : [])];

  return (
    <div className={`cl-page ${isPhone ? 'is-phone' : ''}`}>
      <header className="cl-header">
        <h1 className="cl-title">Set up your club</h1>
        {!isPhone && <p className="cl-muted">You'll be the owner. Your players and coaches join for free.</p>}
      </header>

      <form className="cl-setup" onSubmit={submit}>
        <section className="cl-setup-main">
          <fieldset className="cl-choice">
            <legend>This account is for a</legend>
            {[['club', 'Club', 'e.g. Bective GAA'], ['county', 'County team', 'e.g. Meath Senior Footballers']].map(([v, l, eg]) => (
              <label key={v} className={`cl-radio-card ${type === v ? 'is-on' : ''}`}>
                <input type="radio" name="type" value={v} checked={type === v} onChange={() => setType(v)} />
                <i aria-hidden="true" />
                <span><strong>{l}</strong><small>{eg}</small></span>
              </label>
            ))}
          </fieldset>

          <div className="cl-two">
            <label className="cl-field">
              <span>{type === 'county' ? 'County team name' : 'Club name'}</span>
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder={type === 'county' ? 'Meath Senior Footballers' : 'Bective GAA'} maxLength={60} required />
            </label>
            <label className="cl-field">
              <span>County</span>
              <select value={county} onChange={(e) => setCounty(e.target.value)}>
                <option value="">Choose…</option>
                {COUNTIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </label>
          </div>

          <div className="cl-field">
            <span>Colours <small className="cl-muted">used for your team on shot maps and charts</small></span>
            <div className="cl-colours">
              {colours.map((c, i) => (
                <label key={i} className="cl-swatch" style={{ background: c }}>
                  <span className="cl-visually-hidden">{i === 0 ? 'Main colour' : 'Second colour'}</span>
                  <input type="color" value={c} onChange={(e) => setColours((list) => list.map((x, j) => (j === i ? e.target.value : x)))} />
                </label>
              ))}
            </div>
          </div>

          <div className="cl-field">
            <span>Which teams will you tag? <small className="cl-muted">(add more later)</small></span>
            <div className="cl-chips">
              {TEAM_OPTIONS.map((t) => (
                <button key={t} type="button" className={`cl-chip ${teams.includes(t) ? 'is-on' : ''}`} onClick={() => toggleTeam(t)} aria-pressed={teams.includes(t)}>
                  {teams.includes(t) ? '✓' : '+'} {t}
                </button>
              ))}
              {customTeams.map((t) => (
                <button key={t} type="button" className="cl-chip is-on" onClick={() => toggleTeam(t)} aria-label={`Remove ${t}`}>✓ {t} <b aria-hidden="true">×</b></button>
              ))}
              <button type="button" className={`cl-chip ${otherOn ? 'is-on' : ''}`} onClick={() => setOtherOn((v) => !v)} aria-pressed={otherOn}>
                {otherOn ? '✓' : '+'} Other
              </button>
            </div>
            {otherOn && (
              <div className="cl-other">
                <input value={otherText} onChange={(e) => setOtherText(e.target.value)} placeholder="e.g. Hurling" aria-label="Other team" maxLength={40}
                  onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addOther(); } }} />
                <button type="button" className="cl-btn" onClick={addOther} disabled={!otherText.trim()}>Add team</button>
              </div>
            )}
          </div>

          <div className="cl-preview">
            <span className="cl-crest" style={{ background: colours[0], color: colours[1] }}>{initials(displayName)}</span>
            <span>
              <strong>{displayName}{county ? ` · ${county}` : ''}</strong>
              <small className="cl-muted">{shownTeams.length ? shownTeams.join(', ') : 'No teams yet'} · you are the Owner</small>
            </span>
          </div>
        </section>

        <section className="cl-setup-plans">
          <span className="cl-label">Choose a plan</span>
          <label className={`cl-plan ${plan === 'club' ? 'is-on' : ''}`}>
            <input type="radio" name="plan" value="club" checked={plan === 'club'} onChange={() => setPlan('club')} />
            <span className="cl-plan-top">
              <strong>Club</strong>
              <span className="cl-tag">Recommended</span>
              <span className="cl-spacer" />
              <b>€{CLUB_PRICE_EUR}</b><small className="cl-muted">/ year</small>
            </span>
            <small>For a club or county panel. You run it; everyone else joins free.</small>
            <ul>
              <li>You + {ANALYST_LIMIT - 1} more analysts</li>
              <li>Unlimited players & coaches</li>
              <li>Unlimited games and teams</li>
              <li>Reports and downloads</li>
              <li>Invite link and club code</li>
              <li>Players can star players to follow</li>
            </ul>
          </label>
          <label className={`cl-plan ${plan === 'free' ? 'is-on' : ''}`}>
            <input type="radio" name="plan" value="free" checked={plan === 'free'} onChange={() => setPlan('free')} />
            <span className="cl-plan-top">
              <strong>Free</strong>
              <span className="cl-spacer" />
              <b>€0</b>
            </span>
            <small>Try it on your own matches first.</small>
            <ul>
              <li>Tag and analyse</li>
              <li>Save {FREE_LIMITS.games} games</li>
              <li>{FREE_LIMITS.downloads} download</li>
              <li className="is-no">No players, coaches or extra analysts</li>
            </ul>
          </label>

          {error && <div className="cl-alert is-error" role="alert">{error}</div>}
          <button type="submit" className="cl-btn cl-btn-primary cl-btn-block" disabled={saving}>
            {saving ? 'Setting up…' : plan === 'free' ? 'Continue on Free' : STRIPE_CLUB_LINK ? 'Create club and pay' : 'Create club'}
          </button>
          <small className="cl-muted cl-center">Start on Free and upgrade any time; your games come with you.</small>
        </section>
      </form>
    </div>
  );
}