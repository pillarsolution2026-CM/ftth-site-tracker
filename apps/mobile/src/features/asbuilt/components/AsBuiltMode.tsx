import {
  useEffect,
  useMemo,
  useState,
  type ComponentRef,
  type ReactNode,
  type RefObject,
} from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
  type LayoutChangeEvent,
} from 'react-native';
import { ltr } from '@ftth/i18n';
import { POINT_FEATURE_TYPES, type FeatureType } from '@ftth/shared';
import { cadPalette, minTouchTarget, spacing, typography, type CadMode } from '@ftth/ui-tokens';
import { useI18n } from '../../../shared/i18n/I18nProvider';
import { Button } from '../../../shared/ui/Button';
import { useTheme } from '../../../shared/ui/theme';
import type { Viewport } from '../../cad/model/viewport';
import { useAsBuiltEditor, type AsBuiltDeps } from '../hooks/useAsBuiltEditor';
import { useAsBuiltTouch } from '../hooks/useAsBuiltTouch';
import {
  ALLOWED_SYMBOL_TYPES,
  ASBUILT_TOOLS,
  layerOfAdded,
  layersForType,
  type AsBuiltTool,
} from '../model/editor';
import { buildRenderModel } from '../model/render-model';
import { AsBuiltCanvas } from './AsBuiltCanvas';

interface Props {
  deps: AsBuiltDeps;
  viewport: Viewport | null;
  setViewport: (next: Viewport) => void;
  origin: { x: number; y: number };
  onLayout: (event: LayoutChangeEvent) => void;
  mode: CadMode;
  visible: ReadonlySet<FeatureType>;
  onExit: () => void;
  /** The drawing itself, drawn under the edits (owner 2026-12-20); null without it. */
  underlay?: (viewport: Viewport) => ReactNode;
  /** The drawing area, so the screen can measure where it sits in the window (touches). */
  canvasRef?: RefObject<ComponentRef<typeof View> | null>;
}

/** Glyph per tool: the toolbar never relies on colour alone. */
const TOOL_GLYPH: Record<AsBuiltTool, string> = {
  move: '⇄',
  reshape: '⌇',
  draw: '⌒',
  symbol: '▣',
  label: 'T',
};

/** The CAD screen in As-Built mode: five tools, undo/redo, live length, save and cancel. */
export function AsBuiltMode({
  deps,
  viewport,
  setViewport,
  origin,
  onLayout,
  mode,
  visible,
  onExit,
  underlay,
  canvasRef,
}: Props) {
  const { t } = useI18n();
  const theme = useTheme();
  // A short screen (a browser tab with its bars, ADR-072) keeps most of its height for the drawing.
  const panelMaxHeight = Math.min(
    PANEL_MAX_HEIGHT,
    Math.round(useWindowDimensions().height * 0.35),
  );
  const editor = useAsBuiltEditor(deps);
  const touch = useAsBuiltTouch(editor.handlers, viewport, setViewport, origin);
  const { ui, ctx } = editor;
  const model = useMemo(() => (ctx ? buildRenderModel(ctx, ui) : null), [ctx, ui]);
  const palette = cadPalette[mode];
  const selected = model?.features.find((f) => f.id === ui.selectedId) ?? null;
  const [labelText, setLabelText] = useState('');
  useEffect(() => setLabelText(selected?.text ?? ''), [selected?.id]);

  const errorKey = editor.saveError ?? ui.error;
  const lengthM = editor.lengthM;

  const cancel = () => {
    editor.handlers.reset();
    onExit();
  };

  return (
    <>
      <View style={[styles.tools, { backgroundColor: theme.surface }]} testID="asbuilt-toolbar">
        <ScrollView horizontal contentContainerStyle={styles.toolsRow}>
          {ASBUILT_TOOLS.map((tool) => {
            const active = ui.tool === tool;
            return (
              <Pressable
                key={tool}
                testID={`tool-${tool}`}
                accessibilityRole="button"
                accessibilityLabel={t(`asbuilt.tools.${tool}`)}
                accessibilityState={{ selected: active }}
                onPress={() => editor.handlers.setTool(tool)}
                style={[
                  styles.tool,
                  {
                    borderColor: active ? palette.asbuilt : theme.border,
                    backgroundColor: active ? palette.asbuilt : theme.surfaceAlt,
                  },
                ]}
              >
                <Text
                  style={{ color: active ? palette.background : theme.text, fontWeight: '700' }}
                >
                  {TOOL_GLYPH[tool]} {t(`asbuilt.tools.${tool}`)}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>
      <View ref={canvasRef} style={styles.canvas} onLayout={onLayout} testID="cad-area" {...touch}>
        {viewport && underlay ? underlay(viewport) : null}
        {viewport && model ? (
          <AsBuiltCanvas
            model={model}
            viewport={viewport}
            mode={mode}
            visible={visible}
            overDrawing={!!underlay}
          />
        ) : null}
      </View>
      <ScrollView
        style={[
          styles.panel,
          { backgroundColor: theme.surface, maxHeight: panelMaxHeight },
          theme.shadow,
        ]}
        contentContainerStyle={styles.panelBody}
      >
        <Text style={{ color: theme.text }}>{t(`asbuilt.hints.${ui.tool}`)}</Text>
        <View style={styles.legend}>
          <Text style={{ color: theme.text }}>
            {'┄'} {t('asbuilt.legend.design')}
          </Text>
          <Text style={{ color: palette.asbuilt }}>
            {'●'} {t('asbuilt.legend.approved')}
          </Text>
          <Text style={{ color: palette.asbuiltPending }}>
            {'⏳'} {t('asbuilt.legend.pending')}
          </Text>
        </View>
        {lengthM !== null ? (
          <Text style={[styles.length, { color: theme.text }]} testID="asbuilt-length">
            {t('asbuilt.length', { length: ltr(lengthM.toFixed(2)) })}
          </Text>
        ) : null}
        <Text style={{ color: theme.text }} testID="asbuilt-selected">
          {selected
            ? t('asbuilt.selected', {
                name: `${t(`featureType.${selected.type}`)} ${selected.text ? ltr(selected.text) : ''}`,
              })
            : t('asbuilt.nothingSelected')}
        </Text>

        {ui.tool === 'reshape' ? (
          <Button
            variant="secondary"
            label={t('asbuilt.deleteVertex')}
            disabled={ui.selectedVertex === null}
            onPress={editor.handlers.deleteVertex}
            testID="delete-vertex"
          />
        ) : null}
        {ui.tool === 'draw' ? (
          <Button
            variant="secondary"
            label={`${t('asbuilt.finish')} (${t('asbuilt.vertices', { count: ltr(ui.session.draft.length) })})`}
            disabled={!editor.canFinish}
            onPress={editor.handlers.finish}
            testID="finish-route"
          />
        ) : null}
        {ui.tool === 'symbol' ? (
          <View accessibilityLabel={t('asbuilt.chooseSymbol')} style={styles.row}>
            {POINT_FEATURE_TYPES.filter((type) =>
              (ALLOWED_SYMBOL_TYPES as readonly string[]).includes(type),
            ).map((type) => (
              <Pressable
                key={type}
                testID={`symbol-${type}`}
                accessibilityRole="button"
                accessibilityState={{ selected: ui.symbolType === type }}
                onPress={() => editor.handlers.chooseSymbol(type)}
                style={[
                  styles.tool,
                  {
                    borderColor: ui.symbolType === type ? palette.asbuilt : theme.border,
                    backgroundColor: ui.symbolType === type ? palette.asbuilt : theme.surfaceAlt,
                  },
                ]}
              >
                <Text
                  style={{
                    color: ui.symbolType === type ? palette.background : theme.text,
                    fontWeight: '600',
                  }}
                >
                  {t(`featureType.${type}`)}
                </Text>
              </Pressable>
            ))}
          </View>
        ) : null}
        {ui.tool === 'label' ? (
          <View style={styles.row}>
            <TextInput
              testID="label-input"
              accessibilityLabel={t('asbuilt.labelInput')}
              value={labelText}
              onChangeText={setLabelText}
              editable={selected !== null}
              style={[styles.input, { color: theme.text, borderColor: theme.border }]}
            />
            <Button
              variant="secondary"
              label={t('asbuilt.applyLabel')}
              disabled={selected === null}
              onPress={() => editor.handlers.applyLabel(labelText)}
              testID="apply-label"
            />
          </View>
        ) : null}

        {ctx
          ? ui.session.addedOrder.map((id) => {
              const info = ui.session.added[id];
              const layers = info ? layersForType(ctx, info.featureType) : [];
              if (!info || layers.length < 2) return null;
              const chosen = layerOfAdded(ctx, info.featureType, editor.layerChoice[id]);
              return (
                <View key={id} style={styles.layers} testID={`layers-${id}`}>
                  <Text style={{ color: theme.text, fontWeight: '700' }}>
                    {t('elementChange.layer')} · {t(`featureType.${info.featureType}`)}
                  </Text>
                  {chosen === null ? (
                    <Text style={{ color: theme.danger }}>{t('elementChange.chooseLayer')}</Text>
                  ) : null}
                  <View style={styles.row}>
                    {layers.map((layer) => {
                      const selected = chosen === layer.layer;
                      return (
                        <Pressable
                          key={layer.layer}
                          testID={`layer-${id}-${layer.layer}`}
                          accessibilityRole="radio"
                          accessibilityState={{ selected }}
                          onPress={() => editor.chooseLayer(id, layer.layer)}
                          style={[
                            styles.tool,
                            {
                              borderColor: selected ? palette.asbuilt : theme.border,
                              backgroundColor: selected ? palette.asbuilt : theme.surfaceAlt,
                            },
                          ]}
                        >
                          <Text
                            style={{
                              color: selected ? palette.background : theme.text,
                              fontWeight: '600',
                              writingDirection: 'ltr',
                            }}
                          >
                            {selected ? '✓ ' : ''}
                            {layer.type === 'route' && layer.ways !== null
                              ? t('elementChange.layerRoute', {
                                  layer: layer.layer,
                                  ways: String(layer.ways),
                                })
                              : layer.layer}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
              );
            })
          : null}
        {editor.stale.length > 0 ? (
          <Text accessibilityRole="alert" style={{ color: theme.danger }} testID="asbuilt-stale">
            {'⚠'} {t('asbuilt.errors.STALE_BASE')}
          </Text>
        ) : null}
        {errorKey ? (
          <Text accessibilityRole="alert" style={{ color: theme.danger }} testID="asbuilt-error">
            {'⚠'} {t(`asbuilt.errors.${errorKey}` as 'asbuilt.errors.INVALID_OP')}
          </Text>
        ) : null}
        {editor.savedCount > 0 ? (
          <Text style={{ color: theme.text }} testID="asbuilt-saved">
            {'✓'} {t('asbuilt.saved')}
          </Text>
        ) : null}

        <TextInput
          testID="asbuilt-note"
          accessibilityLabel={t('asbuilt.note')}
          placeholder={t('asbuilt.note')}
          placeholderTextColor={theme.border}
          value={editor.note}
          onChangeText={editor.setNote}
          style={[styles.input, { color: theme.text, borderColor: theme.border }]}
        />
        <View style={styles.row}>
          <Button
            variant="secondary"
            label={t('asbuilt.undo')}
            disabled={!editor.canUndo}
            onPress={editor.handlers.undo}
            testID="asbuilt-undo"
          />
          <Button
            variant="secondary"
            label={t('asbuilt.redo')}
            disabled={!editor.canRedo}
            onPress={editor.handlers.redo}
            testID="asbuilt-redo"
          />
        </View>
        <View style={styles.row}>
          <Button
            label={t('asbuilt.save')}
            busy={editor.saving}
            disabled={!editor.canSave}
            onPress={() => void editor.save()}
            testID="asbuilt-save"
          />
          <Button
            variant="secondary"
            label={t('asbuilt.cancel')}
            onPress={cancel}
            testID="asbuilt-cancel"
          />
        </View>
      </ScrollView>
    </>
  );
}

const PANEL_MAX_HEIGHT = 280;

const styles = StyleSheet.create({
  tools: { paddingVertical: spacing.xs },
  toolsRow: { gap: spacing.sm, paddingHorizontal: spacing.sm },
  tool: {
    minHeight: minTouchTarget,
    minWidth: minTouchTarget,
    paddingHorizontal: spacing.md,
    borderWidth: 1,
    borderRadius: 999,
    justifyContent: 'center',
  },
  canvas: { flex: 1, overflow: 'hidden' },
  panel: { maxHeight: PANEL_MAX_HEIGHT, borderTopLeftRadius: 22, borderTopRightRadius: 22 },
  panelBody: { padding: spacing.md, gap: spacing.sm },
  legend: { gap: spacing.xs },
  layers: { gap: spacing.xs },
  length: {
    fontSize: typography.size.lg,
    fontWeight: '700',
    writingDirection: 'ltr',
  },
  row: { flexDirection: 'row', gap: spacing.sm, flexWrap: 'wrap', alignItems: 'center' },
  input: {
    flex: 1,
    minWidth: 0,
    minHeight: minTouchTarget,
    borderWidth: 1.5,
    borderRadius: 14,
    paddingHorizontal: spacing.md,
    fontSize: typography.size.md,
  },
});
