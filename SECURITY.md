# Security Policy

## Status

This policy covers both `@partoska/p6a-shader` (Node and CLI) and
`@partoska/p6a-shader-browser` (browser previews). The project is young
(0.x) and has **not been independently audited yet**.
It is one layer of defense: the README's
[Running untrusted scripts](README.md#running-untrusted-scripts) says what
the sandbox and its limits do and don't promise, and how we recommend
deploying it. On Node, `runShader()` and the CLI supervise a disposable
child for each photo. The parent kills a stuck renderer after the configured
timeout plus 15 seconds. `runShaderDirect()` and `--direct` keep the isolate
and drawing checks in the caller, which must supply its own supervision.
In both modes the deployment controls OS memory, file and network access.

## Supported Versions

Only the latest release receives security fixes.

## Reporting a Vulnerability

Please **do not** open a public GitHub issue for security vulnerabilities.

Use [GitHub's private vulnerability reporting](https://github.com/partoska/p6a-shader/security/advisories/new) to submit a report. You can expect:

- Acknowledgement within **168 hours**.
- A fix or mitigation plan within **90 days**, depending on severity.
- Credit in the release notes if you would like it.

## Scope

p6a-shader runs scripts that are untrusted by design: people and LLMs write
them, and servers run them over other people's photos. The sandbox is the
product, so we want to hear about anything that gets a script more than its
input object, the standard JavaScript built-ins and the drawing API in
`SCRIPT_API.md`. In particular:

- A script that reaches the host: Node or browser globals, the file system,
  the network, timers, other photos, or code outside the sandbox (isolated-vm
  on the server, the Worker and its frame in the browser).
- A script that escapes its limits: runs past the time limit without a
  `TIMEOUT`, grows its heap far past the memory limit without a `MEMORY`
  error, or makes the host spend far more time or memory than its limits
  allow (huge canvases, blurs, text, paths or pixel copies that slip past
  the checks). The limits are not exact, as the README explains: the time
  limit is checked between drawing calls, so a run may end up to about
  3.5 s after it on a 64 MP canvas, and the memory limit is isolated-vm's
  approximate heap limit, with the photo and canvases outside it (about
  2.3 GB at most for a 48 MP photo in our measurements). A single drawing
  call that takes clearly longer than that, or a run that needs clearly
  more host memory, is in scope.
- A drawing call that the replayer should reject but passes to the canvas,
  or a value that crashes the host renderer.
- A photo or script that crashes a renderer or brings down the supervisor,
  or a failure that triggers an unsupervised retry.
- Data that leaks between runs, such as one photo's pixels, metadata or GPS
  showing up in another run, or GPS reaching a script without
  `includeLocation`.

Out of scope: what the README already says p6a-shader does not promise,
such as a script exhausting memory in the browser, where p6a-shader sets no
limit, or slowing or exhausting a host only because it runs the renderer
without the recommended wall-clock timeout and memory cap, within the
figures above. A way out of the sandbox is always in scope.

Bugs in isolated-vm, sharp, Skia or a browser engine itself belong to those
projects, but please tell us too if p6a-shader makes them reachable from a
script.
