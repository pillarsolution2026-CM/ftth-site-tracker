import { useCallback, useEffect, useMemo, useState } from 'react';
import type { CertificateNumberEdit, CertificateNumberRow } from '@ftth/shared';
import type { FinanceApi } from '../api/finance-api';
import { financeProblemOf, type FinanceProblem } from '../model/finance';
import {
  numberEdits,
  problemsByFeature,
  proposedBaseline,
  resetToProposed,
  typeNumber,
} from '../model/numbers';

/**
 * The numbers of the boxes and رينج of a certificate (ADR-097). `baseline` says what an edit is
 * measured from: a draft's numbers by hand differ from the proposal; a revision's differ from the
 * numbers the issued version froze.
 */
export function useCertificateNumbers({
  api,
  projectId,
  certificateId,
  baseline,
  onEdits,
}: {
  api: FinanceApi;
  projectId: string;
  certificateId: string;
  baseline: 'proposed' | 'frozen';
  /** The edits as they stand, each time they change (a revision sends them with its request). */
  onEdits?: ((edits: CertificateNumberEdit[]) => void) | undefined;
}) {
  const [loaded, setLoaded] = useState<CertificateNumberRow[] | null>(null);
  const [rows, setRows] = useState<CertificateNumberRow[]>([]);
  const [problem, setProblem] = useState<FinanceProblem | null>(null);
  const [swapped, setSwapped] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  const load = useCallback(async () => {
    try {
      const answer = await api.numbers(projectId, certificateId);
      setLoaded(answer.rows);
      setRows(answer.rows);
      setProblem(null);
      setSwapped(null);
    } catch (error) {
      setProblem(financeProblemOf(error));
    }
  }, [api, certificateId, projectId]);

  useEffect(() => {
    void load();
  }, [load]);

  const frozen = useMemo(
    () => new Map((loaded ?? []).map((row) => [row.featureId, row.number])),
    [loaded],
  );
  const base = useCallback(
    (row: CertificateNumberRow): number =>
      baseline === 'proposed' ? proposedBaseline(row) : (frozen.get(row.featureId) ?? row.number),
    [baseline, frozen],
  );
  const edits = useMemo(() => numberEdits(rows, base), [rows, base]);
  useEffect(() => {
    onEdits?.(edits);
    // The parent only needs the latest edits; a new callback must not read them again.
  }, [edits]);

  const problems = useMemo(() => problemsByFeature(rows), [rows]);
  const dirty = loaded !== null && rows.some((row, i) => row.number !== loaded[i]?.number);

  const type = (featureId: string, number: number) => {
    const result = typeNumber(rows, featureId, number);
    setRows(result.rows);
    setSwapped(result.swappedWith ? result.swappedWith.code : null);
    setSaved(false);
  };
  const reset = () => {
    setRows(resetToProposed(rows));
    setSwapped(null);
    setSaved(false);
  };

  /**
   * A draft: replaces the numbers by hand; the certificate's version goes up by one. Null when
   * saved, else why not. When someone else changed the certificate the numbers are read again
   * and the message stays.
   */
  const save = async (expectedVersion: number): Promise<FinanceProblem | null> => {
    setSaving(true);
    setSaved(false);
    try {
      const answer = await api.saveNumbers(projectId, certificateId, edits, expectedVersion);
      setLoaded(answer.rows);
      setRows(answer.rows);
      setProblem(null);
      setSwapped(null);
      setSaved(true);
      return null;
    } catch (error) {
      const found = financeProblemOf(error);
      if (found.kind === 'conflict' && found.reason === 'VERSION_CHANGED') await load();
      setProblem(found);
      return found;
    } finally {
      setSaving(false);
    }
  };

  return {
    rows,
    loading: loaded === null && problem === null,
    problem,
    problems,
    swapped,
    dirty,
    saving,
    saved,
    edits,
    type,
    reset,
    save,
    reload: load,
  };
}
