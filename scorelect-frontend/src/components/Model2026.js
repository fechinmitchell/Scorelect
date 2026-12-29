// Model2026.js
// -----------------------------------------------------------------------------
// Client-side GAA xP (points) and xG (goals) model.
//
// The coefficients in ./gaa_model_coefficients.json are written by
// train_model.py. engineerFeatures() below MUST stay in step with
// train_model.py::engineer. After changing either one, run:
//   python train_model.py gaa_shots_clean.json --check Model2026.js
//
// Public API (unchanged):
//   useCalibrationModel()  -> { calibrationModel, loading }
//   calculateXP(shot)      -> chance of scoring a point attempt, 0 to 1
//   calculateXG(shot)      -> chance of scoring a goal attempt, 0 to 1
// The old distanceMeters and calibrationModel arguments are ignored, so existing
// calls still work. Saved xPoints / xGoals on a shot are also ignored: they may
// come from an older model.
//
// Optional shot fields:
//   level          'county' or 'club'. If missing, worked out from shot.team.
//   windDirection  'with', 'against' or 'across', for the team taking the shot.
//   windStrength   0 to 3. Missing wind counts as no wind; 'across' has no effect.
// -----------------------------------------------------------------------------

import MODEL from './gaa_model_coefficients.json';

const { midlineX, goalX, goalY, goalWidth, fromPlay, countyTeams } = MODEL.meta;

const clean = (value) => String(value ?? '').trim().toLowerCase();
const flag = (condition) => (condition ? 1 : 0);
const degrees = (radians) => (radians * 180) / Math.PI;

const isPenalty = (shot) => clean(shot?.action).startsWith('pen');

export function isGoalAttempt(shot) {
  return isPenalty(shot) || clean(shot?.action).includes('goal');
}

function pressureValue(pressure) {
  const p = clean(pressure);
  if (p === 'y' || p === 'yes') return 1;
  return parseFloat(p) || 0;
}

function isClub(shot) {
  const level = clean(shot.level);
  if (level) return level === 'club';
  const team = clean(shot.team);
  return team !== '' && !countyTeams.includes(team);
}

// +3 (strong wind behind) to -3 (strong wind against).
function windValue(shot) {
  const sign = { with: 1, against: -1 }[clean(shot.windDirection)] || 0;
  const strength = Math.min(Math.max(parseFloat(shot.windStrength) || 0, 0), 3);
  return sign * strength;
}

// ---- Features (mirrors train_model.py::engineer) -----------------------------

function engineerFeatures(shot) {
  // Flip y once, then rotate shots at the left-hand goal so all attack goalX.
  let x = parseFloat(shot.x) || 0;
  let y = 2 * goalY - (parseFloat(shot.y) || 0);
  if (x <= midlineX) {
    x = 2 * midlineX - x;
    y = 2 * goalY - y;
  }
  const dx = goalX - x;
  const dy = Math.abs(goalY - y);

  const foot = clean(shot.foot);
  let position = clean(shot.position);
  if (position === 'midfield') position = 'midfielder';

  const distance = Math.hypot(dx, dy);
  const angle = degrees(Math.atan2(dy, dx)); // 0 = straight in front, same for both sides
  const placed = flag(!isGoalAttempt(shot) && !fromPlay.includes(clean(shot.action)));
  const pressure = placed ? 0 : pressureValue(shot.pressure);
  const preferred = flag((y < goalY && foot === 'right') || (y > goalY && foot === 'left'));

  return {
    distance,
    angle,
    goal_view: degrees(Math.atan2(dy + goalWidth / 2, dx) - Math.atan2(dy - goalWidth / 2, dx)),
    pressure,
    placed,
    club: flag(isClub(shot)),
    pos_forward: flag(position === 'forward'),
    pos_goalkeeper: flag(position === 'goalkeeper'),
    pos_midfielder: flag(position === 'midfielder'),
    foot_left: flag(foot === 'left'),
    foot_right: flag(foot === 'right'),
    hand: flag(foot === 'hand'),
    preferred_side_play: preferred * (1 - placed),
    preferred_side_placed: preferred * placed,
    angle_x_distance: angle * distance,
    pressure_x_distance: pressure * distance,
    placed_x_distance: placed * distance,
    placed_x_angle: placed * angle,
    wind_x_distance: windValue(shot) * distance,
  };
}

function predict(model, features) {
  const logit = model.features.reduce(
    (sum, name, i) => sum + ((features[name] - model.mean[i]) / model.scale[i]) * model.coef[i],
    model.intercept
  );
  return 1 / (1 + Math.exp(-logit));
}

// ---- Public API --------------------------------------------------------------

// The model is bundled, so nothing loads. The hook shape is kept for existing components.
export function useCalibrationModel() {
  return { calibrationModel: MODEL, loading: false };
}

export function calculateXP(shot) {
  return predict(MODEL.points, engineerFeatures(shot || {}));
}

// Every penalty gets the same fixed value, whether scored or missed.
export function calculateXG(shot) {
  if (isPenalty(shot)) return MODEL.penaltyXG;
  return predict(MODEL.goals, engineerFeatures(shot || {}));
}

// Team Data and Team Details read Shot_Distance (metres) from here, so keep that name.
export function _engineerFeatures(shot) {
  const features = engineerFeatures(shot || {});
  return { ...features, Shot_Distance: features.distance };
}
