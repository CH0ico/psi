import { create } from 'zustand';
import type { TaskSummary, TaskDetail, CreateTaskRequest, CreateTaskResponse, FilePreview, RecommendationResponse } from '@/types';

interface TaskStore {
  tasks: TaskSummary[];
  currentTask: TaskDetail | null;
  tasksLoading: boolean;
  taskLoading: boolean;
  error: string | null;

  fetchTasks: () => Promise<void>;
  fetchTaskDetail: (taskId: string) => Promise<void>;
  createTask: (data: CreateTaskRequest) => Promise<CreateTaskResponse>;
  fetchTaskLog: (taskId: string) => Promise<string>;
  fetchFilePreview: (taskId: string, filename: string) => Promise<FilePreview>;
  recommendProtocol: (data: Pick<CreateTaskRequest, 'leftFile' | 'rightFile' | 'operation'>) => Promise<RecommendationResponse>;
  deleteTask: (taskId: string) => Promise<void>;
  deleteAllTasks: () => Promise<void>;
  setCurrentTask: (task: TaskDetail | null) => void;
}

export const useTaskStore = create<TaskStore>((set) => ({
  tasks: [],
  currentTask: null,
  tasksLoading: false,
  taskLoading: false,
  error: null,

  fetchTasks: async () => {
    set({ tasksLoading: true, error: null });
    try {
      const res = await fetch('/api/tasks');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      set({ tasks: data.data || data.tasks || data || [], tasksLoading: false });
    } catch (err) {
      set({ error: (err as Error).message, tasksLoading: false, tasks: [] });
    }
  },

  fetchTaskDetail: async (taskId: string) => {
    set({ taskLoading: true, error: null });
    try {
      const res = await fetch(`/api/tasks/${taskId}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      set({ currentTask: data.data || data, taskLoading: false });
    } catch (err) {
      set({ error: (err as Error).message, taskLoading: false, currentTask: null });
    }
  },

  createTask: async (data: CreateTaskRequest) => {
    set({ error: null });
    const res = await fetch('/api/tasks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.error || `HTTP ${res.status}`);
    }
    const result = await res.json();
    return result.data || result;
  },

  fetchTaskLog: async (taskId: string) => {
    const res = await fetch(`/api/tasks/${taskId}/log`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    return data.data || data.log || data.text || '';
  },

  fetchFilePreview: async (taskId: string, filename: string) => {
    const res = await fetch(`/api/tasks/${taskId}/files/${filename}/preview`);
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.error || `HTTP ${res.status}`);
    }
    const data = await res.json();
    return data.data as FilePreview;
  },

  recommendProtocol: async (data) => {
    const res = await fetch('/api/tasks/recommend', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.error || `HTTP ${res.status}`);
    }
    const result = await res.json();
    return result.data as RecommendationResponse;
  },

  deleteTask: async (taskId: string) => {
    set({ error: null });
    const res = await fetch(`/api/tasks/${taskId}`, { method: 'DELETE' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    // Remove from local list
    set((state) => ({
      tasks: state.tasks.filter((t) => t.taskId !== taskId),
      currentTask: state.currentTask?.taskId === taskId ? null : state.currentTask,
    }));
  },

  deleteAllTasks: async () => {
    set({ error: null });
    const res = await fetch('/api/tasks', { method: 'DELETE' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    set({ tasks: [], currentTask: null });
  },

  setCurrentTask: (task) => set({ currentTask: task }),
}));
