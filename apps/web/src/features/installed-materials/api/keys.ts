/** Query keys of the installed materials (ADR-065 part 7-B); a leaf module, imported by both features. */
export const materialsRootKey = (projectId: string) => ['installed-materials', projectId] as const;

export const updateMaterialsKey = (projectId: string, updateId: string) =>
  [...materialsRootKey(projectId), 'update', updateId] as const;

export const cabinetWarningsKey = (projectId: string) =>
  [...materialsRootKey(projectId), 'cabinets'] as const;
