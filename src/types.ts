export interface User {
  id: number;
  name: string;
  email: string;
}

export interface CodeIssue {
  line: number;
  type: 'bug' | 'security' | 'style' | 'performance';
  severity: 'low' | 'medium' | 'high';
  message: string;
  suggestion: string;
  refactoredCode?: string;
}

export interface ReviewResult {
  summary: string;
  issues: CodeIssue[];
  overallScore: number;
}

export interface ReviewOptions {
  autoFix: boolean;
  deepDebug: boolean;
}

export interface FileData {
  id: string;
  name: string;
  content: string;
  language: string;
  review?: ReviewResult;
  reviewMode?: 'analyze' | 'debug';
  reviewError?: string;
  selectedIssue?: CodeIssue;
  isAnalyzing?: boolean;
  isDebugging?: boolean;
}
