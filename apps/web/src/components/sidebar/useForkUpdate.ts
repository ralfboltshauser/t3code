import { useAtomValue } from "@effect/atom-react";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import { resolveProjectSettings } from "@t3tools/shared/projectSettings";
import { useNavigate } from "@tanstack/react-router";
import { useGT } from "gt-react";
import { useState } from "react";
import { newMessageId, newThreadId } from "~/lib/utils";
import { resolveDefaultProviderModelSelection } from "~/providerInstances";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { useProjects } from "~/state/entities";
import { localEnvironmentIdAtom } from "~/state/primaryEnvironment";
import { environmentServerConfigsAtom } from "~/state/server";
import { useEnvironmentScope } from "~/state/session";
import { threadEnvironment } from "~/state/threads";
import { useOrchestrationCommand } from "~/state/use-orchestration-command";
import { buildThreadRouteParams } from "~/threadRoutes";
import { toastManager } from "../ui/toast";

// Only the canonical Mac checkout owns the signing configuration and host inventory.
const releaseRoot = "/Users/ralf/Documents/prj/t3-fork";
const prompt = `Update and release my personal T3 Code fork now. Read FORK.md first. Use both project skills $t3-fork-release and $t3-fork-upstream from .agents/skills, including the operations guide and release cleanup policy. Stay rooted in the canonical checkout. Merge the latest upstream main and eligible ready features in the coordinator candidate, preserve personal behavior, verify, publish, build and stage on all required hosts. Leave cutover to the idle worker. Report the revision, checks, exclusions, cleanup and per-host status. If blocked, preserve the candidate and explain what needs a decision.`;

export function useForkUpdate(onOpen: () => void) {
  const gt = useGT();
  const navigate = useNavigate();
  const environmentId = useAtomValue(localEnvironmentIdAtom);
  const permitted = useEnvironmentScope(environmentId, AuthOrchestrationOperateScope);
  const project = useProjects().find(
    (item) => item.environmentId === environmentId && item.workspaceRoot === releaseRoot,
  );
  const start = useOrchestrationCommand(threadEnvironment.startTurn, { reportFailure: false });
  const [pending, setPending] = useState(false);
  const label = gt`Update and release T3 Code fork`;

  async function launch() {
    if (!project || !environmentId || !permitted || pending) return;
    const config = appAtomRegistry.get(environmentServerConfigsAtom).get(environmentId);
    const settings =
      config && resolveProjectSettings(config.settings, project.id, project).settings;
    const modelSelection = resolveDefaultProviderModelSelection(
      config?.providers.filter((provider) => provider.driver === "codex") ?? [],
      settings?.defaultModelSelection,
    );
    if (!modelSelection || !settings) {
      toastManager.add({ type: "error", title: gt`No provider available`, description: "Codex" });
      return;
    }
    const threadId = newThreadId();
    const options = {
      modelSelection,
      runtimeMode: settings.defaultRuntimeMode,
      interactionMode: "default" as const,
      createdAt: new Date().toISOString(),
    };
    setPending(true);
    const result = await start({
      environmentId,
      input: {
        ...options,
        threadId,
        message: { messageId: newMessageId(), role: "user", text: prompt, attachments: [] },
        bootstrap: {
          createThread: {
            ...options,
            projectId: project.id,
            title: label,
            branch: null,
            worktreePath: null,
          },
        },
      },
    });
    setPending(false);
    if (result._tag === "Failure") {
      toastManager.add({ type: "error", title: gt`Could not start thread` });
      return;
    }
    onOpen();
    void navigate({
      to: "/$environmentId/$threadId",
      params: buildThreadRouteParams(scopeThreadRef(environmentId, threadId)),
    });
  }

  return permitted && project ? { label, launch, pending } : null;
}
