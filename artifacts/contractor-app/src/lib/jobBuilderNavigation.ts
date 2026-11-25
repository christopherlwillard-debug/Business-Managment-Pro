export function isJobCreationStepVisible(
  _isCreate: boolean,
  _activeStep: string,
  _sectionStep: string,
): boolean {
  return true;
}

export type JobWorkspaceTabId =
  | "overview"
  | "work"
  | "financials"
  | "people"
  | "files";

export type JobWorkspaceTab = {
  id: JobWorkspaceTabId;
  label: string;
};

export function getJobWorkspaceTabs(): JobWorkspaceTab[] {
  return [
    { id: "overview", label: "Overview" },
    { id: "work", label: "Work" },
    { id: "financials", label: "Financials" },
    { id: "people", label: "People" },
    { id: "files", label: "Files" },
  ];
}
