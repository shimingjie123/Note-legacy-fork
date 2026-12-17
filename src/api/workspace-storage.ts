import { invoke, isTauri } from '@tauri-apps/api/core';
import { request } from './request';

export interface WorkspaceStorageInfo {
  mode: 'default' | 'imported' | 'custom' | 'external';
  databasePath: string;
  workspacePath: string;
  attachmentsPath: string;
  canRelocate: boolean;
}

export interface WorkspaceRelocationResult {
  path: string;
  workspacePath: string;
  attachmentsPath: string;
  noteCount: number;
  attachmentFiles: number;
}

export interface MarkdownMirrorStatus {
  enabled: boolean;
  directory: string | null;
  mirroredCount: number;
  lockedCount: number;
  deletedCount: number;
  lastSyncedAt: number | null;
  warnings?: string[];
}

export async function workspaceStorageInfo(): Promise<WorkspaceStorageInfo> {
  if (!isTauri()) throw new Error('Workspace storage information is only available in the desktop app.');
  return invoke<WorkspaceStorageInfo>('workspace_storage_info');
}

export async function chooseWorkspaceLocation(): Promise<WorkspaceRelocationResult | null> {
  if (!isTauri()) throw new Error('Changing the workspace location is only available in the desktop app.');
  return invoke<WorkspaceRelocationResult | null>('choose_workspace_location');
}

export function markdownMirrorStatus(): Promise<MarkdownMirrorStatus> {
  return request<MarkdownMirrorStatus>('mirror.status');
}

export function configureMarkdownMirror(directory: string | null): Promise<MarkdownMirrorStatus> {
  return request<MarkdownMirrorStatus>('mirror.configure', { directory });
}

export function syncMarkdownMirror(): Promise<MarkdownMirrorStatus> {
  return request<MarkdownMirrorStatus>('mirror.sync');
}