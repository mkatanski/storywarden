# Security Policy

## Supported Versions

Storywarden is in early development and has no releases yet. Only the `main` branch is supported:
fixes land there, and nothing older gets them.

## Reporting a Vulnerability

Please do not report a vulnerability in a public issue, pull request or discussion. Report it
privately through GitHub instead:

1. Open the [Security tab](https://github.com/mkatanski/storywarden/security) of this repository.
   GitHub may label it "Security and quality".
2. Click **Report a vulnerability**.
3. Fill in the form and submit it.

Only the maintainer and you can see the report. GitHub's guide to
[privately reporting a security vulnerability](https://docs.github.com/en/code-security/security-advisories/guidance-on-reporting-and-writing-information-about-vulnerabilities/privately-reporting-a-security-vulnerability)
explains the form.

## What to Include

- What the problem is, and what an attacker could do with it.
- The commit of `main` you tested, and how you ran Storywarden: the terminal app, or the MCP
  server in Claude Desktop or another MCP client. Add your operating system and Node.js version.
- The steps to reproduce it, as short as you can make them, or a proof of concept.
- Whether anyone else knows about it, or it is public anywhere.
- How you want to be credited, if at all.

Never put a real API key or any other secret in a report.

## What to Expect

Storywarden is a small project, maintained on a best-effort basis. Every report is read, but there
is no guaranteed response time, and there is no bug bounty or any other reward.

If the problem is confirmed, it is fixed on `main`, and a GitHub security advisory describes it
and credits you, unless you ask not to be named. Please keep the details private until the fix is
public.
