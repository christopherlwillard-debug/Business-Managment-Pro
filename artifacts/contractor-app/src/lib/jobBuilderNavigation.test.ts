import { describe, expect, it } from "vitest";
import {
  getJobWorkspaceTabs,
  isJobCreationStepVisible,
} from "./jobBuilderNavigation";

describe("job builder navigation", () => {
  it("keeps all creation sections available together, including optional sections", () => {
    expect(isJobCreationStepVisible(true, "customer", "customer")).toBe(true);
    expect(isJobCreationStepVisible(true, "customer", "details")).toBe(true);
    expect(isJobCreationStepVisible(true, "customer", "subcontractors")).toBe(true);
    expect(isJobCreationStepVisible(false, "customer", "details")).toBe(true);
  });

  it("organizes the workspace into the five primary tabs", () => {
    expect(getJobWorkspaceTabs().map(tab => tab.id)).toEqual([
      "overview",
      "work",
      "financials",
      "people",
      "files",
    ]);
  });
});
