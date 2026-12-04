import { Check, GitCompareArrows, Loader2 } from 'lucide-react';
import type { CodeIssue, FileData } from '../types';

interface ReviewPanelProps {
  file?: FileData;
  onPreviewRefactor: (issue: CodeIssue) => void;
}

export function ReviewPanel({ file, onPreviewRefactor }: ReviewPanelProps) {
  const review = file?.review;
  const isReviewing = file?.isAnalyzing || file?.isDebugging;

  return (
    <aside className="findings-pane" aria-labelledby="findings-title">
      <div className="pane-heading">
        <h2 id="findings-title">Findings</h2>
        {review && !isReviewing && <span className="findings-count" aria-label={`${review.issues.length} findings`}>{review.issues.length}</span>}
      </div>
      <div className="findings-body">
        {file?.reviewError && <p className="notice-error" role="alert">{file.reviewError}</p>}
        {isReviewing ? (
          <p className="findings-status" role="status"><Loader2 size={16} className="spinner" aria-hidden="true" />Reviewing file…</p>
        ) : review ? (
          <>
            <div className="review-overview">
              <div className="review-score"><span>{file.reviewMode === 'debug' ? 'Debug score' : 'Review score'}</span><span><strong>{review.overallScore}</strong><span className="score-scale"> / 100</span></span></div>
              <meter className="score-meter" min={0} max={100} low={60} high={80} optimum={100} value={review.overallScore} aria-label="Review score" />
              <p>{review.summary}</p>
            </div>
            {review.issues.length > 0 ? (
              <ul className="finding-list">
                {review.issues.map((issue, index) => (
                  <li className="finding" key={index}>
                    <div className="finding-meta">
                      <span className="severity" data-severity={issue.severity}>{issue.severity}</span>
                      <span className="finding-type">{issue.type}</span>
                      <span className="finding-line">Line {issue.line}</span>
                    </div>
                    <h3>{issue.message}</h3>
                    <p>{issue.suggestion}</p>
                    {issue.refactoredCode !== undefined && (
                      <button className="text-button" onClick={() => onPreviewRefactor(issue)} aria-controls="editor-content">
                        <GitCompareArrows size={15} aria-hidden="true" />View diff
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            ) : <p className="findings-status"><Check size={16} aria-hidden="true" />No findings in this review.</p>}
          </>
        ) : !file?.reviewError && (
          <p className="findings-status">{file ? 'Run Analyze or Debug to see findings here.' : 'No reviews yet.'}</p>
        )}
      </div>
    </aside>
  );
}
