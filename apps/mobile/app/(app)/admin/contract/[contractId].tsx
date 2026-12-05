import { useMemo } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { authApi } from '../../../../src/features/auth/api/default-api';
import { createContractFilesApi } from '../../../../src/features/people/api/contract-files-api';
import { createImportApi } from '../../../../src/features/excel-import/api/import-api';
import { createContractsApi } from '../../../../src/features/people/api/contracts-api';
import { ContractScreen } from '../../../../src/features/people/components/ContractScreen';

/** One contract and its BOQ (ADR-074 part 4). */
export default function Contract() {
  const router = useRouter();
  const { contractId } = useLocalSearchParams<{ contractId: string }>();
  const api = useMemo(() => createContractsApi(authApi), []);
  const filesApi = useMemo(() => createContractFilesApi(authApi), []);
  const importApi = useMemo(() => createImportApi(authApi), []);
  return (
    <ContractScreen
      contractId={contractId}
      api={api}
      filesApi={filesApi}
      importApi={importApi}
      onBack={() => (router.canGoBack() ? router.back() : router.replace('/admin'))}
    />
  );
}
