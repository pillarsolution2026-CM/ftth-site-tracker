/** Query keys of the installed materials; a leaf module, imported by both features. */
export const materialsRootKey = (projectId: string) => ['installed-materials', projectId] as const;

export const cabinetWarningsKey = (projectId: string) =>
  [...materialsRootKey(projectId), 'cabinets'] as const;
