import { getSecureValue, setSecureValue } from '../../../shared/storage/secure-kv';
import { PROJECT_SECTIONS, type ProjectSection } from './project-sections';

/** Where the user last went, for «كمّل من مكان ما وقفت» on the home screen. */
export interface LastPlace {
  projectId: string;
  section: ProjectSection;
}

const KEY = 'ftth.lastPlace';

export function parseLastPlace(raw: string | null): LastPlace | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<LastPlace>;
    if (typeof value.projectId !== 'string') return null;
    if (!(PROJECT_SECTIONS as readonly unknown[]).includes(value.section)) return null;
    return { projectId: value.projectId, section: value.section as ProjectSection };
  } catch {
    return null;
  }
}

export const readLastPlace = async (): Promise<LastPlace | null> =>
  parseLastPlace(await getSecureValue(KEY).catch(() => null));

export const rememberPlace = (place: LastPlace): void => {
  void setSecureValue(KEY, JSON.stringify(place)).catch(() => undefined);
};
