export type TaskStatus =
  | 'pending'
  | 'normalizing'
  | 'planning'
  | 'running'
  | 'completed'
  | 'failed';

export interface TaskStage {
  name: string;
  status: 'pending' | 'running' | 'completed' | 'failed';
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
  leftSize?: number;
  rightSize?: number;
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
  timing?: TimingDetail;
}

export interface CreateTaskRequest {
  leftFile: string;
  rightFile: string;
  keyColumns: string[];
  labelColumn?: string;
  operation?: 'intersect' | 'union' | 'union-count' | 'match';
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
  pythonVersion?: string;
  engines: {
    volepsi: boolean;
    apsi: boolean;
    secretflow: boolean;
    local: boolean;
  };
  disk?: {
    total: number;
    free: number;
  };
}

export interface FilePreview {
  filename: string;
  contentType: 'json' | 'text';
  content: unknown;
  raw: string;
  size: number;
}
