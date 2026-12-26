'use client';

import {
  POINT_FEATURE_TYPES,
  MAPPING_TEXT_ROWS_LIMIT,
  type CadMappingView,
  type DrawingKind,
  type MappingTarget,
  type TextRole,
} from '@ftth/shared';
import { Button } from '@/shared/ui/button';
import { Ltr } from '@/shared/ui/ltr';
import { Table, Td, Th } from '@/shared/ui/table';
import { useI18n } from '@/shared/i18n/locale-provider';
import { LayerSwatch } from '@/features/cad-files/components/layers-table';
import {
  BLOCK_TARGETS,
  attrsKey,
  isSuggestedLayer,
  targetLabelKey,
  type BlockChoice,
  type MappingFormState,
  type RuleAttrsForm,
  type TextChoice,
  type TextRuleRow,
} from '../model/mapping-form';
import { blockTargetsFor, layerTargetsFor } from '../model/layer-meaning';
import { RuleAttrsEditor } from './rule-attrs';
import { RuleMeaningEditor } from './rule-meaning';
import { RuleSelect } from './rule-select';

type AttrsChange = (key: string, patch: Partial<RuleAttrsForm>) => void;

interface CommonProps {
  view: CadMappingView;
  state: MappingFormState;
  disabled: boolean;
  onAttrsChange: AttrsChange;
}

function Section({
  id,
  title,
  children,
  visibleTitle = false,
}: {
  id: string;
  title: string;
  /** The step header already names the layers / blocks; the texts keep their own title. */
  visibleTitle?: boolean;
  children: React.ReactNode;
}) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3">
      <h2 id={id} className={visibleTitle ? 'font-semibold' : 'sr-only'}>
        {title}
      </h2>
      {children}
    </section>
  );
}

export function LayerRulesTable({
  view,
  state,
  kind,
  disabled,
  onChange,
  onAttrsChange,
  onRolesChange,
  onWaysChange,
  onAliasRemove,
  onSuggestMeaning,
}: CommonProps & {
  /** The file's drawing kind (decides the roles and the zone target); null while unknown. */
  kind: DrawingKind | null;
  onChange: (layer: string, target: MappingTarget) => void;
  onRolesChange: (layer: string, roles: TextRole[]) => void;
  onWaysChange: (layer: string, ways: string) => void;
  onAliasRemove: (layer: string, found: string) => void;
  onSuggestMeaning: () => void;
}) {
  const { t } = useI18n();
  const optionsFor = (current: MappingTarget) =>
    layerTargetsFor(kind, current).map((target) => ({
      value: target,
      label: t(targetLabelKey(target)),
    }));
  return (
    <Section id="mapping-layers" title={t('mapping.layers.title')}>
      {kind !== null && view.layers.length > 0 ? (
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-sm">{t('mapping.meaning.intro')}</p>
          {!disabled ? (
            <Button variant="outline" onClick={onSuggestMeaning}>
              {t('mapping.meaning.suggest')}
            </Button>
          ) : null}
        </div>
      ) : null}
      {view.layers.length === 0 ? (
        <p>{t('mapping.layers.none')}</p>
      ) : (
        <Table aria-label={t('mapping.layers.title')}>
          <thead>
            <tr>
              <Th>{t('mapping.layers.color')}</Th>
              <Th>{t('mapping.layers.name')}</Th>
              <Th>{t('mapping.layers.entities')}</Th>
              <Th>{t('mapping.layers.target')}</Th>
            </tr>
          </thead>
          <tbody>
            {view.layers.map((layer, index) => {
              const current = state.layers[layer.name] ?? layer.suggestedTarget;
              return (
                <tr key={layer.name}>
                  <Td>
                    <LayerSwatch layer={layer} />
                  </Td>
                  <Td>
                    <Ltr className="break-all">{layer.name}</Ltr>
                  </Td>
                  <Td>
                    <ul className="m-0 flex list-none flex-wrap gap-x-3 gap-y-1 p-0">
                      {Object.entries(layer.entityCounts).map(([type, count]) => (
                        <li key={type}>
                          <Ltr>
                            {type} {count}
                          </Ltr>
                        </li>
                      ))}
                      <li>
                        <Ltr>Σ {layer.entityTotal}</Ltr>
                      </li>
                    </ul>
                  </Td>
                  <Td>
                    <div className="flex flex-wrap items-center gap-2">
                      <RuleSelect
                        id={`layer-target-${index}`}
                        label={`${t('mapping.layers.target')}: ${layer.name}`}
                        value={current}
                        options={optionsFor(current)}
                        disabled={disabled}
                        onChange={(target) => onChange(layer.name, target)}
                      />
                      <RuleAttrsEditor
                        id={`layer-attrs-${index}`}
                        rowLabel={layer.name}
                        target={current}
                        value={state.attrs[attrsKey.layer(layer.name)]}
                        disabled={disabled}
                        onChange={(patch) => onAttrsChange(attrsKey.layer(layer.name), patch)}
                      />
                      <RuleMeaningEditor
                        id={`layer-meaning-${index}`}
                        rowLabel={layer.name}
                        target={current}
                        kind={kind}
                        value={state.meaning[layer.name]}
                        disabled={disabled}
                        onRolesChange={(roles) => onRolesChange(layer.name, roles)}
                        onWaysChange={(ways) => onWaysChange(layer.name, ways)}
                        onAliasRemove={(found) => onAliasRemove(layer.name, found)}
                      />
                      {isSuggestedLayer(view, layer.name, current) ? (
                        <span
                          title={t('mapping.layers.suggestedHint')}
                          className="inline-flex min-h-8 items-center gap-1 rounded-md border-2 border-(--status-executed) px-2 text-sm"
                        >
                          <span aria-hidden="true">✦</span>
                          {t('mapping.layers.suggested')}
                        </span>
                      ) : null}
                    </div>
                  </Td>
                </tr>
              );
            })}
          </tbody>
        </Table>
      )}
    </Section>
  );
}

export function BlockRulesTable({
  view,
  state,
  kind = null,
  disabled,
  onChange,
  onAttrsChange,
}: CommonProps & {
  /** The file's drawing kind: the connector mark is offered in a Secondary only. */
  kind?: DrawingKind | null;
  onChange: (block: string, choice: BlockChoice) => void;
}) {
  const { t } = useI18n();
  const optionsFor = (current: BlockChoice): { value: BlockChoice; label: string }[] => [
    { value: 'follow', label: t('mapping.blocks.follow') },
    ...blockTargetsFor(BLOCK_TARGETS, kind, current).map((target) => ({
      value: target,
      label: t(targetLabelKey(target)),
    })),
  ];
  return (
    <Section id="mapping-blocks" title={t('mapping.blocks.title')}>
      {view.blocks.length === 0 ? (
        <p>{t('mapping.blocks.none')}</p>
      ) : (
        <Table aria-label={t('mapping.blocks.title')}>
          <thead>
            <tr>
              <Th>{t('mapping.blocks.name')}</Th>
              <Th>{t('mapping.blocks.count')}</Th>
              <Th>{t('mapping.blocks.layers')}</Th>
              <Th>{t('mapping.blocks.target')}</Th>
            </tr>
          </thead>
          <tbody>
            {view.blocks.map((block, index) => (
              <tr key={block.name}>
                <Td>
                  <Ltr className="break-all">{block.name}</Ltr>
                </Td>
                <Td>
                  <Ltr>{block.count}</Ltr>
                </Td>
                <Td>
                  <Ltr className="break-all">{block.layers.join(', ')}</Ltr>
                </Td>
                <Td>
                  <div className="flex flex-wrap items-center gap-2">
                    <RuleSelect
                      id={`block-target-${index}`}
                      label={`${t('mapping.blocks.target')}: ${block.name}`}
                      value={state.blocks[block.name] ?? 'follow'}
                      options={optionsFor(state.blocks[block.name] ?? 'follow')}
                      disabled={disabled}
                      onChange={(choice) => onChange(block.name, choice)}
                    />
                    <RuleAttrsEditor
                      id={`block-attrs-${index}`}
                      rowLabel={block.name}
                      target={state.blocks[block.name] ?? 'follow'}
                      value={state.attrs[attrsKey.block(block.name)]}
                      disabled={disabled}
                      onChange={(patch) => onAttrsChange(attrsKey.block(block.name), patch)}
                    />
                  </div>
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
    </Section>
  );
}

export function TextRulesTable({
  rows,
  state,
  disabled,
  truncated,
  onChange,
  onAttrsChange,
}: {
  rows: readonly TextRuleRow[];
  state: MappingFormState;
  disabled: boolean;
  truncated: boolean;
  onChange: (key: string, choice: TextChoice) => void;
  onAttrsChange: AttrsChange;
}) {
  const { t } = useI18n();
  const options: { value: TextChoice; label: string }[] = [
    { value: 'none', label: t('mapping.texts.noRule') },
    ...POINT_FEATURE_TYPES.map((type) => ({ value: type, label: t(`featureType.${type}`) })),
  ];
  return (
    <Section id="mapping-texts" title={t('mapping.texts.title')} visibleTitle>
      <p className="text-sm text-(--color-textMuted)">{t('mapping.texts.hint')}</p>
      {truncated ? (
        <p className="text-sm">{t('mapping.texts.limited', { limit: MAPPING_TEXT_ROWS_LIMIT })}</p>
      ) : null}
      {rows.length === 0 ? (
        <p>{t('mapping.texts.none')}</p>
      ) : (
        <Table aria-label={t('mapping.texts.title')}>
          <thead>
            <tr>
              <Th>{t('mapping.texts.text')}</Th>
              <Th>{t('mapping.texts.layer')}</Th>
              <Th>{t('mapping.texts.count')}</Th>
              <Th>{t('mapping.texts.target')}</Th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => (
              <tr key={row.key}>
                <Td>
                  <Ltr className="break-all">{row.text}</Ltr>
                </Td>
                <Td>
                  <Ltr className="break-all">{row.layer}</Ltr>
                </Td>
                <Td>
                  <Ltr>{row.count ?? '—'}</Ltr>
                </Td>
                <Td>
                  <div className="flex flex-wrap items-center gap-2">
                    <RuleSelect
                      id={`text-target-${index}`}
                      label={`${t('mapping.texts.target')}: ${row.text}`}
                      value={state.texts[row.key] ?? 'none'}
                      options={options}
                      disabled={disabled}
                      onChange={(choice) => onChange(row.key, choice)}
                    />
                    <RuleAttrsEditor
                      id={`text-attrs-${index}`}
                      rowLabel={row.text}
                      target={state.texts[row.key] ?? 'none'}
                      value={state.attrs[attrsKey.text(row.key)]}
                      disabled={disabled}
                      onChange={(patch) => onAttrsChange(attrsKey.text(row.key), patch)}
                    />
                  </div>
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
    </Section>
  );
}
