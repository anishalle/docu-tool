import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { basename, isAbsolute, relative, resolve } from "node:path";
import { openWorkspace } from "./store.js";
import type {
  AssembledBenchmarkInput,
  BenchmarkFactCheck,
  BenchmarkFactCheckResult,
  BenchmarkReadSpec,
  BenchmarkResult,
  BenchmarkScenario,
  BenchmarkSourceBreakdown,
  BenchmarkSuiteResult,
  TokenEstimate,
  TokenEstimator
} from "./types.js";

export const DEFAULT_BENCHMARK_ESTIMATOR_NAME = "codex_proxy_chars_div4_v1";

const defaultTokenEstimator: TokenEstimator = {
  name: DEFAULT_BENCHMARK_ESTIMATOR_NAME,
  estimate(text: string): TokenEstimate {
    const normalized = normalizeText(text);
    return {
      estimator: DEFAULT_BENCHMARK_ESTIMATOR_NAME,
      chars: normalized.length,
      lines: countLines(normalized),
      estimatedTokens: normalized.length === 0 ? 0 : Math.ceil(normalized.length / 4)
    };
  }
};

function normalizeText(text: string): string {
  return text.replace(/\r\n/g, "\n");
}

function countLines(text: string): number {
  return text.length === 0 ? 0 : text.split("\n").length;
}

function ensureFilePathInsideRepo(repoRoot: string, candidatePath: string): string {
  const absolutePath = isAbsolute(candidatePath) ? candidatePath : resolve(repoRoot, candidatePath);
  const repoRelative = relative(repoRoot, absolutePath);

  if (repoRelative.startsWith("..") || repoRelative === "") {
    if (repoRelative === "") {
      throw new Error(`Benchmark read path must point to a file, not the repo root: ${candidatePath}`);
    }

    throw new Error(`Benchmark read path must stay inside the repo: ${candidatePath}`);
  }

  if (!existsSync(absolutePath) || !statSync(absolutePath).isFile()) {
    throw new Error(`Benchmark read path does not exist or is not a file: ${candidatePath}`);
  }

  return absolutePath;
}

function renderSourceBlock(label: string, text: string): string {
  return `## ${label}\n${normalizeText(text).trimEnd()}\n\n`;
}

function buildSourceBreakdown(
  kind: BenchmarkSourceBreakdown["kind"],
  label: string,
  text: string,
  estimator: TokenEstimator,
  path?: string
): { blockText: string; source: BenchmarkSourceBreakdown } {
  const blockText = renderSourceBlock(label, text);
  const estimate = estimator.estimate(blockText);

  return {
    blockText,
    source: {
      kind,
      label,
      path,
      chars: estimate.chars,
      lines: estimate.lines,
      estimatedTokens: estimate.estimatedTokens
    }
  };
}

function readSourceFile(repoRoot: string, spec: BenchmarkReadSpec, estimator: TokenEstimator): {
  blockText: string;
  source: BenchmarkSourceBreakdown;
} {
  const absolutePath = ensureFilePathInsideRepo(repoRoot, spec.path);
  const repoRelativePath = relative(repoRoot, absolutePath);
  const fileText = readFileSync(absolutePath, "utf8");
  const label = spec.label?.trim() || repoRelativePath;
  return buildSourceBreakdown("file", label, fileText, estimator, repoRelativePath);
}

function assembleWorkflowInput(
  workflow: "docu" | "baseline",
  repoRoot: string,
  scenario: BenchmarkScenario,
  estimator: TokenEstimator
): AssembledBenchmarkInput {
  const sources: BenchmarkSourceBreakdown[] = [];
  const blocks: string[] = [];

  if (workflow === "docu") {
    const workspace = openWorkspace(repoRoot);

    try {
      const task = scenario.docu.task?.trim() || scenario.task;
      const pack = workspace.generatePack({
        task,
        maxItems: scenario.docu.maxItems ?? 10,
        includeCold: scenario.docu.includeCold ?? false
      });
      const packSource = buildSourceBreakdown("docu_pack", `docu pack: ${task}`, pack.text, estimator);
      blocks.push(packSource.blockText);
      sources.push(packSource.source);
    } finally {
      workspace.close();
    }

    for (const spec of scenario.docu.reads ?? []) {
      const fileSource = readSourceFile(repoRoot, spec, estimator);
      blocks.push(fileSource.blockText);
      sources.push(fileSource.source);
    }
  } else {
    for (const spec of scenario.baseline.reads) {
      const fileSource = readSourceFile(repoRoot, spec, estimator);
      blocks.push(fileSource.blockText);
      sources.push(fileSource.source);
    }
  }

  const text = blocks.join("");
  const estimate = estimator.estimate(text);

  return {
    workflow,
    text,
    sources,
    estimator: estimate.estimator,
    chars: estimate.chars,
    lines: estimate.lines,
    estimatedTokens: estimate.estimatedTokens
  };
}

function matchesPattern(text: string, factCheck: BenchmarkFactCheck): boolean {
  if ((factCheck.mode ?? "substring") === "regex") {
    return new RegExp(factCheck.pattern, "m").test(text);
  }

  return text.includes(factCheck.pattern);
}

function evaluateFactChecks(
  scenario: BenchmarkScenario,
  docuText: string,
  baselineText: string
): BenchmarkFactCheckResult[] {
  return (scenario.factChecks ?? []).map((factCheck) => {
    const expectedIn = factCheck.expectedIn ?? "both";
    const mode = factCheck.mode ?? "substring";
    const docuFound = matchesPattern(docuText, factCheck);
    const baselineFound = matchesPattern(baselineText, factCheck);
    const docuPassed = expectedIn === "docu" || expectedIn === "both" ? docuFound : !docuFound;
    const baselinePassed = expectedIn === "baseline" || expectedIn === "both" ? baselineFound : !baselineFound;

    return {
      id: factCheck.id,
      description: factCheck.description,
      expectedIn,
      mode,
      pattern: factCheck.pattern,
      docuPassed,
      baselinePassed
    };
  });
}

function validateScenario(scenario: BenchmarkScenario): BenchmarkScenario {
  if (!scenario.name?.trim()) {
    throw new Error("Benchmark scenario name is required.");
  }

  if (!scenario.task?.trim()) {
    throw new Error(`Benchmark scenario "${scenario.name}" must define a task.`);
  }

  if (!Array.isArray(scenario.baseline?.reads) || scenario.baseline.reads.length === 0) {
    throw new Error(`Benchmark scenario "${scenario.name}" must define at least one baseline read.`);
  }

  return scenario;
}

export function estimatePromptTokens(text: string, estimator: TokenEstimator = defaultTokenEstimator): TokenEstimate {
  return estimator.estimate(text);
}

export function loadBenchmarkScenario(scenarioPath: string): BenchmarkScenario {
  const raw = readFileSync(scenarioPath, "utf8");
  return validateScenario(JSON.parse(raw) as BenchmarkScenario);
}

export function loadBenchmarkScenarios(targetPath: string): BenchmarkScenario[] {
  if (!existsSync(targetPath)) {
    throw new Error(`Benchmark scenario path does not exist: ${targetPath}`);
  }

  if (statSync(targetPath).isDirectory()) {
    const filePaths = readdirSync(targetPath)
      .filter((entry) => entry.endsWith(".json"))
      .sort((left, right) => left.localeCompare(right))
      .map((entry) => resolve(targetPath, entry));

    if (filePaths.length === 0) {
      throw new Error(`No benchmark scenario files found in ${targetPath}`);
    }

    return filePaths.map(loadBenchmarkScenario);
  }

  return [loadBenchmarkScenario(targetPath)];
}

export function assembleBenchmarkInputs(
  scenario: BenchmarkScenario,
  repoRoot: string,
  estimator: TokenEstimator = defaultTokenEstimator
): { docu: AssembledBenchmarkInput; baseline: AssembledBenchmarkInput } {
  return {
    docu: assembleWorkflowInput("docu", repoRoot, scenario, estimator),
    baseline: assembleWorkflowInput("baseline", repoRoot, scenario, estimator)
  };
}

export function runBenchmarkScenario(
  scenario: BenchmarkScenario,
  repoRoot: string,
  estimator: TokenEstimator = defaultTokenEstimator
): BenchmarkResult {
  const inputs = assembleBenchmarkInputs(scenario, repoRoot, estimator);
  const factChecks = evaluateFactChecks(scenario, inputs.docu.text, inputs.baseline.text);
  const absoluteSavings = inputs.baseline.estimatedTokens - inputs.docu.estimatedTokens;
  const percentSavings =
    inputs.baseline.estimatedTokens === 0
      ? 0
      : Number(((absoluteSavings / inputs.baseline.estimatedTokens) * 100).toFixed(2));
  const docuFactChecksPassed = factChecks.every((factCheck) => factCheck.docuPassed);
  const baselineFactChecksPassed = factChecks.every((factCheck) => factCheck.baselinePassed);

  return {
    scenario,
    docu: inputs.docu,
    baseline: inputs.baseline,
    absoluteSavings,
    percentSavings,
    factChecks,
    docuFactChecksPassed,
    baselineFactChecksPassed,
    resultValid: docuFactChecksPassed && baselineFactChecksPassed
  };
}

export function runBenchmarkSuite(
  scenarios: BenchmarkScenario[],
  repoRoot: string,
  estimator: TokenEstimator = defaultTokenEstimator
): BenchmarkSuiteResult {
  const results = scenarios.map((scenario) => runBenchmarkScenario(scenario, repoRoot, estimator));
  const docuTokens = results.reduce((total, result) => total + result.docu.estimatedTokens, 0);
  const baselineTokens = results.reduce((total, result) => total + result.baseline.estimatedTokens, 0);
  const absoluteSavings = baselineTokens - docuTokens;
  const percentSavings = baselineTokens === 0 ? 0 : Number(((absoluteSavings / baselineTokens) * 100).toFixed(2));

  return {
    estimator: estimator.name,
    results,
    docuTokens,
    baselineTokens,
    absoluteSavings,
    percentSavings,
    allResultsValid: results.every((result) => result.resultValid)
  };
}

function formatPercent(value: number): string {
  return `${value.toFixed(2)}%`;
}

function formatFactChecks(result: BenchmarkResult): string[] {
  if (result.factChecks.length === 0) {
    return ["- None"];
  }

  return result.factChecks.map(
    (factCheck) =>
      `- ${factCheck.id}: docu=${factCheck.docuPassed ? "pass" : "fail"}, baseline=${factCheck.baselinePassed ? "pass" : "fail"} (${factCheck.expectedIn})`
  );
}

function formatSourceBreakdown(input: AssembledBenchmarkInput): string[] {
  return input.sources.map(
    (source) =>
      `- ${source.label}${source.path ? ` (${source.path})` : ""}: ${source.estimatedTokens} tokens, ${source.lines} lines`
  );
}

export function renderBenchmarkMarkdown(result: BenchmarkSuiteResult): string {
  const lines = [
    "# Benchmark Results",
    "",
    `Estimator: ${result.estimator}`,
    `Scenarios: ${result.results.length}`,
    `Baseline tokens: ${result.baselineTokens}`,
    `Docu tokens: ${result.docuTokens}`,
    `Absolute savings: ${result.absoluteSavings}`,
    `Percent savings: ${formatPercent(result.percentSavings)}`,
    `All results valid: ${result.allResultsValid ? "yes" : "no"}`,
    "",
    "| Scenario | Baseline | Docu | Saved | Saved % | Valid |",
    "| --- | ---: | ---: | ---: | ---: | --- |"
  ];

  for (const item of result.results) {
    lines.push(
      `| ${item.scenario.name} | ${item.baseline.estimatedTokens} | ${item.docu.estimatedTokens} | ${item.absoluteSavings} | ${formatPercent(item.percentSavings)} | ${item.resultValid ? "yes" : "no"} |`
    );
  }

  for (const item of result.results) {
    lines.push(
      "",
      `## ${item.scenario.name}`,
      "",
      `Task: ${item.scenario.task}`,
      `Baseline tokens: ${item.baseline.estimatedTokens}`,
      `Docu tokens: ${item.docu.estimatedTokens}`,
      `Saved: ${item.absoluteSavings} (${formatPercent(item.percentSavings)})`,
      `Valid: ${item.resultValid ? "yes" : "no"}`,
      "",
      "### Docu Sources",
      ...formatSourceBreakdown(item.docu),
      "",
      "### Baseline Sources",
      ...formatSourceBreakdown(item.baseline),
      "",
      "### Fact Checks",
      ...formatFactChecks(item)
    );
  }

  return lines.join("\n");
}

export function renderBenchmarkTable(result: BenchmarkSuiteResult): string {
  const lines = [
    "Benchmark Results",
    `Estimator: ${result.estimator}`,
    `Scenarios: ${result.results.length}`,
    `Baseline tokens: ${result.baselineTokens}`,
    `Docu tokens: ${result.docuTokens}`,
    `Absolute savings: ${result.absoluteSavings}`,
    `Percent savings: ${formatPercent(result.percentSavings)}`,
    `All results valid: ${result.allResultsValid ? "yes" : "no"}`,
    "",
    "Scenario | Baseline | Docu | Saved | Saved % | Valid",
    "--- | ---: | ---: | ---: | ---: | ---"
  ];

  for (const item of result.results) {
    lines.push(
      `${item.scenario.name} | ${item.baseline.estimatedTokens} | ${item.docu.estimatedTokens} | ${item.absoluteSavings} | ${formatPercent(item.percentSavings)} | ${item.resultValid ? "yes" : "no"}`
    );
  }

  return lines.join("\n");
}

type SerializableBenchmarkInput = Omit<AssembledBenchmarkInput, "text"> & { text?: string };
type SerializableBenchmarkResult = Omit<BenchmarkResult, "docu" | "baseline"> & {
  docu: SerializableBenchmarkInput;
  baseline: SerializableBenchmarkInput;
};

export function serializeBenchmarkSuite(
  result: BenchmarkSuiteResult,
  options?: { includeText?: boolean }
): BenchmarkSuiteResult | (Omit<BenchmarkSuiteResult, "results"> & { results: SerializableBenchmarkResult[] }) {
  if (options?.includeText) {
    return result;
  }

  return {
    ...result,
    results: result.results.map((item) => ({
      ...item,
      docu: {
        workflow: item.docu.workflow,
        estimator: item.docu.estimator,
        chars: item.docu.chars,
        lines: item.docu.lines,
        estimatedTokens: item.docu.estimatedTokens,
        sources: item.docu.sources
      },
      baseline: {
        workflow: item.baseline.workflow,
        estimator: item.baseline.estimator,
        chars: item.baseline.chars,
        lines: item.baseline.lines,
        estimatedTokens: item.baseline.estimatedTokens,
        sources: item.baseline.sources
      }
    }))
  };
}

export function benchmarkScenarioLabel(targetPath: string): string {
  return basename(targetPath);
}
