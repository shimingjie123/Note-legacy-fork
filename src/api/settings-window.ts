import { invoke, isTauri } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';

export function isSettingsWindow(): boolean {
  return isTauri() && getCurrentWindow().label === 'settings';
}

export function openSettingsWindow(title: string, tab?: number): Promise<void> {
  return invoke('open_settings_window', { title, tab: tab ?? null });
}

/** Reads the tab requested while this Settings window was being created (one-shot). */
export function takeSettingsTab(): Promise<number | null> {
  return invoke('take_settings_tab');
}

export function setSettingsImportFolder(folderId?: string): Promise<void> {
  return invoke('set_settings_import_folder', { folderId: folderId ?? null });
}

export function getSettingsImportFolder(): Promise<string | null> {
  return invoke('get_settings_import_folder');
}
