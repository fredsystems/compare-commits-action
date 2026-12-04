import assert from "node:assert/strict";
import { test } from "node:test";
import {
  type CompareCommitsClient,
  type CompareCommitsOptions,
  type CompareCommitsResponseData,
  generateTableLines,
  renderTable,
} from "./table.ts";

function baseOptions(
  overrides: Partial<CompareCommitsOptions> = {},
): CompareCommitsOptions {
  return {
    owner: "octo",
    repo: "hello-world",
    basehead: "main...feature",
    includeMergeCommits: false,
    shaLength: 8,
    ...overrides,
  };
}

interface CommitFixture {
  sha: string;
  htmlUrl: string;
  parentCount: number;
  message: string;
}

function makeCommit({
  sha,
  htmlUrl,
  parentCount,
  message,
}: CommitFixture): CompareCommitsResponseData["commits"][number] {
  return {
    sha,
    html_url: htmlUrl,
    parents: Array.from({ length: parentCount }, () => ({ sha: "parent" })),
    commit: { message },
  };
}

function makeClient(pages: CompareCommitsResponseData[]): CompareCommitsClient {
  return {
    rest: { repos: { compareCommitsWithBasehead: Symbol("endpoint") } },
    paginate: {
      iterator: async function* () {
        for (const data of pages) {
          yield { data };
        }
      },
    },
  };
}

test("merge commits are excluded by default and included when requested", async () => {
  const client = makeClient([
    {
      commits: [
        makeCommit({
          sha: "a".repeat(40),
          htmlUrl: "https://example.com/a",
          parentCount: 1,
          message: "normal commit",
        }),
        makeCommit({
          sha: "b".repeat(40),
          htmlUrl: "https://example.com/b",
          parentCount: 2,
          message: "merge commit",
        }),
      ],
    },
  ]);

  const excluded = await generateTableLines(
    client,
    baseOptions({ includeMergeCommits: false }),
  );
  // one commit line plus the trailing header row
  assert.equal(excluded.length, 2);
  assert.ok(!excluded.some(([, message]) => message.includes("merge")));

  const included = await generateTableLines(
    client,
    baseOptions({ includeMergeCommits: true }),
  );
  assert.equal(included.length, 3);
  assert.ok(included.some(([, message]) => message.includes("merge")));
});

test("sha is truncated to shaLength and linked to html_url", async () => {
  const client = makeClient([
    {
      commits: [
        makeCommit({
          sha: "0123456789abcdef",
          htmlUrl: "https://example.com/commit/0123",
          parentCount: 0,
          message: "msg",
        }),
      ],
    },
  ]);

  const [line] = await generateTableLines(
    client,
    baseOptions({ shaLength: 7 }),
  );
  assert.equal(line[0], "[`0123456`](https://example.com/commit/0123)");
});

test("only the first line of a multi-line commit message is used", async () => {
  const client = makeClient([
    {
      commits: [
        makeCommit({
          sha: "a".repeat(8),
          htmlUrl: "https://example.com/a",
          parentCount: 0,
          message: "first line\nsecond line\nthird line",
        }),
      ],
    },
  ]);

  const [line] = await generateTableLines(
    client,
    baseOptions({ shaLength: 8 }),
  );
  assert.equal(line[1], "`` first line ``");
});

test("a message containing backticks is preserved", async () => {
  const client = makeClient([
    {
      commits: [
        makeCommit({
          sha: "a".repeat(8),
          htmlUrl: "https://example.com/a",
          parentCount: 0,
          message: "uses `code` here",
        }),
      ],
    },
  ]);

  const [line] = await generateTableLines(
    client,
    baseOptions({ shaLength: 8 }),
  );
  assert.equal(line[1], "`` uses `code` here ``");
});

test("commits across two pages are kept in order", async () => {
  const client = makeClient([
    {
      commits: [
        makeCommit({
          sha: "1".repeat(8),
          htmlUrl: "https://example.com/1",
          parentCount: 0,
          message: "first",
        }),
      ],
    },
    {
      commits: [
        makeCommit({
          sha: "2".repeat(8),
          htmlUrl: "https://example.com/2",
          parentCount: 0,
          message: "second",
        }),
      ],
    },
  ]);

  const lines = await generateTableLines(client, baseOptions({ shaLength: 8 }));
  assert.equal(lines.length, 3);
  assert.match(lines[0][1], /first/);
  assert.match(lines[1][1], /second/);
  assert.deepEqual(lines[2], ["Commit", "Message"]);
});

// `renderTable` fixtures: ten commit rows, each wide enough that dropping a
// single row saves more than the truncation suffix costs, so a window
// exists where exactly one commit is omitted (the "singular" case).
function makeRenderLine(i: number): string[] {
  const n = String(i).padStart(2, "0");
  return [`c${n}`, `msg-${n}-${"x".repeat(40)}`];
}

const renderLines = [
  ...Array.from({ length: 10 }, (_, i) => makeRenderLine(i)),
  ["Commit", "Message"],
];

test("header row is first after renderTable", () => {
  const { table } = renderTable(renderLines, 10_000);
  const firstLine = table.split("\n")[0];
  assert.match(firstLine, /^\| Commit\s+\| Message\s+\|$/);
});

test("no truncation under the limit", () => {
  const { table, truncated } = renderTable(renderLines, 10_000);
  assert.equal(truncated, false);
  assert.ok(!table.includes("truncated"));
});

test("truncation over the limit keeps the header and ends with the plural suffix", () => {
  const { table, truncated } = renderTable(renderLines, 600);
  assert.equal(truncated, true);
  assert.match(table.split("\n")[0], /^\| Commit\s+\| Message\s+\|$/);
  assert.ok(table.endsWith("\n\n*... and 3 more commits (truncated)*"));
  assert.ok(table.length <= 600);
});

test("singular '1 more commit' when exactly one commit is omitted", () => {
  const { table, truncated } = renderTable(renderLines, 710);
  assert.equal(truncated, true);
  assert.ok(table.endsWith("\n\n*... and 1 more commit (truncated)*"));
  assert.ok(table.length <= 710);
});
