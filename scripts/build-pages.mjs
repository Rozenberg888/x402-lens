/**
 * Build a static GitHub Pages site from docs/*.md.
 *
 * Two outputs:
 *   - a landing page at index.html, written here rather than generated from
 *     Markdown, because a product page and a document are different shapes;
 *   - one page per *public* guide.
 *
 * Internal documents (release checklists, hardening plans, audit notes) live in
 * docs/ because that is where they are written, but they are not published. The
 * allowlist below is deliberate: a new planning doc must not leak onto the site
 * just because it was added next to a guide.
 */

import { mkdir, readdir, readFile, rm, writeFile, cp } from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { marked } from "marked";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const docsDir = path.join(root, "docs");
const outDir = path.join(root, "site");

const SITE = {
  name: "x402-lens",
  tagline: "x402 payments that explain themselves",
  repo: "https://github.com/Rozenberg888/x402-lens",
  npm: "https://www.npmjs.com/package/@x402-lens/express",
  npmCli: "https://www.npmjs.com/package/@x402-lens/cli",
  issues: "https://github.com/Rozenberg888/x402-lens/issues",
};

/** Guides that are safe to publish. Anything else in docs/ stays internal. */
const PUBLIC_GUIDES = new Set(["ai-micropayments-with-x402-lens.md"]);

marked.setOptions({ gfm: true, breaks: false });

/**
 * Content hash of the stylesheet, used as a cache-busting query string.
 *
 * GitHub Pages serves assets with a long max-age, so a corrected stylesheet can
 * stay invisible to returning visitors for a while after a deploy. Deriving the
 * version from the bytes means the URL changes exactly when the CSS does.
 */
let CSS_VERSION = "0";

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

const FAVICON =
  "data:image/svg+xml," +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">
      <rect width="32" height="32" rx="7" fill="#0f6b4c"/>
      <circle cx="16" cy="16" r="6.5" fill="none" stroke="#f5fff9" stroke-width="2.2"/>
      <circle cx="16" cy="16" r="2.2" fill="#f5fff9"/>
    </svg>`,
  );

function shell(body, options) {
  const title = options.title ? `${options.title} · ${SITE.name}` : SITE.name;
  const description = options.description ?? SITE.tagline;
  const canonical = options.canonical ?? "./";
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(title)}</title>
  <meta name="description" content="${escapeHtml(description)}" />
  <link rel="canonical" href="${escapeHtml(canonical)}" />
  <link rel="icon" href="${FAVICON}" />
  <meta property="og:title" content="${escapeHtml(title)}" />
  <meta property="og:description" content="${escapeHtml(description)}" />
  <meta property="og:type" content="website" />
  <meta name="twitter:card" content="summary_large_image" />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,500;9..144,700&family=IBM+Plex+Sans:wght@400;500;600&family=IBM+Plex+Mono:wght@400;500&display=swap" rel="stylesheet" />
  <link rel="stylesheet" href="${options.assetPrefix}assets/site.css?v=${CSS_VERSION}" />
</head>
<body>
  <div class="atmosphere" aria-hidden="true"></div>
  <header class="top">
    <a class="brand" href="${options.assetPrefix}">
      <span class="brand-mark" aria-hidden="true"></span>${SITE.name}
    </a>
    <nav>
      <a href="#why">Why</a>
      <a href="#install">Install</a>
      <a href="${SITE.repo}">GitHub</a>
      <a href="${SITE.npm}">npm</a>
    </nav>
  </header>
  <main class="${options.mainClass ?? "article"}">
${body}
  </main>
  <footer class="foot">
    <p><strong>${SITE.name}</strong> — ${SITE.tagline}</p>
    <p>
      <a href="${SITE.repo}">Source</a> ·
      <a href="${SITE.npm}">npm</a> ·
      <a href="${SITE.issues}">Issues</a> ·
      MIT
    </p>
  </footer>
</body>
</html>
`;
}

/** Real CLI output, copied from the README rather than invented for the page. */
const TERMINAL = `&#36; x402-lens explain --challenge &#64;challenge.json \\
                     --payment &#64;payment.json --verify &#64;verify.json

<span class="t-error">ERROR</span> <span class="t-code">network_not_caip2</span>
  <span class="t-key">field:</span>   payment.accepted.network
  <span class="t-key">problem:</span> payment.network "base-sepolia" is a shorthand,
           not the CAIP-2 id the server matches on.
  <span class="t-key">fix:</span>     Use "eip155:84532".

<span class="t-error">ERROR</span> <span class="t-code">network_not_offered</span>
  <span class="t-key">problem:</span> The client signed for "base-sepolia", but the
           challenge only offers: eip155:84532.
  <span class="t-key">fix:</span>     Pick one of the offered networks and re-sign
           against that accepts[] entry.`;

const CODE = `<span class="c-key">import</span> express <span class="c-key">from</span> <span class="c-str">"express"</span>;
<span class="c-key">import</span> { paymentLens } <span class="c-key">from</span> <span class="c-str">"&#64;x402-lens/express"</span>;

<span class="c-key">const</span> app = <span class="c-fn">express</span>();
<span class="c-key">const</span> lens = <span class="c-fn">paymentLens</span>({
  routes: {
    <span class="c-str">"GET /weather"</span>: <span class="c-str">"&#36;0.001"</span>,                                 <span class="c-cm">// settle after</span>
    <span class="c-str">"POST /generate"</span>: { price: <span class="c-str">"&#36;0.05"</span>, paymentFlow: <span class="c-str">"upfront"</span> }, <span class="c-cm">// settle first</span>
  },
});

lens.<span class="c-fn">on</span>(event =&gt; console.<span class="c-fn">log</span>(event.type, event.route));

app.<span class="c-fn">use</span>(lens.middleware);
app.<span class="c-fn">get</span>(<span class="c-str">"/weather"</span>, (_req, res) =&gt; res.<span class="c-fn">json</span>({ weather: <span class="c-str">"sunny"</span> }));`;

async function main() {
  // Rebuild from scratch: a page that dropped out of PUBLIC_GUIDES must not
  // survive in the output directory and keep being served.
  await rm(outDir, { recursive: true, force: true });
  await mkdir(outDir, { recursive: true });
  await mkdir(path.join(outDir, "assets"), { recursive: true });
  await cp(path.join(docsDir, "assets"), path.join(outDir, "assets"), {
    recursive: true,
    force: true,
  }).catch(() => undefined);

  const cssBytes = await readFile(path.join(outDir, "assets", "site.css")).catch(
    () => Buffer.alloc(0),
  );
  CSS_VERSION = createHash("sha256").update(cssBytes).digest("hex").slice(0, 10);

  const files = (await readdir(docsDir)).filter(name => name.endsWith(".md"));
  const guides = [];

  for (const file of files) {
    if (!PUBLIC_GUIDES.has(file)) continue;

    const raw = await readFile(path.join(docsDir, file), "utf8");
    const rewritten = raw
      .replace(/\]\(\.\.\/README\.md\)/g, `](${SITE.repo}#readme)`)
      .replace(/\]\(docs\//g, "](");
    const htmlBody = marked.parse(rewritten);
    const slug = file.replace(/\.md$/i, "");
    const firstHeading = raw.match(/^#\s+(.+)$/m)?.[1] ?? slug;
    const firstPara =
      raw
        .split(/\n\n+/)
        .map(block => block.trim())
        .find(
          block =>
            block &&
            !block.startsWith("#") &&
            !block.startsWith("|") &&
            !block.startsWith("```"),
        )
        ?.replace(/\*\*/g, "")
        .slice(0, 160) ?? SITE.tagline;

    guides.push({ slug, title: firstHeading, blurb: firstPara });

    const page = shell(
      `    <article>\n${htmlBody}\n    </article>\n    <p class="back"><a href="./">← All guides</a></p>`,
      {
        title: firstHeading,
        description: firstPara,
        assetPrefix: "./",
        canonical: `./${slug}.html`,
      },
    );
    await writeFile(path.join(outDir, `${slug}.html`), page, "utf8");
  }

  const guideCards = guides
    .map(
      guide => `        <li>
          <a href="./${guide.slug}.html">
            <span class="guide-title">${escapeHtml(guide.title)}</span>
            <span class="guide-blurb">${escapeHtml(guide.blurb)}</span>
          </a>
        </li>`,
    )
    .join("\n");

  const homeBody = `
    <section class="hero">
      <p class="eyebrow">x402 v2 · Express 4 &amp; 5</p>
      <h1>Payments that<br /><em>explain themselves.</em></h1>
      <p class="lede">
        The official middleware turns a route into a paywall.
        It does not tell you why a specific buyer was turned away.
        <strong>x402-lens</strong> adds the events and the diagnosis — without
        forking the protocol or replacing a single SDK call.
      </p>
      <p class="cta">
        <a class="btn primary" href="${SITE.repo}">View on GitHub</a>
        <a class="btn" href="#install">Install</a>
        <a class="btn" href="#why">Why this</a>
      </p>
      <p class="hero-note">
        MIT · no facilitator, network or payout address is ever defaulted
      </p>
    </section>

    <section class="terminal-wrap" aria-label="Example CLI session">
      <div class="terminal-bar">
        <span class="dot"></span><span class="dot"></span><span class="dot"></span>
        <span class="terminal-name">why this payment failed</span>
      </div>
      <pre class="terminal">${TERMINAL}</pre>
    </section>

    <section class="why" id="why">
      <p class="eyebrow">What you gain</p>
      <h2>Three things the protocol does not carry</h2>
      <div class="cards">
        <article class="card">
          <span class="card-num">01</span>
          <h3>An event per step</h3>
          <p>
            <code>payment.required</code> → <code>verified</code> →
            <code>settled</code> or <code>failed</code>, plus
            <code>facilitator.error</code> and <code>access.granted|denied</code>.
            Each carries <code>requestId</code>, route, network, amount, and —
            when known — buyer and tx hash.
          </p>
        </article>
        <article class="card">
          <span class="card-num">02</span>
          <h3>A finding, not a string</h3>
          <p>
            Stable codes with the field at fault and the fix:
            <code>network_not_caip2</code>, <code>amount_not_atomic</code>,
            <code>eip712_domain_mismatch</code>, <code>signature_mismatch</code>,
            <code>settlement_pending</code>. Matched on codes, never on message
            text.
          </p>
        </article>
        <article class="card">
          <span class="card-num">03</span>
          <h3>A CLI that works from outside</h3>
          <p>
            <code>inspect</code> checks someone else's paywall with no SDK
            installed. <code>doctor</code> gates a deploy on exit code.
            <code>reconcile</code> asks the chain before you retry.
          </p>
        </article>
      </div>
    </section>

    <section class="split">
      <div class="split-text">
        <p class="eyebrow">Integration</p>
        <h2>One import. One mount.</h2>
        <p>
          <code>@x402/express</code> still does the protocol work — challenge,
          verify, settle. This wraps it, so a fix in the SDK reaches you
          unchanged.
        </p>
        <p>
          Every value is required and has no default: a defaulted network means
          payments landing on the wrong chain, so nothing is guessed for you.
        </p>
        <pre class="env"><span class="c-cm"># all three required</span>
X402_FACILITATOR_URL=https://x402.org/facilitator
X402_NETWORK=eip155:84532
X402_PAY_TO=0xYourAddress</pre>
      </div>
      <div class="split-code">
        <div class="terminal-bar">
          <span class="dot"></span><span class="dot"></span><span class="dot"></span>
          <span class="terminal-name">server.ts</span>
        </div>
        <pre class="code">${CODE}</pre>
      </div>
    </section>

    <section class="compare" id="compare">
      <p class="eyebrow">Against the official middleware</p>
      <h2>Same paywall. Visible failure.</h2>
      <div class="table-scroll">
        <table>
          <thead>
            <tr>
              <th>Question</th>
              <th><code>&#64;x402/express</code></th>
              <th class="col-us">x402-lens</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Is a payment being requested?</td>
              <td>read the header yourself</td>
              <td class="col-us"><code>payment.required</code></td>
            </tr>
            <tr>
              <td>Was it verified, and by whom paid?</td>
              <td>inside the middleware</td>
              <td class="col-us"><code>payment.verified</code> + <code>buyer</code></td>
            </tr>
            <tr>
              <td>Why was it rejected?</td>
              <td><code>invalidReason</code> string only</td>
              <td class="col-us">findings with codes and fixes</td>
            </tr>
            <tr>
              <td>Did it settle, on which tx?</td>
              <td>in <code>PAYMENT-RESPONSE</code></td>
              <td class="col-us"><code>payment.settled</code> + <code>txHash</code></td>
            </tr>
            <tr>
              <td>Why is the 402 body unreadable?</td>
              <td>body is <code>{}</code> by design</td>
              <td class="col-us">challenge mirrored into the body</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <section class="install" id="install">
      <p class="eyebrow">Get started</p>
      <h2>Install</h2>
      <pre class="cmd"><span class="c-cm"># Express middleware</span>
npm i &#64;x402-lens/express

<span class="c-cm"># CLI, for checking a paywall from the outside</span>
npm i -g &#64;x402-lens/cli
x402-lens inspect https://api.example.com/weather</pre>

      <div class="table-scroll">
        <table class="pkg-table">
          <thead>
            <tr><th>Package</th><th>What it is</th><th>Version</th></tr>
          </thead>
          <tbody>
            <tr>
              <td><code>&#64;x402-lens/core</code></td>
              <td>Events, findings engine, config, sinks. No framework.</td>
              <td>0.2.5</td>
            </tr>
            <tr>
              <td><code>&#64;x402-lens/server</code></td>
              <td>Shared adapter internals. Not installed directly.</td>
              <td>0.2.5</td>
            </tr>
            <tr>
              <td><code>&#64;x402-lens/express</code></td>
              <td><code>paymentLens()</code> for Express 4 and 5.</td>
              <td>0.2.5</td>
            </tr>
            <tr>
              <td><code>&#64;x402-lens/cli</code></td>
              <td><code>inspect</code>, <code>explain</code>, <code>doctor</code>, <code>reconcile</code>, <code>add</code>.</td>
              <td>0.2.5</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p class="fineprint">
        <code>&#64;x402-lens/hono</code> and <code>&#64;x402-lens/mcp</code> are in the
        repository but not yet published.
      </p>
    </section>
${
  guides.length > 0
    ? `    <section class="guides">
      <p class="eyebrow">Read</p>
      <h2>Guides</h2>
      <ul>
${guideCards}
      </ul>
    </section>
`
    : ""
}
    <section class="limits">
      <p class="eyebrow">Scope</p>
      <h2>What this deliberately does not do</h2>
      <ul>
        <li>Fork the protocol, or add non-standard fields to <code>PaymentRequired</code> / <code>PaymentPayload</code>.</li>
        <li>Implement its own facilitator client, or override verify and settle.</li>
        <li>Default the facilitator, the network, or the receiving address.</li>
        <li>Claim delivery after a <code>402</code>. Ever.</li>
      </ul>
    </section>`;

  await writeFile(
    path.join(outDir, "index.html"),
    shell(homeBody, {
      title: undefined,
      description:
        "x402 v2 payments for Express that explain themselves — structured events, findings with fixes, and a CLI that diagnoses a failed 402.",
      assetPrefix: "./",
      canonical: "./",
      mainClass: "home",
    }),
    "utf8",
  );

  console.log(`Built ${guides.length + 1} pages → ${path.relative(root, outDir)}`);
}

main().catch(error => {
  console.error(error);
  process.exit(1);
});
