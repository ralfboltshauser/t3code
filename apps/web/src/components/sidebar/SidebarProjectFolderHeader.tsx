import {
  SidebarProjectStatus,
  SidebarProjectStatusBreakdown,
  sidebarProjectStatusLabel,
} from "./SidebarProjectStatus";
import { EnvironmentMachineIcon } from "../EnvironmentMachineIcon";
import type { resolveSidebarProjectHosts } from "./sidebarProjectHosts";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { groupIconFallbacks } from "@t3tools/client-runtime/state/project-grouping";
import type { ContextMenuSource } from "@t3tools/contracts/ipc";
import { ChevronDownIcon, PinIcon, PlusIcon } from "lucide-react";
import { T, useGT, useMessages, Var } from "gt-react";
import { memo, useState } from "react";

import { observeResize } from "~/lib/observeResize";
import { cn } from "~/lib/utils";
import { textDirection } from "~/textDirection";
import { contextMenuSourceOf } from "../../contextMenuSource";
import type { SidebarProjectSnapshot } from "../../sidebarProjectGrouping";
import { useUiStateStore } from "../../uiStateStore";
import { resolveSidebarFolderSummary, resolveThreadLastVisitedAt } from "../Sidebar.logic";
import { ProjectFavicon } from "../ProjectFavicon";
import { Button } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";

const PROJECT_DRAG_TYPE = "application/x-t3-project-folder";

function folderSection(group: SidebarProjectSnapshot) {
  return group.archived ? "archived" : group.pinned ? "pinned" : "open";
}

/** The folder's sidebar tree row; its thread rows name it as their parent. */
export function sidebarFolderRowId(projectKey: string) {
  return `folder:${projectKey}`;
}

/**
 * A project folder in the boring sidebar. It reads like a shelf header: a trailing
 * count and chevron, with the count only while closed and a status dot whenever hidden
 * threads need you.
 */
export const SidebarProjectFolderHeader = memo(function SidebarProjectFolderHeader(props: {
  group: SidebarProjectSnapshot;
  collapsed: boolean;
  threads: readonly EnvironmentThreadShell[];
  hostPresentation: ReturnType<typeof resolveSidebarProjectHosts>;
  onDragProject: ((key: string | null) => void) | undefined;
  draggedProject: SidebarProjectSnapshot | undefined;
  onDropProject: (group: SidebarProjectSnapshot) => void;
  onToggle: (group: SidebarProjectSnapshot) => void;
  onNewThread: (group: SidebarProjectSnapshot) => void;
  onContextMenu: (
    group: SidebarProjectSnapshot,
    position: { x: number; y: number },
    source: ContextMenuSource,
  ) => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const { group, collapsed, threads, hostPresentation } = props;
  const [dragOver, setDragOver] = useState(false);
  const [cutOffName, setCutOffName] = useState<string | null>(null);
  const canDrop =
    props.onDragProject &&
    props.draggedProject &&
    props.draggedProject !== group &&
    folderSection(props.draggedProject) === folderSection(group);
  if (dragOver && !canDrop) setDragOver(false);
  const rowId = sidebarFolderRowId(group.projectKey);
  const localLastVisitedAtById = useUiStateStore((state) => state.threadLastVisitedAtById);
  const summary = resolveSidebarFolderSummary(
    threads.map((thread) => ({
      ...thread,
      lastVisitedAt: resolveThreadLastVisitedAt(
        thread.lastVisitedAt,
        localLastVisitedAtById[scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id))],
      ),
    })),
  );
  return (
    <li
      data-testid="sidebar-project-folder"
      className="group/project-folder relative mt-2 list-none first:mt-0"
    >
      <Tooltip>
        <TooltipTrigger
          render={
            <button
              type="button"
              data-sidebar-row={rowId}
              aria-label={`${group.displayName}, ${sidebarProjectStatusLabel(summary, m)}`}
              aria-description={
                hostPresentation.hosts.length
                  ? gt`On ${{ value0: hostPresentation.hosts.map((host) => host.label).join(", ") }}`
                  : undefined
              }
              data-project-folder={group.projectKey}
              aria-expanded={!collapsed}
              draggable={!!props.onDragProject}
              onDragStart={(event) => {
                event.dataTransfer.setData(PROJECT_DRAG_TYPE, "");
                event.dataTransfer.effectAllowed = "move";
                props.onDragProject?.(group.projectKey);
              }}
              onDragEnd={() => props.onDragProject?.(null)}
              onDragOver={(event) => {
                if (!canDrop || !event.dataTransfer.types.includes(PROJECT_DRAG_TYPE)) return;
                event.preventDefault();
                event.dataTransfer.dropEffect = "move";
                setDragOver(true);
              }}
              onDragLeave={(event) => {
                if (
                  event.relatedTarget instanceof Node &&
                  event.currentTarget.contains(event.relatedTarget)
                )
                  return;
                setDragOver(false);
              }}
              onDrop={(event) => {
                if (!canDrop || !event.dataTransfer.types.includes(PROJECT_DRAG_TYPE)) return;
                event.preventDefault();
                setDragOver(false);
                props.onDropProject(group);
              }}
              data-thread-move-over={dragOver ? "" : undefined}
              onClick={() => props.onToggle(group)}
              onContextMenu={(event) => {
                event.preventDefault();
                props.onContextMenu(
                  group,
                  { x: event.clientX, y: event.clientY },
                  contextMenuSourceOf(event),
                );
              }}
              className="flex h-8 w-full cursor-pointer [&[draggable=true]]:cursor-grab items-center gap-2.5 rounded-(--control-radius) px-(--sidebar-row-content-inset) text-left outline-none hover:bg-sidebar-row-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring data-thread-move-over:bg-sidebar-row-hover data-thread-move-over:ring-1 data-thread-move-over:ring-inset data-thread-move-over:ring-primary/70"
            >
              <ProjectFavicon
                project={group}
                fallbackProjects={groupIconFallbacks(group.memberProjects, group)}
                className="pointer-events-none size-4 shrink-0"
              />
              <SharedTooltipTrigger
                render={
                  <span
                    ref={(name) => {
                      if (name === null) return;
                      return observeResize(name, () =>
                        setCutOffName(
                          name.scrollWidth > name.clientWidth ? group.displayName : null,
                        ),
                      );
                    }}
                    className="min-w-0 flex-1 truncate text-sm font-medium text-sidebar-foreground/90"
                    dir={textDirection(group.displayName)}
                  />
                }
                label={group.displayName}
                align="start"
                disabled={cutOffName !== group.displayName}
              >
                {group.displayName}
              </SharedTooltipTrigger>
              {group.pinned ? (
                <PinIcon
                  aria-label={gt`Pinned`}
                  role="img"
                  className="size-3 shrink-0 text-sidebar-muted-foreground"
                />
              ) : null}
              {summary.total > 0 ? <SidebarProjectStatus summary={summary} /> : null}
              <ChevronDownIcon
                aria-hidden
                style={{ color: hostPresentation.color }}
                className={cn(
                  "size-3 shrink-0 text-sidebar-muted-foreground transition-transform group-hover/project-folder:invisible group-has-[[data-sidebar-action-for]:focus]/project-folder:invisible pointer-coarse:invisible",
                  collapsed && "-rotate-90",
                )}
              />
            </button>
          }
        />
        <TooltipPopup side="right">
          <SidebarProjectStatusBreakdown
            summary={summary}
            heading={
              hostPresentation.hosts.length > 0 ? (
                <span className="grid gap-1">
                  {hostPresentation.hosts.map((host) => (
                    <span key={host.environmentId} className="flex items-center gap-1.5">
                      <EnvironmentMachineIcon
                        aria-hidden
                        kind={host.machine}
                        className="size-3.5 shrink-0 text-sidebar-muted-foreground"
                        style={{ color: host.color }}
                      />
                      <span className="min-w-0">{host.label}</span>
                    </span>
                  ))}
                </span>
              ) : undefined
            }
          />
        </TooltipPopup>
      </Tooltip>
      <span className="absolute inset-y-0 right-1 flex items-center opacity-0 focus-within:opacity-100 group-hover/project-folder:opacity-100 pointer-coarse:opacity-100">
        <SharedTooltipTrigger
          render={
            <Button
              data-sidebar-action-for={rowId}
              size="icon-xs"
              variant="ghost-muted"
              aria-label={gt`New thread in ${{ project: group.displayName }}`}
              onClick={() => props.onNewThread(group)}
            />
          }
          label={
            <>
              <T>
                New thread in <Var>{group.displayName}</Var>
              </T>
            </>
          }
        >
          <PlusIcon aria-hidden />
        </SharedTooltipTrigger>
      </span>
    </li>
  );
});
