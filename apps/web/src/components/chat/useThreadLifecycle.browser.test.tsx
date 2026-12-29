import * as Cause from "effect/Cause";
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { EnvironmentId, ThreadId, RunId } from "@t3tools/contracts/baseSchemas";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

const state = vi.hoisted(() => ({
  childThreadInputs: [] as EnvironmentThreadShell[],
  readShell: vi.fn<() => EnvironmentThreadShell | null>(() => null),
  visited: vi.fn(),
  switchRef: (async () => undefined) as (input: unknown) => Promise<unknown>,
  threadActions: {} as Record<string, unknown>,
}));

vi.mock(import("../../state/session"), async (importOriginal) => ({
  ...(await importOriginal()),
  useEnvironmentScope: (() => true) as never,
  readEnvironmentScope: (() => true) as never,
}));

vi.mock(import("../../state/use-atom-command"), async (importOriginal) => ({
  ...(await importOriginal()),
  useAtomCommand: (() => (input: unknown) => state.switchRef(input)) as never,
}));

vi.mock(import("../../state/use-orchestration-command"), async (importOriginal) => ({
  ...(await importOriginal()),
  useOrchestrationCommand: (() => (input: unknown) => state.switchRef(input)) as never,
}));

vi.mock(import("../../hooks/useThreadActions"), async (importOriginal) => ({
  ...(await importOriginal()),
  useThreadActions: (() => ({
    settleThread: (input: unknown) => state.switchRef(input),
    ...state.threadActions,
  })) as never,
  useMarkThreadVisited: (() => state.visited) as never,
}));

vi.mock(import("../../state/entities"), async (importOriginal) => ({
  ...(await importOriginal()),
  readThreadShell: state.readShell,
  useChildThreadInputs: (() => state.childThreadInputs) as never,
}));

import { render } from "../../../test/render";
import { makeThreadFixture } from "../../test-fixtures";
import { hostRightPanel, useRightPanelStore } from "../../rightPanelStore";
import { registerSettleAndAdvance } from "../../settleAndAdvance";
import { useThreadLifecycle } from "./useThreadLifecycle";

const environmentId = EnvironmentId.make("environment:test");

function setup() {
  state.readShell.mockReset();
  state.visited.mockClear();
  state.childThreadInputs = [];
  state.switchRef = async () => undefined;
  state.threadActions = {};
}

function threadInput(threadId: string, branch: string) {
  const ref = scopeThreadRef(environmentId, ThreadId.make(threadId));
  const thread = { id: ref.threadId, environmentId, branch, worktreePath: null };
  return {
    routeThreadKey: scopedThreadKey(ref),
    activeThread: thread as never,
    activeThreadId: ref.threadId,
    activeThreadRef: ref,
    threadDetailRef: ref,
    activeThreadKey: scopedThreadKey(ref),
    localCheckoutBranchMismatch: { threadBranch: branch, currentBranch: "main" },
  };
}

type ThreadInput = ReturnType<typeof threadInput>;
type Shortcuts = ReturnType<typeof useThreadLifecycle>["shortcuts"];

it.each([
  { remote: true, approval: false, link: "Open question" },
  { remote: true, approval: true, link: "Open approval" },
])("opens the child in its environment ($remote, $link)", async ({ remote, approval, link }) => {
  setup();
  const parent = threadInput("parent", "main");
  const childEnvironmentId = remote ? EnvironmentId.make("remote") : environmentId;
  state.childThreadInputs = [
    {
      id: ThreadId.make("child"),
      environmentId: childEnvironmentId,
      title: "Child",
      hasPendingApprovals: approval,
      lineage: { sideChat: false },
    } as EnvironmentThreadShell,
  ];
  await using screen = await render(
    <RestoreBranchHarness
      thread={parent}
      currentRouteThreadKeyRef={{ current: parent.routeThreadKey }}
      refreshGitStatus={() => undefined}
      focusComposer={() => undefined}
    />,
    { router: "/environment:test/parent" },
  );
  await screen.getByRole("button", { name: link, exact: true }).click();
  await vi.waitFor(() =>
    expect(screen.router?.state.location.pathname).toBe(
      `/${encodeURIComponent(childEnvironmentId)}/child`,
    ),
  );
});

function RestoreBranchHarness(props: {
  readonly thread: ThreadInput;
  readonly currentRouteThreadKeyRef: { readonly current: string | null };
  readonly refreshGitStatus: () => void;
  readonly focusComposer: () => void;
  readonly shell?: EnvironmentThreadShell;
  readonly onShortcuts?: (shortcuts: Shortcuts) => void;
  readonly resetLocalDispatch?: () => void;
  readonly setThreadError?: (threadId: ThreadId | null, error: string | null) => void;
}) {
  const lifecycle = useThreadLifecycle({
    ...props.thread,
    environmentId,
    currentRouteThreadKeyRef: props.currentRouteThreadKeyRef,
    canOperateThread: true,
    clientSettingsHydrated: true,
    activeThreadShell: props.shell ?? null,
    threadDriver: null,
    limitRecoveryHoldsSnooze: false,
    activeLatestRun: null as never,
    activeProjectCwd: "/repo",
    serverConfig: props.shell ? ({} as never) : null,
    runtimeMode: "full-access" as never,
    isWorking: false,
    runIsLive: false,
    pendingBackgroundTasks: [{ taskId: "background-command", kind: "command" }] as never,
    turnItems: [],
    activePendingApproval: null as never,
    activePendingUserInput: null as never,
    gitStatusQuery: { refresh: props.refreshGitStatus },
    composerRef: {
      current: {
        focusAtEnd: props.focusComposer,
        getSendContext: () => ({ providerAvailable: true, selectedModelSelection: null }),
      },
    } as never,
    composerDraftTarget: { kind: "thread", ref: props.thread.activeThreadRef } as never,
    sendInFlightRef: { current: false },
    setOptimisticUserMessages: () => undefined,
    setThreadError: props.setThreadError ?? (() => undefined),
    clearUsageLimitsFor: () => undefined,
    beginLocalDispatch: () => undefined,
    resetLocalDispatch: props.resetLocalDispatch ?? (() => undefined),
    scrollToEnd: () => undefined,
    persistThreadSettingsForNextTurn: async () => ({ _tag: "Success", value: undefined }) as never,
  });
  props.onShortcuts?.(lifecycle.shortcuts);
  return (
    <>
      <button
        type="button"
        onClick={() =>
          lifecycle.shortcuts["thread.settle"]({
            event: new KeyboardEvent("keydown"),
            terminalFocusOwner: null,
          })
        }
      >
        Settle
      </button>
      {lifecycle.childInputNow?.description}
      {lifecycle.childInputNow?.actions}
      {lifecycle.workNow?.actions}
      <button
        type="button"
        disabled={lifecycle.isRestoringThreadBranch}
        onClick={lifecycle.handleSwitchCheckoutToThreadStable}
      >
        {lifecycle.isRestoringThreadBranch ? "Restoring..." : "Restore branch"}
      </button>
      <button
        type="button"
        onClick={() => void lifecycle.sendStandaloneCommand("/goal clear", "Failed")}
      >
        Clear goal
      </button>
    </>
  );
}

it.each(["a", "b", "navigation"] as const)(
  "isolates restore completion and queued focus for %s",
  async (scenario) => {
    const first = scenario === "b" ? "b" : "a";
    setup();
    const completions: Array<(result: unknown) => void> = [];
    const switchRef = vi.fn(() => new Promise<unknown>((resolve) => completions.push(resolve)));
    state.switchRef = switchRef;
    const threadA = threadInput("thread:a", "feature-a");
    const threadB = threadInput("thread:b", "feature-b");
    const currentRouteThreadKeyRef = { current: threadA.routeThreadKey };
    const refreshGitStatus = vi.fn();
    const focusComposer = vi.fn();
    const harness = (thread: ThreadInput) => (
      <RestoreBranchHarness
        thread={thread}
        currentRouteThreadKeyRef={currentRouteThreadKeyRef}
        refreshGitStatus={refreshGitStatus}
        focusComposer={focusComposer}
      />
    );
    await using screen = await render(harness(threadA));
    const focusFrames: FrameRequestCallback[] = [];
    using _frame = vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
      focusFrames.push(callback);
      return 0;
    });

    await page.getByRole("button", { name: "Restore branch" }).click();
    await expect.element(page.getByRole("button", { name: "Restoring..." })).toBeDisabled();

    // ChatView stays mounted across server threads, so the hook sees thread B in place.
    currentRouteThreadKeyRef.current = threadB.routeThreadKey;
    await screen.rerender(harness(threadB));
    await expect.element(page.getByRole("button", { name: "Restore branch" })).toBeEnabled();
    await page.getByRole("button", { name: "Restore branch" }).click();
    expect(switchRef).toHaveBeenLastCalledWith(
      expect.objectContaining({ input: { cwd: "/repo", refName: "feature-b" } }),
    );

    // Back on thread A, its own restore is still pending, so it can't start a second one.
    currentRouteThreadKeyRef.current = threadA.routeThreadKey;
    await screen.rerender(harness(threadA));
    await expect.element(page.getByRole("button", { name: "Restoring..." })).toBeDisabled();
    currentRouteThreadKeyRef.current = threadB.routeThreadKey;
    await screen.rerender(harness(threadB));

    const completed = first === "a" ? threadA : threadB;
    const pending = first === "a" ? threadB : threadA;
    currentRouteThreadKeyRef.current = pending.routeThreadKey;
    await screen.rerender(harness(pending));
    completions[first === "a" ? 0 : 1]!({
      _tag: "Success",
      value: { refName: completed.localCheckoutBranchMismatch.threadBranch },
    });
    await vi.waitFor(() => expect(refreshGitStatus).toHaveBeenCalledOnce());
    expect(focusComposer).not.toHaveBeenCalled();
    await expect.element(page.getByRole("button", { name: "Restoring..." })).toBeDisabled();
    expect(switchRef).toHaveBeenCalledTimes(2);

    completions[first === "a" ? 1 : 0]!({
      _tag: "Success",
      value: { refName: pending.localCheckoutBranchMismatch.threadBranch },
    });
    await expect.element(page.getByRole("button", { name: "Restore branch" })).toBeEnabled();
    expect(refreshGitStatus).toHaveBeenCalledTimes(2);
    expect(focusComposer).not.toHaveBeenCalled();
    expect(focusFrames).toHaveLength(1);
    if (scenario === "navigation") {
      currentRouteThreadKeyRef.current = completed.routeThreadKey;
      await screen.rerender(harness(completed));
    }
    focusFrames[0]!(0);
    expect(focusComposer).toHaveBeenCalledTimes(scenario === "navigation" ? 0 : 1);
  },
);

it.each(["Success", "Failure"] as const)(
  "keeps background stop requests per thread after %s",
  async (outcome) => {
    setup();
    const completions: Array<(result: unknown) => void> = [];
    state.switchRef = vi.fn(() => new Promise((resolve) => completions.push(resolve)));
    const threadA = threadInput("thread:a", "feature-a");
    const threadB = threadInput("thread:b", "feature-b");
    const currentRouteThreadKeyRef = { current: threadA.routeThreadKey };
    const harness = (thread: ThreadInput) => (
      <RestoreBranchHarness
        thread={thread}
        currentRouteThreadKeyRef={currentRouteThreadKeyRef}
        refreshGitStatus={() => undefined}
        focusComposer={() => undefined}
      />
    );
    await using screen = await render(harness(threadA));
    await page.getByRole("button", { name: "Stop", exact: true }).click();
    await expect.element(page.getByRole("button", { name: "Stopping..." })).toBeDisabled();
    await screen.rerender(harness(threadB));
    await page.getByRole("button", { name: "Stop", exact: true }).click();
    await screen.rerender(harness(threadA));
    await expect.element(page.getByRole("button", { name: "Stopping..." })).toBeDisabled();
    completions[0]!(
      outcome === "Success"
        ? { _tag: "Success", value: undefined }
        : { _tag: "Failure", cause: Cause.fail(new Error("stop failed")) },
    );
    if (outcome === "Success") {
      await expect.element(page.getByRole("button", { name: "Stopping..." })).toBeDisabled();
    } else {
      await expect.element(page.getByRole("button", { name: "Stop", exact: true })).toBeEnabled();
    }
    await screen.rerender(harness(threadB));
    await expect.element(page.getByRole("button", { name: "Stopping..." })).toBeDisabled();
    expect(state.switchRef).toHaveBeenCalledTimes(2);
    completions[1]!({ _tag: "Success", value: undefined });
  },
);

it.each([
  { outcome: "Success", host: "parent" },
  { outcome: "Failure", host: "parent" },
  { outcome: "Success", host: "another-host" },
] as const)(
  "closes only the settled side-chat tab after $outcome in $host",
  async ({ outcome, host }) => {
    setup();
    useRightPanelStore.setState(useRightPanelStore.getInitialState());
    const parentRef = scopeThreadRef(environmentId, ThreadId.make("parent"));
    const hostRef = scopeThreadRef(environmentId, ThreadId.make(host));
    const thread = threadInput("side", "main");
    using _panelHost = { [Symbol.dispose]: hostRightPanel(thread.activeThreadRef, hostRef) };
    const shell = makeThreadFixture({
      id: thread.activeThreadId,
      environmentId,
      lineage: {
        sideChat: true,
        relationshipToParent: "fork",
        parentThreadId: parentRef.threadId,
        rootThreadId: parentRef.threadId,
      },
    });
    let complete!: (result: unknown) => void;
    state.switchRef = vi.fn(
      () =>
        new Promise((resolve) => {
          complete = resolve;
        }),
    );
    const advance = vi.fn();
    using _advance = { [Symbol.dispose]: registerSettleAndAdvance(advance) };
    useRightPanelStore.getState().openThread(hostRef, ThreadId.make("sibling"));
    useRightPanelStore.getState().openThread(hostRef, thread.activeThreadId);
    await using screen = await render(
      <RestoreBranchHarness
        thread={thread}
        shell={shell}
        currentRouteThreadKeyRef={{ current: thread.routeThreadKey }}
        refreshGitStatus={() => {}}
        focusComposer={() => {}}
      />,
    );
    await screen.getByRole("button", { name: "Settle", exact: true }).click();
    expect(state.switchRef).toHaveBeenCalledWith(thread.activeThreadRef);
    expect(advance).not.toHaveBeenCalled();
    const surfaces = () =>
      Object.values(useRightPanelStore.getState().byThreadKey).flatMap((panel) => panel.surfaces);
    expect(surfaces().some((surface) => surface.id === "thread:side")).toBe(true);
    complete(
      outcome === "Success"
        ? { _tag: "Success", value: undefined }
        : { _tag: "Failure", cause: Cause.fail(new Error("settle refused")) },
    );
    await vi.waitFor(() =>
      expect(surfaces().some((surface) => surface.id === "thread:side")).toBe(
        outcome === "Failure",
      ),
    );
    expect(surfaces().some((surface) => surface.id === "thread:sibling")).toBe(true);
    expect(screen.router?.state.location.pathname).toBe("/");
  },
);

it.each([{ switchThread: false, resets: 1 }])(
  "a failed goal command resets the local send only on its own thread (switch: $switchThread)",
  async ({ switchThread, resets }) => {
    setup();
    const completions: Array<(result: unknown) => void> = [];
    state.switchRef = vi.fn(() => new Promise((resolve) => completions.push(resolve)));
    const resetLocalDispatch = vi.fn();
    const setThreadError = vi.fn();
    const threadA = threadInput("thread:a", "main");
    const threadB = threadInput("thread:b", "main");
    const currentRouteThreadKeyRef = { current: threadA.routeThreadKey };
    const harness = (thread: ThreadInput) => (
      <RestoreBranchHarness
        thread={thread}
        currentRouteThreadKeyRef={currentRouteThreadKeyRef}
        refreshGitStatus={() => undefined}
        focusComposer={() => undefined}
        resetLocalDispatch={resetLocalDispatch}
        setThreadError={setThreadError}
      />
    );
    await using screen = await render(harness(threadA));
    await page.getByRole("button", { name: "Clear goal" }).click();
    await vi.waitFor(() => expect(completions).toHaveLength(1));
    if (switchThread) {
      // ChatView stays mounted, so thread B's own send shares this local dispatch state.
      currentRouteThreadKeyRef.current = threadB.routeThreadKey;
      await screen.rerender(harness(threadB));
    }
    completions[0]!({ _tag: "Failure", cause: Cause.fail(new Error("clear failed")) });
    await vi.waitFor(() =>
      expect(setThreadError).toHaveBeenLastCalledWith(threadA.activeThreadId, "clear failed"),
    );
    expect(resetLocalDispatch).toHaveBeenCalledTimes(resets);
  },
);

it("uses upstream read eligibility for legacy bindings and keeps Mark Unread one-way", async () => {
  setup();
  const thread = threadInput("read", "main");
  const markThreadUnread = vi.fn();
  state.threadActions = { markThreadUnread };
  const now = "2026-03-09T10:05:00.000Z";
  const latestRun = {
    runId: RunId.make("run"),
    status: "completed" as const,
    assistantMessageId: null,
    requestedAt: now,
    startedAt: now,
    completedAt: now,
  };
  const shell = makeThreadFixture({
    environmentId,
    id: thread.activeThreadId,
    latestRun,
    lastVisitedAt: now,
  });
  state.readShell.mockReturnValue(shell);
  let shortcuts: Shortcuts | undefined;
  await using screen = await render(
    <RestoreBranchHarness
      thread={thread}
      shell={shell}
      currentRouteThreadKeyRef={{ current: thread.routeThreadKey }}
      refreshGitStatus={vi.fn()}
      focusComposer={vi.fn()}
      onShortcuts={(value) => {
        shortcuts = value;
      }}
    />,
  );
  const press = (
    key: "thread.toggleRead" | "thread.toggleUnread" | "thread.markUnread",
    repeat = false,
  ) =>
    shortcuts?.[key]({ event: new KeyboardEvent("keydown", { repeat }), terminalFocusOwner: null });
  expect(shortcuts?.["thread.toggleUnread"]).toBe(shortcuts?.["thread.toggleRead"]);
  press("thread.toggleUnread");
  expect(markThreadUnread).toHaveBeenCalledExactlyOnceWith(thread.activeThreadRef);
  state.readShell.mockReturnValue({ ...shell, lastVisitedAt: "2026-03-09T10:00:00.000Z" });
  press("thread.toggleUnread");
  expect(state.visited).toHaveBeenCalledTimes(1);
  press("thread.markUnread", true);
  press("thread.markUnread");
  expect(markThreadUnread).toHaveBeenCalledTimes(2);
  for (const blocked of [
    { ...shell, latestRun: { ...latestRun, status: "interrupted" as const } },
    { ...shell, latestRun: { ...latestRun, completedAt: null } },
    { ...shell, source: { ...shell.source, latestRunQuiet: true } },
  ]) {
    state.readShell.mockReturnValue(blocked);
    expect(press("thread.toggleUnread")).toBe(false);
  }
  expect(markThreadUnread).toHaveBeenCalledTimes(2);
  expect(state.visited).toHaveBeenCalledTimes(1);
  expect(screen.getByRole("button", { name: "Settle" })).toBeDefined();
});
