import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { spacing, typography } from '@ftth/ui-tokens';
import type { CadFileSummary, SiteDrawingsResponse } from '@ftth/shared';
import { useI18n } from '../../../shared/i18n/I18nProvider';
import { Button } from '../../../shared/ui/Button';
import { Card, SectionTitle } from '../../../shared/ui/Card';
import { Icon, type IconName } from '../../../shared/ui/Icon';
import { ScreenHeader } from '../../../shared/ui/ScreenHeader';
import { useTheme } from '../../../shared/ui/theme';
import { filesById } from '../../drawings/model/drawings';
import { nextLine } from '../../drawings/model/site-next';
import { siteProgress } from '../../drawings/model/site-steps';
import type { ProjectSection } from '../model/project-sections';

const ICONS: Record<ProjectSection, IconName> = {
  map: 'pin',
  drawings: 'layers',
  review: 'checkCircle',
  crossConnection: 'route',
  workOrder: 'list',
  finance: 'money',
  team: 'users',
};

/** What the project page needs to say «مستنيك دلوقتي» about the drawings. */
export interface DrawingsSnapshot {
  drawings: SiteDrawingsResponse;
  files: readonly CadFileSummary[];
}

/**
 * The project page (owner's UX round, 2026-12-12): every section the user may open, as tiles
 * with one line each, and on top the one thing that waits for him in the drawings.
 */
export function ProjectScreen({
  projectName,
  sections,
  onBack,
  onOpen,
  loadDrawings,
  refreshKey = 0,
}: {
  projectName: string;
  sections: readonly ProjectSection[];
  onBack: () => void;
  onOpen: (section: ProjectSection) => void;
  /** Given to whoever reads the drawings; a failure just hides the card. */
  loadDrawings?: (() => Promise<DrawingsSnapshot>) | undefined;
  /**
   * Changes when the page comes back into view (useReturnCount): the drawings are read again, so
   * «مستنيك دلوقتي» follows what was done in the screens opened from it.
   */
  refreshKey?: number;
}) {
  const { t } = useI18n();
  const theme = useTheme();
  const [waiting, setWaiting] = useState<string | null>(null);

  useEffect(() => {
    if (!loadDrawings) return undefined;
    let live = true;
    loadDrawings()
      .then(({ drawings, files }) => {
        const byId = filesById(files);
        for (const site of drawings.sites) {
          const progress = siteProgress(site.drawings, byId, false);
          if (progress.step === 'done' || progress.waiting) continue;
          if (live) {
            setWaiting(
              t('mobileUx.project.siteNext', {
                site: site.name,
                action: nextLine(progress, site.drawings, t),
              }),
            );
          }
          return;
        }
        if (live) setWaiting(null);
      })
      .catch(() => {
        if (live) setWaiting(null);
      });
    return () => {
      live = false;
    };
  }, [loadDrawings, refreshKey, t]);

  return (
    <View style={[styles.root, { backgroundColor: theme.canvas }]}>
      <ScreenHeader
        title={projectName}
        onBack={onBack}
        crumbs={[{ label: t('mobileUx.tabs.projects'), onPress: onBack }, { label: projectName }]}
      />
      <ScrollView contentContainerStyle={styles.content}>
        {waiting && sections.includes('drawings') ? (
          <Card
            style={{ backgroundColor: theme.brandSoft, borderColor: theme.brand }}
            testID="project-waiting"
          >
            <Text style={{ color: theme.muted, fontWeight: '700' }}>
              {t('mobileUx.project.waiting')}
            </Text>
            <Text style={[styles.waiting, { color: theme.text }]}>{waiting}</Text>
            <Button
              label={t('mobileUx.project.openDrawings')}
              onPress={() => onOpen('drawings')}
              testID="project-waiting-open"
            />
          </Card>
        ) : null}
        <SectionTitle>{t('mobileUx.project.sections')}</SectionTitle>
        <View style={styles.tiles}>
          {sections.map((section) => (
            <Card
              key={section}
              style={styles.tile}
              onPress={() => onOpen(section)}
              accessibilityLabel={t(`mobileUx.project.${section}`)}
              testID={`section-${section}`}
            >
              <Icon name={ICONS[section]} size={26} color={theme.dark ? theme.text : theme.brand} />
              <Text style={[styles.tileTitle, { color: theme.text }]}>
                {t(`mobileUx.project.${section}`)}
              </Text>
              <Text style={{ color: theme.muted, fontSize: typography.size.sm }}>
                {t(`mobileUx.project.${section}Hint`)}
              </Text>
            </Card>
          ))}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xxl },
  waiting: { fontSize: typography.size.lg, fontWeight: '800' },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  tile: { flexBasis: '46%', flexGrow: 1, gap: spacing.xs },
  tileTitle: { fontSize: typography.size.md, fontWeight: '800' },
});
