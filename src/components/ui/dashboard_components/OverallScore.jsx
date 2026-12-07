import { LoadingDots } from '@/components/ui/LoadingDots.jsx';
import './styles/OverallScore.css';

export default function OverallScore({ scores = [], expectedScoreCount = 8 }) {
  const loading = scores.length < expectedScoreCount;
  const score = scores.length
    ? Math.round(scores.reduce((total, value) => total + value, 0) / scores.length)
    : 0;
  const radius = 52;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference - (score / 100) * circumference;
  const scoreClass = score > 80 ? 'score-green' : score < 40 ? 'score-red' : 'score-orange';

  return (
    <div className={`overall-score${loading ? '' : ` ${scoreClass}`}`} role={loading ? 'status' : 'img'} aria-label={loading ? 'Loading overall score' : `${score}% overall score`}>
      <svg viewBox="0 0 120 120" aria-hidden="true">
        {!loading && <circle
          className="overall-score-progress"
          cx="60"
          cy="60"
          r={radius}
          strokeDasharray={circumference}
          strokeDashoffset={strokeDashoffset}
        />}
      </svg>
      <span>
        {loading ? (
          <b className="overall-score-loading">Loading<LoadingDots /></b>
        ) : (
          <>
            <b>{score}%</b>
            <small>Compliant</small>
          </>
        )}
      </span>
    </div>
  );
}