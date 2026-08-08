export type TaskStatus =
  | 'pending'
  | 'normalizing'
  | 'planning'
  | 'running'
  | 'completed'
  | 'failed';

export interface TaskStage {
  name: string;
  status: 'pending' | 'running' | 'done' | 'completed' | 'failed';
  duration?: number;
  log?: string;
}

export interface TimingDetail {
  protocol?: number;
  normalize_left?: number;
  normalize_right?: number;
  plan?: number;
  run?: number;
  report?: number;
  bytes_sent?: number;
  bytes_received?: number;
}

export interface TaskOutputFile {
  name: string;
  path: string;
  size?: number;
}

export interface TaskSummary {
  taskId: string;
  status: TaskStatus;
  createdAt: string;
  completedAt?: string;
  engine?: string;
  operation?: 'intersect' | 'intersection' | 'union' | 'union-count' | 'match' | 'matching';
  recommendedEngine?: string;
  recommendationReason?: string;
  leftSize?: number;
  rightSize?: number;
  intersectionSize?: number;
  unionSize?: number;
  matchSize?: number;
  duration?: number;
  role?: string;
}

export interface TaskDetail extends TaskSummary {
  leftFile?: string;
  rightFile?: string;
  keyColumns?: string[];
  labelColumn?: string;
  peerCount?: number;
  host?: string;
  port?: number;
  error?: string;
  stages: TaskStage[];
  outputFiles: TaskOutputFile[];
  intersectionSize?: number;
  unionSize?: number;
  matchSize?: number;
  timing?: TimingDetail;
}

export interface CreateTaskRequest {
  leftFile: string;
  rightFile: string;
  keyColumns: string[];
  labelColumn?: string;
  operation?: 'intersect' | 'intersection' | 'union' | 'union-count' | 'match' | 'matching';
  engine?: 'auto' | 'volepsi' | 'apsi' | 'local' | 'balanced-volepsi' | 'unbalanced-apsi' | 'ecdh' | 'kkrt' | 'rr22';
  peerCount?: number;
  role?: 'sender' | 'receiver';
  host?: string;
  port?: number;
  autoPeer?: boolean;
  params?: Record<string, string>;
}

export interface CreateTaskResponse {
  taskId: string;
  status: string;
}

export interface ProtocolRecommendation {
  engine: string;
  mode: string;
  score: number;
  reason: string;
  caveats: string[];
}

export interface RecommendationResponse {
  leftCount: number;
  rightCount: number;
  operation: CreateTaskRequest['operation'];
  recommended?: ProtocolRecommendation;
  recommendations: ProtocolRecommendation[];
}

export interface AppConfig {
  router: {
    balanced_ratio: number;
    unbalanced_ratio: number;
    apsi_small_side_max: number;
  };
  volepsi: {
    sender_template: string;
    receiver_template: string;
  };
  apsi: {
    sender_template: string;
    receiver_template: string;
    params_dir: string;
  };
}

export interface SystemStatus {
  python?: { available: boolean; path?: string | null; version?: string | null };
  adaptive_psi?: { available: boolean };
  configs?: { default: boolean; runtime: boolean };
  disk?: {
    total: number;
    free: number;
  };
  node?: { version: string; uptime: number };
}

export interface ColumnDetectResponse {
  success: boolean;
  columns?: string[];
  error?: string;
}

export interface FilePreview {
  filename: string;
  contentType: 'json' | 'text';
  content: unknown;
  raw: string;
  size: number;
}
