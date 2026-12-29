import { useGT, plural, part, select } from "gt-react";
import { CollapsibleSectionHeader } from "../ui/collapsible-section-header";
import { sidebarFolderRowId } from "./SidebarProjectFolderHeader";

export function sidebarProjectWorkingRowId(
  projectKey: string,
  section: "Working" | "Read" = "Working",
) {
  return `project-${section.toLowerCase()}:${projectKey}`;
}

export function SidebarProjectWorkingHeader(props: {
  section?: "Working" | "Read";
  projectKey: string;
  projectName: string;
  count: number;
  expanded: boolean;
  onToggle: () => void;
}) {
  const gt = useGT();
  const { count, projectName: project, section = "Working" } = props;
  return (
    <li className="list-none ps-6">
      <CollapsibleSectionHeader
        size="default"
        data-sidebar-row={sidebarProjectWorkingRowId(props.projectKey, props.section)}
        data-sidebar-parent={sidebarFolderRowId(props.projectKey)}
        aria-label={gt`${select({ section }, { Read: "Read", other: "Working" })} in ${{ project }}, ${plural({ count }, { one: part`${{ count }} thread`, other: part`${{ count }} threads` })}`}
        expanded={props.expanded}
        onClick={props.onToggle}
        accessory={<span className="font-normal tabular-nums">{props.count}</span>}
      >
        {props.section === "Read"
          ? gt({ context: "sidebar section" })`Read`
          : gt({ context: "sidebar section" })`Working`}
      </CollapsibleSectionHeader>
    </li>
  );
}
