import { createInterface } from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import type { DocuWorkspace } from "./store.js";
import { renderEntry, renderStackMarkdown } from "./render.js";

function menu(): string {
  return [
    "",
    "Select a view:",
    "1. Recent runs",
    "2. Pinned facts",
    "3. Promoted decisions",
    "4. Preview working stack",
    "5. Exit",
    ""
  ].join("\n");
}

export async function browseWorkspace(workspace: DocuWorkspace): Promise<string> {
  const overview = workspace.generateStack().text;

  if (!input.isTTY || !output.isTTY) {
    return overview;
  }

  const readline = createInterface({ input, output });

  try {
    output.write(`${overview}\n`);

    while (true) {
      output.write(menu());
      const choice = (await readline.question("Choice: ")).trim();

      if (choice === "1") {
        const runs = workspace.listRuns({ limit: 8 });
        output.write(`\n${runs.length === 0 ? "No runs captured yet." : runs.map((run) => `- ${run.id}: ${run.title} | ${run.summary ?? "No summary yet."}`).join("\n")}\n`);
        continue;
      }

      if (choice === "2") {
        const pins = workspace.listPinnedEntries(12);
        output.write(`\n${pins.length === 0 ? "No pinned facts yet." : pins.map(renderEntry).join("\n")}\n`);
        continue;
      }

      if (choice === "3") {
        const decisions = workspace.listPromotedDecisions(12);
        output.write(`\n${decisions.length === 0 ? "No promoted decisions yet." : decisions.map(renderEntry).join("\n")}\n`);
        continue;
      }

      if (choice === "4") {
        const task = (await readline.question("Task or focus area: ")).trim();
        const stack = workspace.generateStack({ task: task || undefined });
        output.write(`\n${renderStackMarkdown(stack)}\n`);
        continue;
      }

      if (choice === "5" || choice.toLowerCase() === "q") {
        break;
      }

      output.write("\nEnter a number from 1 to 5.\n");
    }
  } finally {
    readline.close();
  }

  return overview;
}
