import { markdownTable } from "markdown-table";

const TICK = "`";

export interface CompareCommitsOptions {
  owner: string;
  repo: string;
  basehead: string;
  includeMergeCommits: boolean;
  shaLength: number;
}

export interface CompareCommitsEndpointParams {
  owner: string;
  repo: string;
  basehead: string;
}

export interface CompareCommitsResponseData {
  commits: {
    sha: string;
    html_url: string;
    parents: { sha: string }[];
    commit: { message: string };
  }[];
}

/**
 * The minimal subset of the Octokit interface this module uses. The real
 * `Octokit` from `@octokit/rest` satisfies this, so it can be passed
 * directly; a fake satisfying the same shape can be injected in tests.
 */
export interface CompareCommitsClient {
  rest: {
    repos: {
      compareCommitsWithBasehead: unknown;
    };
  };
  paginate: {
    iterator: (
      method: unknown,
      params: CompareCommitsEndpointParams,
    ) => AsyncIterable<{ data: CompareCommitsResponseData }>;
  };
}

export interface RenderTableResult {
  table: string;
  truncated: boolean;
  originalLength: number;
}

/**
 * Generate a markdown table of commits between a range
 * @param client A GitHub API instance
 */
export async function generateTableLines(
  client: CompareCommitsClient,
  {
    owner,
    repo,
    basehead,
    includeMergeCommits,
    shaLength,
  }: CompareCommitsOptions,
): Promise<string[][]> {
  const lines = [];

  for await (const response of client.paginate.iterator(
    client.rest.repos.compareCommitsWithBasehead,
    { owner, repo, basehead },
  )) {
    const { commits } = response.data;
    for (const {
      sha: commitSha,
      html_url: shaUrl,
      parents,
      commit: { message },
    } of commits) {
      if (includeMergeCommits || parents.length < 2) {
        const sha = commitSha.slice(0, shaLength);
        const commitMessage = message.split("\n")[0];

        lines.push([
          `[${TICK}${sha}${TICK}](${shaUrl})`,
          // spaces are here to handle embedded backticks
          // github will remove the spaces in the rendered text
          `${TICK}${TICK} ${commitMessage} ${TICK}${TICK}`,
        ]);
      }
    }
  }

  lines.push(["Commit", "Message"]);
  return lines;
}

/**
 * Reverse the commit lines (so the header row becomes the first row),
 * render them as a markdown table, and, if the result exceeds
 * `maxOutputLength`, binary-search for the largest row count whose
 * rendered table (plus the truncation suffix) still fits.
 */
export function renderTable(
  lines: string[][],
  maxOutputLength: number,
): RenderTableResult {
  // reverse so the header row (last element) becomes the first row
  const reversedLines = lines.slice().reverse();
  const totalCommits = reversedLines.length - 1; // exclude header row

  const fullTable = markdownTable(reversedLines);
  const originalLength = fullTable.length;

  if (originalLength <= maxOutputLength) {
    return { table: fullTable, truncated: false, originalLength };
  }

  // Binary search for the max number of rows that fit within the limit
  let lo = 1; // at minimum keep the header row
  let hi = reversedLines.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    const slice = reversedLines.slice(0, mid);
    const omitted = totalCommits - (mid - 1);
    const suffix =
      omitted > 0
        ? `\n\n*... and ${omitted} more commit${omitted === 1 ? "" : "s"} (truncated)*`
        : "";
    const candidate = markdownTable(slice) + suffix;
    if (candidate.length <= maxOutputLength) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }

  const finalSlice = reversedLines.slice(0, lo);
  const omitted = totalCommits - (lo - 1);
  const suffix =
    omitted > 0
      ? `\n\n*... and ${omitted} more commit${omitted === 1 ? "" : "s"} (truncated)*`
      : "";
  const table = markdownTable(finalSlice) + suffix;
  if (table.length <= maxOutputLength) {
    return { table, truncated: true, originalLength };
  }

  // Even the header row plus the "... more commits" line is longer than the
  // limit (the search never goes below the header). Fall back to a one-line
  // summary, cut to the limit as a last resort, so the output never exceeds
  // maxOutputLength.
  const summary = `*${totalCommits} commit${totalCommits === 1 ? "" : "s"} (table omitted: longer than max-output-length)*`;
  return {
    table: summary.slice(0, Math.max(0, maxOutputLength)),
    truncated: true,
    originalLength,
  };
}
