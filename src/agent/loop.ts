// The "Ask the reviews" agent: a manual tool-use loop on the Messages API, with read-only tools, a cap on tool calls
// and on cost, and a grounding check on the final answer that sends its errors back once.
//
// Manual rather than the SDK's tool runner: every model step is recorded and replayed offline (CI and the demo run with
// no key), the answer tool is checked by code before the loop ends, and the budget is reserved before each call.

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import type { Insights } from "../insights/aggregate.ts";
import { mask } from "../pipeline/mask.ts";
import { tokenUsageByModel, usesServerFallback, type Effort } from "../pipeline/model.ts";
import { costOf, maxRequestCost, type Budget, type TokenUsage } from "../pipeline/pricing.ts";
import { describeFinding } from "./finding.ts";
import { checkGrounding, collectEvidence, type Grounding } from "./ground.ts";
import { wordingErrors } from "./wording.ts";
import { AGENT_PROMPT_VERSION, agentSystemPrompt, ANSWER_TOOL_DESCRIPTION } from "./prompt.ts";
import { runTool, TOOL_DESCRIPTIONS, TOOL_NAMES, toolContext, toolInputSchema, ToolInputError, type ToolName } from "./tools.ts";

export const MAX_MODEL_CALLS = 12;
export const MAX_TOOL_CALLS = 8;
export const MAX_ANSWER_ATTEMPTS = 2;
export const AGENT_MAX_TOKENS = 4096;
const FALLBACK_BETA = "server-side-fallback-2026-07-01";

export const AnswerInput = z.strictObject({
  status: z.enum(["answered", "cannot_answer"]),
  answer: z.string().describe("The answer for the manager, plain text, reviews cited as [review_id]."),
});
export type Answer = z.infer<typeof AnswerInput>;

export type Params = Anthropic.Beta.MessageCreateParamsNonStreaming;
type Block = Anthropic.Beta.BetaContentBlock;

export interface StepResponse {
  stop_reason: string | null;
  refusal_category: string | null;
  content: Block[];
  served_model: string;
  usage: Record<string, TokenUsage>;
  cost_usd: number;
  latency_ms: number;
}

export interface AgentClient {
  readonly model: string;
  readonly effort: Effort;
  call(questionId: string, params: Params): Promise<StepResponse>;
  isLive?(params: Params): boolean;
}

/** Each step is keyed on the whole request: model, effort, instructions, tools and the conversation so far. */
export const stepKey = (params: Params) => createHash("sha256").update(JSON.stringify([AGENT_PROMPT_VERSION, params])).digest("hex");

export class AgentReplayMissingError extends Error {
  override name = "AgentReplayMissingError";
}

export class AgentReplayClient implements AgentClient {
  readonly model: string;
  readonly effort: Effort;
  private readonly dir: string;
  constructor(dir: string, model: string, effort: Effort) {
    this.dir = dir;
    this.model = model;
    this.effort = effort;
  }
  path(params: Params) {
    return `${this.dir}/${this.model}/${stepKey(params)}.json`;
  }
  has(params: Params) {
    return existsSync(this.path(params));
  }
  /** A replay reads a file: nothing to reserve against a budget. */
  isLive() {
    return false;
  }
  async call(questionId: string, params: Params): Promise<StepResponse> {
    const path = this.path(params);
    if (!existsSync(path)) throw new AgentReplayMissingError(`No recording for ${questionId} (${path}). Run npm run ask -- --mode fill.`);
    return (JSON.parse(readFileSync(path, "utf8")) as { response: StepResponse }).response;
  }
}

export class AgentLiveClient implements AgentClient {
  readonly model: string;
  readonly effort: Effort;
  private readonly client: Anthropic;
  constructor(model: string, effort: Effort, client = new Anthropic({ maxRetries: 2 })) {
    this.model = model;
    this.effort = effort;
    this.client = client;
  }
  async call(_questionId: string, params: Params): Promise<StepResponse> {
    const started = performance.now();
    const message = await this.client.beta.messages.create(params);
    const usage = tokenUsageByModel(message, this.model);
    return {
      stop_reason: message.stop_reason,
      refusal_category: message.stop_reason === "refusal" ? (message.stop_details?.category ?? null) : null,
      content: message.content,
      served_model: message.model,
      usage,
      cost_usd: costOf(usage),
      latency_ms: Math.round(performance.now() - started),
    };
  }
}

/** Live calls written to disk for replay; with `replay`, only the steps not yet recorded go to the API (fill). */
export class AgentRecordingClient implements AgentClient {
  readonly model: string;
  readonly effort: Effort;
  liveCalls = 0;
  private readonly live: AgentClient;
  private readonly dir: string;
  private readonly replay: AgentReplayClient | undefined;
  constructor(live: AgentClient, dir: string, replay?: AgentReplayClient) {
    this.live = live;
    this.dir = dir;
    this.replay = replay;
    this.model = live.model;
    this.effort = live.effort;
  }
  isLive(params: Params) {
    return !this.replay?.has(params);
  }
  async call(questionId: string, params: Params): Promise<StepResponse> {
    if (this.replay?.has(params)) return this.replay.call(questionId, params);
    this.liveCalls++;
    const response = await this.live.call(questionId, params);
    mkdirSync(`${this.dir}/${this.model}`, { recursive: true });
    const record = { key: stepKey(params), prompt_version: AGENT_PROMPT_VERSION, question_id: questionId, recorded_at: new Date().toISOString(), response };
    writeFileSync(`${this.dir}/${this.model}/${record.key}.json`, JSON.stringify(record, null, 2) + "\n");
    return response;
  }
}

export interface ToolStep {
  tool: ToolName | "answer";
  input: unknown;
  /** The result as the model received it; for the answer tool, the grounding errors when it was refused. */
  result: unknown;
  is_error: boolean;
}

export interface AgentRun {
  question_id: string;
  question: string;
  model: string;
  effort: Effort;
  status: "answered" | "cannot_answer" | "rejected" | "no_answer" | "refusal";
  answer: Answer | null;
  grounding: Grounding | null;
  /** Answer attempts refused by the grounding check before the accepted one. */
  answer_corrections: number;
  steps: ToolStep[];
  model_calls: number;
  tool_calls: number;
  cost_usd: number;
  latency_ms: number;
  usage: TokenUsage;
}

export function agentTools(): Anthropic.Beta.BetaTool[] {
  const tools: Anthropic.Beta.BetaTool[] = TOOL_NAMES.map((name) => ({
    name,
    description: TOOL_DESCRIPTIONS[name],
    input_schema: toolInputSchema(name) as Anthropic.Beta.BetaTool.InputSchema,
    strict: true,
  }));
  const answerSchema = z.toJSONSchema(AnswerInput) as Record<string, unknown>;
  delete answerSchema.$schema;
  tools.push({ name: "answer", description: ANSWER_TOOL_DESCRIPTION, input_schema: answerSchema as Anthropic.Beta.BetaTool.InputSchema, strict: true });
  return tools;
}

const bytes = (v: unknown) => new TextEncoder().encode(JSON.stringify(v)).length;

export async function askAgent(
  insights: Insights,
  question: { id: string; text: string },
  client: AgentClient,
  budget?: Budget,
): Promise<AgentRun> {
  const ctx = toolContext(insights);
  const system = agentSystemPrompt(insights);
  const tools = agentTools();
  // A question typed by a person can carry personal data: it is masked like a review, before anything is sent or kept.
  const hotels = insights.hotels.map((h) => h.name);
  const asked = mask(question.text, { hotels, reviewIds: insights.reviews.map((r) => r.id) }).text;
  const messages: Anthropic.Beta.BetaMessageParam[] = [{ role: "user", content: asked }];
  const withFallback = usesServerFallback(client.model);
  const run: AgentRun = {
    question_id: question.id,
    question: asked,
    model: client.model,
    effort: client.effort,
    status: "no_answer",
    answer: null,
    grounding: null,
    answer_corrections: 0,
    steps: [],
    model_calls: 0,
    tool_calls: 0,
    cost_usd: 0,
    latency_ms: 0,
    usage: { input: 0, output: 0, cache_read: 0, cache_write: 0 },
  };
  const toolResults: unknown[] = [];
  let answerAttempts = 0;
  let nudged = false;

  while (run.model_calls < MAX_MODEL_CALLS) {
    const params: Params = {
      model: client.model,
      max_tokens: AGENT_MAX_TOKENS,
      system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }],
      tools,
      messages: structuredClone(messages),
      output_config: { effort: client.effort },
      ...(withFallback ? { betas: [FALLBACK_BETA], fallbacks: "default" as const } : {}),
    };
    const live = client.isLive?.(params) ?? true;
    // Bytes bound tokens from above; the reservation covers the whole request and the longest possible output.
    const reservation = live ? maxRequestCost(client.model, withFallback, bytes([system, tools, messages]), AGENT_MAX_TOKENS) : 0;
    budget?.reserve(reservation);
    const response = await client.call(question.id, params);
    budget?.settle(reservation, live ? response.cost_usd : 0);
    run.model_calls++;
    run.cost_usd += response.cost_usd;
    run.latency_ms += response.latency_ms;
    for (const u of Object.values(response.usage)) {
      run.usage.input += u.input;
      run.usage.output += u.output;
      run.usage.cache_read += u.cache_read;
      run.usage.cache_write += u.cache_write;
    }
    if (response.stop_reason === "refusal") {
      run.status = "refusal";
      return run;
    }
    messages.push({ role: "assistant", content: response.content as Anthropic.Beta.BetaContentBlockParam[] });
    const calls = response.content.filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use");
    if (calls.length === 0) {
      // Ended without the answer tool: ask once, then give up.
      if (nudged) return run;
      nudged = true;
      messages.push({ role: "user", content: "Call the answer tool with your final answer." });
      continue;
    }
    const results: Anthropic.Beta.BetaToolResultBlockParam[] = [];
    // Data tools first, so an answer given in the same turn is checked against everything returned so far.
    for (const call of [...calls.filter((c) => c.name !== "answer"), ...calls.filter((c) => c.name === "answer")]) {
      if (call.name === "answer") {
        answerAttempts++;
        const parsed = AnswerInput.safeParse(call.input);
        const grounding = parsed.success
          ? checkGrounding(parsed.data.answer, collectEvidence([asked], toolResults), insights.period.week_starts.length, hotels)
          : { ok: false, errors: [parsed.error.message], citations: [], figures: [], quotes: [] };
        run.grounding = grounding;
        const wording = parsed.success ? wordingErrors(parsed.data.answer) : [];
        if (grounding.ok && wording.length === 0 && parsed.success) {
          run.steps.push({ tool: "answer", input: call.input, result: null, is_error: false });
          run.answer = parsed.data;
          run.status = parsed.data.status;
          return run;
        }
        const found = [...grounding.errors, ...wording];
        const errors = `Rejected by the checks:\n${found.map((e) => `- ${e}`).join("\n")}\nFix these and call answer again.`;
        run.steps.push({ tool: "answer", input: call.input, result: found, is_error: true });
        if (answerAttempts >= MAX_ANSWER_ATTEMPTS) {
          run.answer = parsed.success ? parsed.data : null;
          run.status = "rejected";
          return run;
        }
        run.answer_corrections++;
        results.push({ type: "tool_result", tool_use_id: call.id, content: errors, is_error: true });
        continue;
      }
      if (!(TOOL_NAMES as string[]).includes(call.name)) {
        results.push({ type: "tool_result", tool_use_id: call.id, content: `Unknown tool ${call.name}.`, is_error: true });
        continue;
      }
      if (run.tool_calls >= MAX_TOOL_CALLS) {
        results.push({ type: "tool_result", tool_use_id: call.id, content: "Tool budget spent: call answer now with what you have.", is_error: true });
        continue;
      }
      run.tool_calls++;
      try {
        const result = runTool(ctx, call.name as ToolName, call.input);
        toolResults.push(result);
        run.steps.push({ tool: call.name as ToolName, input: call.input, result, is_error: false });
        // The line computed by code comes first: the model does not have to rank or add up the rows itself. Every figure of
        // the line is in the result too, so the evidence check reads the result only.
        results.push({ type: "tool_result", tool_use_id: call.id, content: JSON.stringify({ finding: describeFinding(call.name, result), ...(result as object) }) });
      } catch (error) {
        if (!(error instanceof ToolInputError)) throw error;
        run.steps.push({ tool: call.name as ToolName, input: call.input, result: error.message, is_error: true });
        results.push({ type: "tool_result", tool_use_id: call.id, content: error.message, is_error: true });
      }
    }
    messages.push({ role: "user", content: results });
  }
  return run;
}
