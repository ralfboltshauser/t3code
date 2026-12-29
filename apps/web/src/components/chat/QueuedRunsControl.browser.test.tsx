import { RegistryContext } from "@effect/atom-react";
import type { EnvironmentThreadState } from "@t3tools/client-runtime/state/threads";
import { RunId, MessageId, ThreadId } from "@t3tools/contracts/baseSchemas";
import * as Option from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import type * as Atom from "effect/reactivity/Atom";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";
import { createRef, Profiler, type ComponentProps } from "react";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

const state = vi.hoisted(() => ({
  threadState: null as unknown as Atom.Writable<AsyncResult.AsyncResult<EnvironmentThreadState>>,
  workflow: null as unknown,
  commandResult: undefined as unknown,
  projection: undefined as unknown,
  dispatch: vi.fn(async (_input: unknown): Promise<unknown> => undefined),
  commandCalls: 0,
}));

vi.mock(import("@t3tools/client-runtime/state/thread-workflows"), async (importOriginal) => ({
  ...(await importOriginal()),
  deriveThreadQueueWorkflowState: (() => state.workflow) as never,
}));

vi.mock(import("../../state/entities"), async (importOriginal) => {
  const original = await importOriginal();
  return {
    ...original,
    useQuietThreadProjection: ((...args: Parameters<typeof original.useQuietThreadProjection>) => {
      const actual = original.useQuietThreadProjection(...args);
      return state.projection === undefined ? actual : state.projection;
    }) as never,
    useQuietThreadShell: ((target: { readonly environmentId: string } | null) =>
      target === null || target.environmentId === "environment:linked"
        ? null
        : { title: "Release lead" }) as never,
  };
});

vi.mock(import("../../state/environments"), async (importOriginal) => ({
  ...(await importOriginal()),
  useEnvironmentLabel: ((environmentId: string | null) =>
    environmentId === "environment:linked" ? "Linked" : null) as never,
}));

vi.mock(import("../../state/query"), async (importOriginal) => ({
  ...(await importOriginal()),
  useEnvironmentQuery: (() => ({
    data: { tasks: [{ id: "task:webhook", title: "PR dispatcher" }] },
  })) as never,
}));

// Model mention chips read the environment's provider models from its server config.
vi.mock(import("../../state/server"), async (importOriginal) => {
  const actual = await importOriginal();
  const { Atom } = await import("effect/reactivity");
  const config = Atom.make({
    environment: { platform: { os: "linux" }, capabilities: {} },
    availableEditors: [],
    settings: { providerInstances: {} },
    providers: [
      {
        instanceId: "codex",
        driver: "codex",
        displayName: "Codex",
        models: [{ slug: "gpt-6.1", name: "GPT-6.1", isCustom: false, capabilities: {} }],
      },
    ],
  });
  return {
    ...actual,
    serverEnvironment: {
      ...actual.serverEnvironment,
      configValueAtom: (() => config) as never,
    },
  };
});

// The thread detail atoms are real, fed by one state atom the test writes.
vi.mock(import("../../state/threads"), async (importOriginal) => {
  const { createEnvironmentThreadDetailAtoms, EMPTY_ENVIRONMENT_THREAD_STATE } =
    await import("@t3tools/client-runtime/state/threads");
  const { AsyncResult, Atom } = await import("effect/reactivity");
  const Option = await import("effect/Option");
  const { makeThreadProjectionFixture } = await import("../../test-fixtures");
  state.threadState = Atom.make<AsyncResult.AsyncResult<EnvironmentThreadState>>(
    AsyncResult.success({
      ...EMPTY_ENVIRONMENT_THREAD_STATE,
      data: Option.some(makeThreadProjectionFixture()),
    }),
  ).pipe(Atom.keepAlive);
  const original = await importOriginal();
  return {
    ...original,
    environmentThreadDetails: createEnvironmentThreadDetailAtoms(() => state.threadState),
  };
});

vi.mock(import("../../state/use-atom-command"), async (importOriginal) => ({
  ...(await importOriginal()),
  useAtomCommand: (() => state.dispatch) as never,
}));

vi.mock(import("../../assets/assetUrls"), async (importOriginal) => ({
  ...(await importOriginal()),
  useAssetUrls: ((_environmentId: never, resources: ReadonlyArray<{ attachmentId: string }>) =>
    resources.map((resource) => `https://assets.test/${resource.attachmentId}`)) as never,
}));

import "~/index.css";
import { EMPTY_ENVIRONMENT_THREAD_STATE } from "@t3tools/client-runtime/state/threads";

import { act, render as renderUi } from "../../../test/render";
import { makeStreamingTimelineFixture, makeThreadProjectionFixture } from "../../test-fixtures";
import { QueuedRunsControl, type QueuedRunsControlHandle } from "./QueuedRunsControl";

function setup() {
  state.workflow = null;
  state.projection = undefined;
  state.commandResult = undefined;
  state.commandCalls = 0;
  state.dispatch.mockReset();
  state.dispatch.mockImplementation(async () => {
    state.commandCalls++;
    return state.commandResult;
  });
}

const baseProps = {
  canOperateThread: true,
  environmentId: "environment:test" as never,
  optimisticMessages: [],
  threadId: "thread:test" as never,
  editingRunId: null,
  editBlockedReason: null,
  onEditQueuedRun: () => undefined,
  onCancelEdit: () => undefined,
  timestampFormat: "locale",
  onOpenThread: () => undefined,
  onImageExpand: () => undefined,
} satisfies ComponentProps<typeof QueuedRunsControl>;

async function renderQueue(props: Partial<ComponentProps<typeof QueuedRunsControl>> = {}) {
  return renderUi(<QueuedRunsControl {...baseProps} {...props} />);
}

it("does not re-render while assistant text streams into the thread", async () => {
  setup();
  state.workflow = {
    activeRun: { id: "run:active" },
    canPromoteToSteer: true,
    queuedRuns: [
      {
        run: { id: "run:queued", userMessageId: "message:queued" },
        text: "Run the tests next",
        attachments: [],
      },
    ],
  };
  const base = makeThreadProjectionFixture();
  // Each delta replaces only the streaming reply; every other item keeps its identity.
  const timeline = makeStreamingTimelineFixture().visibleTurnItems;
  const thread = (text: string, done = false) => {
    const items = timeline.map((entry) =>
      entry.item.type === "assistant_message" && entry.item.streaming
        ? {
            ...entry,
            item: done
              ? { ...entry.item, text, streaming: false, status: "completed" as const }
              : { ...entry.item, text },
          }
        : entry,
    );
    return AsyncResult.success<EnvironmentThreadState>({
      ...EMPTY_ENVIRONMENT_THREAD_STATE,
      data: Option.some({
        ...base,
        turnItems: items.map(({ item }) => item),
        visibleTurnItems: items,
      }),
    });
  };
  const registry = AtomRegistry.make();
  await using stack = new AsyncDisposableStack();
  stack.defer(() => registry.dispose());
  registry.set(state.threadState, thread("Hel"));
  let renders = 0;
  await using _screen = await renderUi(
    <RegistryContext.Provider value={registry}>
      <Profiler id="queue" onRender={() => (renders += 1)}>
        <QueuedRunsControl {...baseProps} />
      </Profiler>
    </RegistryContext.Provider>,
  );
  await expect.element(page.getByText("Run the tests next", { exact: true })).toBeVisible();
  const settled = renders;

  await act(() => registry.set(state.threadState, thread("Hello")));
  await act(() => registry.set(state.threadState, thread("Hello there")));
  expect(renders).toBe(settled);

  await act(() => registry.set(state.threadState, thread("Hello there", true)));
  expect(renders).toBeGreaterThan(settled);
});

it("keeps the send shortcut without sending while editing the first queued message", async () => {
  setup();
  const firstRunId = RunId.make("run:first");
  const secondRunId = RunId.make("run:second");
  state.workflow = {
    activeRun: { id: "run:active" },
    canPromoteToSteer: true,
    queuedRuns: [
      {
        run: { id: firstRunId, userMessageId: "message:first" },
        text: "First follow up",
        attachments: [],
        stopBlocksPromotion: false,
      },
      {
        run: { id: secondRunId, userMessageId: "message:second" },
        text: "Second follow up",
        attachments: [],
        stopBlocksPromotion: false,
      },
    ],
  };
  const ref = createRef<QueuedRunsControlHandle>();
  await using screen = await renderQueue({ ref, editingRunId: firstRunId });

  await expect.element(page.getByText("First follow up", { exact: true })).toBeVisible();
  expect(ref.current?.steerNext(false)).toBe(true);
  expect(state.commandCalls).toBe(0);

  await screen.rerender(<QueuedRunsControl {...baseProps} ref={ref} editingRunId={secondRunId} />);
  await act(async () => {
    expect(ref.current?.steerNext(false)).toBe(true);
  });
  expect(state.commandCalls).toBe(1);
  const moveDown = page.getByRole("button", { name: "Move down" });
  await expect.element(moveDown).toBeEnabled();
  await screen.rerender(<QueuedRunsControl {...baseProps} canOperateThread={false} />);
  await expect.element(moveDown).not.toBeInTheDocument();
});

it("shows a queued code fragment with its first line's indentation", async () => {
  setup();
  const fragment = "  retries: 3\n  timeout: 30";
  state.workflow = {
    activeRun: { id: "run:active" },
    canPromoteToSteer: false,
    queuedRuns: [
      {
        run: { id: RunId.make("run:indented"), userMessageId: "message:indented" },
        text: fragment,
        attachments: [],
        stopBlocksPromotion: false,
      },
    ],
  };
  await using _screen = await renderQueue();

  const bubble = page.getByText("retries: 3", { exact: false });
  await expect.element(bubble).toBeVisible();
  expect(bubble.element().textContent).toBe(fragment);
});

it("shows model mentions in a queued message as chips", async () => {
  setup();
  state.workflow = {
    activeRun: { id: "run:active" },
    canPromoteToSteer: false,
    queuedRuns: [
      {
        run: { id: RunId.make("run:mention"), userMessageId: "message:mention" },
        text: "Compare with model:codex/gpt-6.1 next",
        attachments: [],
        stopBlocksPromotion: false,
      },
    ],
  };
  await using _screen = await renderQueue();

  await expect
    .element(page.getByRole("button", { name: "Model GPT-6.1. Show details" }))
    .toBeVisible();
  await expect
    .element(page.getByText("model:codex/gpt-6.1", { exact: false }))
    .not.toBeInTheDocument();
});

function queuedWorkflow() {
  return {
    activeRun: { id: "run:active" },
    canPromoteToSteer: true,
    queuedRuns: [1, 2].map((ordinal) => ({
      run: {
        id: RunId.make(`run:${ordinal}`),
        userMessageId: MessageId.make(`message:${ordinal}`),
        ordinal,
      },
      text: `Queued ${ordinal}`,
      attachments: [],
    })),
  };
}

it("sends the newest queued message through Send now without duplicate dispatches", async () => {
  setup();
  state.projection = { projection: { messages: [] } };
  const workflow = queuedWorkflow();
  // Queue order can differ from submission order.
  workflow.queuedRuns.reverse();
  state.workflow = workflow;
  let resolveDispatch!: () => void;
  const dispatch = new Promise<void>((resolve) => {
    resolveDispatch = resolve;
  });
  state.dispatch.mockImplementation(() => dispatch);
  const ref = createRef<QueuedRunsControlHandle>();
  await using _screen = await renderQueue({ ref });

  expect(ref.current?.sendLatest()).toBe(true);
  expect(ref.current?.sendLatest()).toBe(true);
  resolveDispatch();
  await vi.waitFor(() =>
    expect(state.dispatch).toHaveBeenCalledExactlyOnceWith({
      environmentId: baseProps.environmentId,
      input: {
        threadId: baseProps.threadId,
        queuedRunId: "run:2",
        targetRunId: "run:active",
      },
    }),
  );
});

it("waits for the exact optimistic message instead of sending an older queued row", async () => {
  setup();
  state.projection = { projection: { messages: [] } };
  const workflow = queuedWorkflow();
  state.workflow = workflow;
  const ref = createRef<QueuedRunsControlHandle>();
  const optimistic = {
    id: MessageId.make("message:pending"),
    inputIntent: "queued_turn" as const,
    text: "Latest message",
  };
  const props = { ref, optimisticMessages: [optimistic] };
  await using screen = await renderQueue(props);

  expect(ref.current?.sendLatest()).toBe(true);
  expect(ref.current?.sendLatest()).toBe(true);
  expect(state.dispatch).not.toHaveBeenCalled();

  state.projection = { projection: { messages: [{ id: optimistic.id }] } };
  state.workflow = {
    ...workflow,
    queuedRuns: [
      ...workflow.queuedRuns,
      {
        run: { id: "run:pending", userMessageId: optimistic.id, ordinal: 3 },
        text: optimistic.text,
        attachments: [],
      },
    ],
  };
  await screen.rerender(<QueuedRunsControl {...baseProps} {...props} />);
  await vi.waitFor(() =>
    expect(state.dispatch).toHaveBeenCalledExactlyOnceWith({
      environmentId: baseProps.environmentId,
      input: {
        threadId: baseProps.threadId,
        queuedRunId: "run:pending",
        targetRunId: "run:active",
      },
    }),
  );
});

it.each(["removed", "target changed", "thread changed"])(
  "drops pending promotion when the message is %s",
  async (change) => {
    setup();
    state.projection = { projection: { messages: [] } };
    const workflow = queuedWorkflow();
    state.workflow = workflow;
    const ref = createRef<QueuedRunsControlHandle>();
    const optimistic = {
      id: MessageId.make("message:pending"),
      inputIntent: "queued_turn" as const,
      text: "Latest message",
    };
    await using screen = await renderQueue({ ref, optimisticMessages: [optimistic] });
    expect(ref.current?.sendLatest()).toBe(true);
    const nextProps = {
      ...baseProps,
      ref,
      threadId: change === "thread changed" ? ThreadId.make("thread:other") : baseProps.threadId,
      optimisticMessages: change === "removed" ? [] : [optimistic],
    };
    state.workflow = {
      ...workflow,
      activeRun: { id: change === "target changed" ? "run:other" : "run:active" },
    };
    await screen.rerender(<QueuedRunsControl {...nextProps} />);
    state.projection = { projection: { messages: [{ id: optimistic.id }] } };
    state.workflow = {
      ...workflow,
      queuedRuns: [
        {
          run: { id: "run:pending", userMessageId: optimistic.id, ordinal: 3 },
          text: optimistic.text,
          attachments: [],
        },
      ],
    };
    await screen.rerender(<QueuedRunsControl {...nextProps} />);
    expect(state.dispatch).not.toHaveBeenCalled();
  },
);

it.each(["fresh context", "unsupported steering", "editing", "question"])(
  "keeps the message queued during %s",
  async (block) => {
    setup();
    state.projection = { projection: { messages: [] } };
    const workflow = queuedWorkflow();
    state.workflow = {
      ...workflow,
      canPromoteToSteer: block !== "unsupported steering",
      queuedRuns: workflow.queuedRuns.map((entry) => ({
        ...entry,
        run: { ...entry.run, freshContext: block === "fresh context" },
      })),
    };
    const ref = createRef<QueuedRunsControlHandle>();
    await using screen = await renderQueue({
      ref,
      editingRunId: block === "editing" ? RunId.make("run:2") : null,
      editBlockedReason: block === "question" ? "Answer the question first" : null,
    });
    expect(ref.current?.sendLatest()).toBe(false);
    expect(state.dispatch).not.toHaveBeenCalled();
    await expect.element(screen.getByText("Queued 2", { exact: true })).toBeVisible();
  },
);
