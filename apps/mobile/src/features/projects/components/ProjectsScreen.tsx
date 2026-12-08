import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { spacing, typography } from '@ftth/ui-tokens';
import { useAuth } from '../../auth/hooks/AuthProvider';
import { useI18n } from '../../../shared/i18n/I18nProvider';
import { Button } from '../../../shared/ui/Button';
import { Card, IconBadge, Pill, SectionTitle } from '../../../shared/ui/Card';
import { Icon } from '../../../shared/ui/Icon';
import { LanguageSwitcher } from '../../../shared/ui/LanguageSwitcher';
import { useTheme } from '../../../shared/ui/theme';
import { membershipHasNoSites } from '../../sync/model/drawing-picker';
import { homeProjects } from '../model/home-projects';
import { mayReviewProject } from '../../review/model/review-inbox';
import { mayUseFinance } from '../../finance/model/finance';
import { mayManageTeam } from '../../people/model/people';
import { mayReadDrawings } from '../../drawings/model/drawings';
import { mayManageWorkOrder } from '../../work-orders/model/work-orders';

/** First letters of the name, for the round avatar. */
function initialsOf(name: string): string {
  const parts = name
    .replace(/@.*/, '')
    .split(/[\s._-]+/)
    .filter(Boolean);
  return parts
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');
}

/**
 * Home: the projects the user is assigned to, and every project for a platform admin (ADR-073);
 * opening one goes to its CAD screen.
 */
export function ProjectsScreen({
  onOpen,
  onReview,
  onFinance,
  onTeam,
  onDrawings,
  onWorkOrder,
  onAdmin,
}: {
  onOpen: (projectId: string) => void;
  /** «مراجعة الشغل» (ADR-073 step 2): shown on a project the user may review. */
  onReview?: ((projectId: string) => void) | undefined;
  /** «المستخلصات والحصر» (ADR-074 part 2): shown to a platform admin or the project's admin / PM. */
  onFinance?: ((projectId: string) => void) | undefined;
  /** «فريق المشروع» (ADR-074 part 3-A): a platform admin or the project's admin / PM. */
  onTeam?: ((projectId: string) => void) | undefined;
  /** «الرسومات» (ADR-074 part 5-A): whoever reads the drawings (admin, PM, QC). */
  onDrawings?: ((projectId: string) => void) | undefined;
  /** «أمر التكليف» (ADR-075): whoever may write work orders (platform admin, admin, PM). */
  onWorkOrder?: ((projectId: string) => void) | undefined;
  /** «الإدارة» (ADR-074 part 3): users and contractors, platform admin only. */
  onAdmin?: (() => void) | undefined;
}) {
  const { t, locale } = useI18n();
  const theme = useTheme();
  const { me, logout } = useAuth();
  const name = me?.displayName ?? '';
  const forward = locale === 'ar' ? 'chevronBack' : 'chevronForward';
  const cards = me ? homeProjects(me) : [];
  return (
    <ScrollView style={{ backgroundColor: theme.canvas }} contentContainerStyle={styles.content}>
      <View style={[styles.header, { backgroundColor: theme.brand }]}>
        <View style={[styles.avatar, { backgroundColor: theme.brandContrast }]}>
          <Text style={[styles.initials, { color: theme.brand }]}>{initialsOf(name) || '•'}</Text>
        </View>
        <View style={styles.headerText}>
          <Text style={[styles.title, { color: theme.brandContrast }]} numberOfLines={2}>
            {t('auth.welcome', { name })}
          </Text>
        </View>
      </View>

      <View style={styles.body}>
        {onAdmin && me?.isAdmin ? (
          <Button
            variant="secondary"
            icon="lock"
            label={t('admin.title')}
            onPress={onAdmin}
            testID="open-admin"
          />
        ) : null}
        <SectionTitle>{t('field.chooseProject')}</SectionTitle>
        {cards.length > 0 ? (
          cards.map((membership) => (
            <Card
              key={`${membership.projectId}-${membership.role}`}
              onPress={() => onOpen(membership.projectId)}
              testID={`project-${membership.projectId}`}
              accessibilityLabel={membership.projectName}
            >
              <View style={styles.projectRow}>
                <IconBadge name="map" />
                <View style={styles.projectText}>
                  <Text style={[styles.projectName, { color: theme.text }]}>
                    {membership.projectName}
                  </Text>
                  <Pill label={t(`roles.${membership.role}`)} tone="brand" icon="user" />
                </View>
                <Icon name={forward} size={22} color={theme.muted} />
              </View>
              {membershipHasNoSites(membership) ? (
                <View style={[styles.warning, { backgroundColor: theme.warningSoft }]}>
                  <Icon name="alert" size={18} color={theme.warning} />
                  <Text
                    style={[styles.warningText, { color: theme.warning }]}
                    testID={`no-sites-${membership.projectId}`}
                  >
                    {t('mobileSites.noSites')}
                  </Text>
                </View>
              ) : null}
              {onReview && me && mayReviewProject(me, membership.projectId) ? (
                <Button
                  variant="secondary"
                  icon="checkCircle"
                  label={t('mobileReview.open')}
                  onPress={() => onReview(membership.projectId)}
                  testID={`review-${membership.projectId}`}
                />
              ) : null}
              {onWorkOrder && me && mayManageWorkOrder(me, membership.projectId) ? (
                <Button
                  variant="secondary"
                  icon="list"
                  label={t('workOrders.singleTitle')}
                  onPress={() => onWorkOrder(membership.projectId)}
                  testID={`work-order-${membership.projectId}`}
                />
              ) : null}
              {onFinance && me && mayUseFinance(me, membership.projectId) ? (
                <Button
                  variant="secondary"
                  icon="list"
                  label={t('mobileFinance.open')}
                  onPress={() => onFinance(membership.projectId)}
                  testID={`finance-${membership.projectId}`}
                />
              ) : null}
              {onDrawings && me && mayReadDrawings(me, membership.projectId) ? (
                <Button
                  variant="secondary"
                  icon="layers"
                  label={t('mobileDrawings.open')}
                  onPress={() => onDrawings(membership.projectId)}
                  testID={`drawings-${membership.projectId}`}
                />
              ) : null}
              {onTeam && me && mayManageTeam(me, membership.projectId) ? (
                <Button
                  variant="secondary"
                  icon="user"
                  label={t('mobilePeople.teamTitle')}
                  onPress={() => onTeam(membership.projectId)}
                  testID={`team-${membership.projectId}`}
                />
              ) : null}
            </Card>
          ))
        ) : (
          <Card>
            <Text style={{ color: theme.muted }}>{t('auth.noMemberships')}</Text>
          </Card>
        )}

        <Card style={styles.settings}>
          <LanguageSwitcher />
        </Card>
        <Button
          variant="outline"
          icon="logout"
          label={t('common.logout')}
          onPress={() => void logout()}
        />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { paddingBottom: spacing.xxl },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.xxl,
    paddingBottom: spacing.xl,
    borderBottomLeftRadius: 28,
    borderBottomRightRadius: 28,
  },
  avatar: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
  },
  initials: { fontSize: typography.size.lg, fontWeight: '800', writingDirection: 'ltr' },
  headerText: { flex: 1 },
  title: { fontSize: typography.size.xl, fontWeight: '800' },
  body: { padding: spacing.lg, gap: spacing.md },
  projectRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  projectText: { flex: 1, gap: spacing.xs + 2 },
  projectName: { fontSize: typography.size.lg, fontWeight: '800' },
  warning: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    borderRadius: 12,
    padding: spacing.sm + 2,
  },
  warningText: { flex: 1, fontWeight: '600' },
  settings: { marginTop: spacing.sm },
});
