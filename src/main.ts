import * as core from "@actions/core";
import { Octokit } from "@octokit/rest";
import { generateTableLines, renderTable } from "./table.ts";

async function run(): Promise<void> {
  try {
    const octokit = new Octokit({
      auth: core.getInput("token", { required: false }),
    });

    const owner = core.getInput("owner", { required: true });
    const repo = core.getInput("repo", { required: true });
    const basehead = core.getInput("basehead", { required: true });
    const shaLength: number = JSON.parse(
      core.getInput("sha-length", { required: false }),
    );
    const includeMergeCommits: boolean = JSON.parse(
      core.getInput("include-merge-commits", { required: false }),
    );
    const verbose: boolean = JSON.parse(
      core.getInput("verbose", { required: false }),
    );
    const maxOutputLength: number = JSON.parse(
      core.getInput("max-output-length", { required: false }),
    );

    const lines = await generateTableLines(octokit, {
      owner,
      repo,
      basehead,
      includeMergeCommits,
      shaLength,
    });

    const { table, truncated, originalLength } = renderTable(
      lines,
      maxOutputLength,
    );

    if (truncated) {
      core.warning(
        `Output table is ${originalLength} characters, ` +
          `exceeding max-output-length of ` +
          `${maxOutputLength}. Truncating.`,
      );
    }

    if (verbose) {
      core.startGroup("Markdown table output");
      core.info(table);
      core.endGroup();
    }

    core.setOutput("differences", table);
  } catch (error) {
    core.setFailed(`Action failed with error: ${error}`);
  }
}

run();
