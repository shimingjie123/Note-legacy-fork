import { invoke, isTauri } from '@tauri-apps/api/core';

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
  /** Whether the previous workspace database and attachments were removed. */
  oldWorkspaceRemoved?: boolean;
  oldWorkspacePath?: string;
  cleanupWarning?: string;
}

export async function workspaceStorageInfo(): Promise<WorkspaceStorageInfo> {
  if (!isTauri()) throw new Error('Workspace storage information is only available in the desktop app.');
  return invoke<WorkspaceStorageInfo>('workspace_storage_info');
}

export async function chooseWorkspaceLocation(): Promise<WorkspaceRelocationResult | null> {
  if (!isTauri()) throw new Error('Changing the workspace location is only available in the desktop app.');
  return invoke<WorkspaceRelocationResult | null>('choose_workspace_location');
}