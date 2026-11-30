export const CYBER_OPEN_SETTINGS_SECTION_EVENT = 'cyber-open-settings-section';

let pendingSettingsSection: string | null = null;

export function extractSettingsSectionFromDetail(detail: unknown): string {
  if (typeof detail === 'string') return detail.trim();
  if (detail && typeof detail === 'object' && typeof (detail as { section?: unknown }).section === 'string') {
    return (detail as { section: string }).section.trim();
  }
  return '';
}

export function setPendingSettingsSection(section: string): void {
  const normalized = section.trim();
  if (!normalized) return;
  pendingSettingsSection = normalized;
}

export function consumePendingSettingsSection(): string | null {
  const next = pendingSettingsSection;
  pendingSettingsSection = null;
  return next;
}

export function clearPendingSettingsSection(): void {
  pendingSettingsSection = null;
}

export function dispatchOpenSettingsSection(section: string): void {
  const normalized = section.trim();
  if (!normalized) return;
  setPendingSettingsSection(normalized);
  if (typeof window !== 'undefined' && typeof CustomEvent !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent(CYBER_OPEN_SETTINGS_SECTION_EVENT, {
        detail: { section: normalized },
      })
    );
  }
}
